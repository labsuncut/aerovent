import {
  DEFAULT_SEED,
  DUST_SPLIT,
  HISTORY_MAX_SAMPLES,
  HISTORY_SAMPLE_EVERY_STEPS,
  MAINT_LOG_MAX,
  SIM_DT_S,
  TIMELINE_MAX,
} from '../configuration/defaults';
import type {
  EquipmentId,
  OperatorCommand,
  PlantState,
  Scenario,
  SensorFault,
  SensorId,
  SensorReading,
  SimConfig,
  SimInputs,
  SimState,
  TelemetrySample,
} from '../types';
import { solveFlows } from './airflow';
import { acknowledgeAlarm, acknowledgeAll, emptyAlarmState } from './alarms';
import { captureEfficiency, stepTemperature, stepWellMixed } from './contaminant';
import { initialControlState, stepControl } from './controller';
import { affinityPowerKw, energyIncrementKwh } from './energy';
import { advanceLoading } from './filtration';
import { deriveMeasurements } from './measurements';
import { roomPressureFromImbalance } from './pressure';
import { nextNoise } from './rng';
import { SENSOR_IDS, noiseSigma, sampleSensor } from './sensors';
import { approach, clamp, finiteOr } from './validation';

/** Supply air handler response time constant (assumed), seconds. */
const SUPPLY_LAG_S = 1;
/** Hood damper actuator stroke rate (assumed), fraction per second. */
const DAMPER_RATE_PER_S = 0.25;
/** Deceleration of a failed fan (assumed), speed fraction per second. */
const FAN_COASTDOWN_PER_S = 0.2;
/** An open door multiplies envelope leakage by this factor (assumed). */
const DOOR_LEAK_FACTOR = 4;

export function defaultInputs(): SimInputs {
  return {
    occupants: 0,
    crusherRequest: false,
    dustGenMultiplier: 1,
    extraHeatKw: 0,
    filterLoadAccel: 1,
    ductObstruction: 0,
    supplyBiasM3h: 0,
    doorOpen: false,
    fanFault: false,
    emergency: false,
    manualMinSpeedPct: 0,
    noiseEnabled: true,
    sensorFaults: Object.fromEntries(SENSOR_IDS.map((id) => [id, 'ok'])) as Record<SensorId, SensorFault>,
  };
}

function initialPlant(cfg: SimConfig): PlantState {
  return {
    fanSpeed: 0,
    levDamper: 0,
    qTotalM3h: 0,
    qGeneralM3h: 0,
    qLevM3h: 0,
    qSupplyM3h: 0,
    roomDpPa: 0,
    hoodVelocity: 0,
    captureEff: 0,
    dustMgM3: 0,
    vocIdx: 0,
    tempC: cfg.tempSupplyC,
    prefilter: { loading: 0.1 },
    hepa: { loading: 0.05 },
    carbon: { loading: 0.02, saturation: 0.1 },
    dpPre: 0,
    dpCarbon: 0,
    dpHepa: 0,
    powerKw: 0,
    fanRunHours: 0,
  };
}

function sensorTruths(plant: PlantState, inputs: SimInputs): Record<SensorId, number> {
  return {
    motion: inputs.occupants > 0 ? 1 : 0,
    dust: plant.dustMgM3,
    voc: plant.vocIdx,
    temp: plant.tempC,
    roomDp: plant.roomDpPa,
    flowTotal: plant.qTotalM3h,
    hoodVel: plant.hoodVelocity,
    dpPre: plant.dpPre,
    dpCarbon: plant.dpCarbon,
    dpHepa: plant.dpHepa,
    fanSpeed: plant.fanSpeed,
  };
}

/** Build the initial state. Identical config + seed always gives an identical state. */
export function createInitialState(cfg: SimConfig, seed: number = DEFAULT_SEED, scenarioId = 'free'): SimState {
  const plant = initialPlant(cfg);
  const inputs = defaultInputs();
  const truths = sensorTruths(plant, inputs);
  const sensors = Object.fromEntries(
    SENSOR_IDS.map((id) => [id, { value: truths[id], quality: 'good', updatedAt: 0 } satisfies SensorReading]),
  ) as Record<SensorId, SensorReading>;
  return {
    t: 0,
    step: 0,
    seed,
    inputs,
    plant,
    sensors,
    control: initialControlState(cfg),
    alarms: emptyAlarmState(),
    energy: { smartKwh: 0, baselineKwh: 0, baselinePowerKw: affinityPowerKw(cfg.fanRatedPowerKw, cfg.baselineSpeedPct / 100), unmetSeconds: 0 },
    history: [],
    timeline: [],
    maintenanceLog: [],
    scenario: { id: scenarioId, cursor: 0, notes: [] },
    loadRates: { pre: 0, hepa: 0, carbon: 0 },
  };
}

function pushBounded<T>(list: readonly T[], item: T, max: number): T[] {
  const next = list.length >= max ? list.slice(list.length - max + 1) : list.slice();
  next.push(item);
  return next;
}

function logMaintenance(state: SimState, component: EquipmentId, action: string): SimState {
  return { ...state, maintenanceLog: pushBounded(state.maintenanceLog, { t: state.t, component, action }, MAINT_LOG_MAX) };
}

/**
 * Apply an operator command. Returns the new state and whether a reset was requested for the
 * next controller scan. Commands never write controller outputs directly — they cannot bypass
 * the modeled constraints.
 */
export function applyCommand(state: SimState, command: OperatorCommand): { state: SimState; reset: boolean } {
  switch (command.type) {
    case 'ack':
      return { state: { ...state, alarms: acknowledgeAlarm(state.alarms, command.id, state.t) }, reset: false };
    case 'ackAll':
      return { state: { ...state, alarms: acknowledgeAll(state.alarms, state.t) }, reset: false };
    case 'reset':
      return { state: logMaintenance(state, 'panel', 'Fault reset requested'), reset: true };
    case 'replaceFilter': {
      // Modeled constraint: no filter change while the crusher is permitted to run.
      if (state.control.crusherRunning) {
        return { state: logMaintenance(state, command.filter, 'Filter replacement refused — crusher running'), reset: false };
      }
      const plant: PlantState = { ...state.plant };
      if (command.filter === 'prefilter') plant.prefilter = { loading: 0 };
      if (command.filter === 'hepa') plant.hepa = { loading: 0 };
      if (command.filter === 'carbon') plant.carbon = { loading: 0, saturation: 0 };
      return { state: logMaintenance({ ...state, plant }, command.filter, 'Filter element replaced (simulated)'), reset: false };
    }
    case 'preloadFilters': {
      const f = clamp(command.fraction, 0, 1);
      const plant: PlantState = { ...state.plant, prefilter: { loading: f }, hepa: { loading: f * 0.8 }, carbon: { loading: f * 0.1, saturation: f * 0.9 } };
      return { state: logMaintenance({ ...state, plant }, 'prefilter', `Scenario preset: filters pre-loaded to ${Math.round(f * 100)} %`), reset: false };
    }
    case 'log':
      return { state: logMaintenance(state, command.component, command.action), reset: false };
  }
}

/** Change disturbance / operator-request inputs (validated and bounded). */
export function applyInputs(state: SimState, patch: Partial<Omit<SimInputs, 'sensorFaults'>>, sensorFaults?: Partial<Record<SensorId, SensorFault>>): SimState {
  const merged: SimInputs = { ...state.inputs, ...patch, sensorFaults: { ...state.inputs.sensorFaults, ...sensorFaults } };
  merged.occupants = Math.round(clamp(finiteOr(merged.occupants, 0), 0, 20));
  merged.dustGenMultiplier = clamp(finiteOr(merged.dustGenMultiplier, 1), 0, 20);
  merged.extraHeatKw = clamp(finiteOr(merged.extraHeatKw, 0), 0, 30);
  merged.filterLoadAccel = clamp(finiteOr(merged.filterLoadAccel, 1), 0, 5000);
  merged.ductObstruction = clamp(finiteOr(merged.ductObstruction, 0), 0, 0.95);
  merged.supplyBiasM3h = clamp(finiteOr(merged.supplyBiasM3h, 0), -1000, 1000);
  merged.manualMinSpeedPct = clamp(finiteOr(merged.manualMinSpeedPct, 0), 0, 100);
  return { ...state, inputs: merged };
}

/**
 * Advance the whole simulation by exactly one fixed timestep (SIM_DT_S).
 * Pure and deterministic: (state, config, scenario, reset) → next state.
 * Order: scenario events → plant physics → sensors → controller/alarms → records.
 */
export function stepSimulation(prev: SimState, cfg: SimConfig, scenario?: Scenario, resetRequested = false): SimState {
  const dt = SIM_DT_S;
  const dtH = dt / 3600;
  let state = prev;
  let reset = resetRequested;

  // 1. Scenario events that are due.
  if (scenario && scenario.id === state.scenario.id) {
    let cursor = state.scenario.cursor;
    let notes = state.scenario.notes;
    while (cursor < scenario.events.length && scenario.events[cursor]!.t <= state.t) {
      const event = scenario.events[cursor]!;
      if (event.set || event.sensorFault) state = applyInputs(state, event.set ?? {}, event.sensorFault);
      if (event.command) {
        const result = applyCommand(state, event.command);
        state = result.state;
        reset = reset || result.reset;
      }
      notes = pushBounded(notes, { t: event.t, note: event.note }, 40);
      cursor += 1;
    }
    if (cursor !== state.scenario.cursor) state = { ...state, scenario: { ...state.scenario, cursor, notes } };
  }

  const { inputs, control } = state;
  const p = state.plant;

  // 2. Plant physics, driven by the controller outputs of the previous scan.
  const fanSpeed = inputs.fanFault ? approach(p.fanSpeed, 0, FAN_COASTDOWN_PER_S * dt) : approach(p.fanSpeed, control.speedCmd, (cfg.vfdRampPctPerS / 100) * dt);
  const levDamper = approach(p.levDamper, control.levDamperCmd, DAMPER_RATE_PER_S * dt);
  const flows = solveFlows(
    fanSpeed,
    levDamper,
    { prefilterLoading: p.prefilter.loading, hepaLoading: p.hepa.loading, carbonLoading: p.carbon.loading, ductObstruction: inputs.ductObstruction },
    cfg,
  );
  const supplyTarget = Math.max(0, flows.qTotalM3h - cfg.supplyOffsetM3h + inputs.supplyBiasM3h);
  const qSupply = p.qSupplyM3h + (supplyTarget - p.qSupplyM3h) * (1 - Math.exp(-dt / SUPPLY_LAG_S));
  const roomDp = roomPressureFromImbalance(flows.qTotalM3h, qSupply, cfg.leakCoeff * (inputs.doorOpen ? DOOR_LEAK_FACTOR : 1), cfg.leakExp);

  const crusherOn = control.crusherRunning;
  const eta = captureEfficiency(flows.hoodVelocity, cfg.hoodVelocityTarget, cfg.captureEffMax);
  const dustGenPerH = crusherOn ? cfg.dustGenMgPerMin * 60 * inputs.dustGenMultiplier : 0; // mg/h
  const vocGenPerH = crusherOn ? cfg.vocGenPerMin * 60 * inputs.dustGenMultiplier : 0; // idx·m³/h
  const dust = stepWellMixed(p.dustMgM3, dustGenPerH * (1 - eta), flows.qTotalM3h, cfg.depositionPerH, cfg.roomVolumeM3, dtH);
  const voc = stepWellMixed(p.vocIdx, vocGenPerH * (1 - eta), flows.qTotalM3h, 0, cfg.roomVolumeM3, dtH);
  const heatKw = inputs.occupants * cfg.occupantHeatKw + (crusherOn ? cfg.crusherHeatKw : 0) + inputs.extraHeatKw;
  const temp = stepTemperature(p.tempC, heatKw, flows.qTotalM3h, cfg.tempSupplyC, cfg.tempAmbientC, cfg.envelopeUaKwPerK, cfg.roomVolumeM3, cfg.thermalMassMult, dtH);

  // Filters: particulate mass reaching the filter bank = captured at source + carried by room air.
  const dustToFiltersMg = (dustGenPerH * eta + flows.qTotalM3h * dust) * dtH * inputs.filterLoadAccel;
  const preLoad = advanceLoading(p.prefilter.loading, dustToFiltersMg * DUST_SPLIT.prefilter, cfg.prefilterCapG);
  const hepaLoad = advanceLoading(p.hepa.loading, dustToFiltersMg * DUST_SPLIT.hepa, cfg.hepaCapG);
  const carbonLoad = advanceLoading(p.carbon.loading, dustToFiltersMg * DUST_SPLIT.carbon, cfg.hepaCapG);
  // Carbon adsorption budget is tracked separately from particulate loading / pressure drop.
  const vocToCarbon = (vocGenPerH * eta + flows.qTotalM3h * voc) * dtH * inputs.filterLoadAccel;
  const carbonSat = clamp(p.carbon.saturation + vocToCarbon / cfg.carbonCapUnits, 0, 1);

  const powerKw = affinityPowerKw(cfg.fanRatedPowerKw, fanSpeed);
  const baselinePowerKw = affinityPowerKw(cfg.fanRatedPowerKw, cfg.baselineSpeedPct / 100);

  const plant: PlantState = {
    fanSpeed,
    levDamper,
    qTotalM3h: flows.qTotalM3h,
    qGeneralM3h: flows.qGeneralM3h,
    qLevM3h: flows.qLevM3h,
    qSupplyM3h: qSupply,
    roomDpPa: roomDp,
    hoodVelocity: flows.hoodVelocity,
    captureEff: eta,
    dustMgM3: dust,
    vocIdx: voc,
    tempC: temp,
    prefilter: { loading: preLoad },
    hepa: { loading: hepaLoad },
    carbon: { loading: carbonLoad, saturation: carbonSat },
    dpPre: flows.dpPre,
    dpCarbon: flows.dpCarbon,
    dpHepa: flows.dpHepa,
    powerKw,
    fanRunHours: p.fanRunHours + (fanSpeed > 0.02 ? dtH : 0),
  };

  const t = state.t + dt;

  // 3. Sensors sample the new plant state (seeded noise keeps runs reproducible).
  const truths = sensorTruths(plant, inputs);
  let seed = state.seed;
  const sensors = {} as Record<SensorId, SensorReading>;
  for (const id of SENSOR_IDS) {
    let noise = 0;
    const sigma = noiseSigma(id, truths[id]);
    if (inputs.noiseEnabled && sigma > 0) {
      const sample = nextNoise(seed);
      seed = sample.seed;
      noise = sample.value * sigma;
    }
    sensors[id] = sampleSensor(state.sensors[id], truths[id], inputs.sensorFaults[id], noise, t, cfg.staleTimeoutS);
  }

  // 4. Controller scan + alarm management.
  const result = stepControl(control, state.alarms, sensors, inputs, cfg, carbonSat, reset, t, dt);

  // 5. Records: energy, loading rates, bounded history and state timeline.
  const energy = {
    smartKwh: state.energy.smartKwh + energyIncrementKwh(powerKw, dtH),
    baselineKwh: state.energy.baselineKwh + energyIncrementKwh(baselinePowerKw, dtH),
    baselinePowerKw,
    // Energy "saved" while the ventilation requirement is not met is not a saving — track it.
    unmetSeconds: state.energy.unmetSeconds + (state.control.mode !== 'INIT' && flows.qGeneralM3h < 0.85 * control.genSetpointM3h ? dt : 0),
  };
  const smooth = (old: number, delta: number): number => old + (Math.max(0, delta) / dtH / Math.max(1, inputs.filterLoadAccel) - old) * 0.02;
  const loadRates = {
    pre: smooth(state.loadRates.pre, preLoad - p.prefilter.loading),
    hepa: smooth(state.loadRates.hepa, hepaLoad - p.hepa.loading),
    carbon: smooth(state.loadRates.carbon, carbonSat - p.carbon.saturation),
  };

  const step = state.step + 1;
  let history = state.history;
  if (step % HISTORY_SAMPLE_EVERY_STEPS === 0) {
    const m = deriveMeasurements(sensors, cfg);
    const sample: TelemetrySample = {
      t,
      mode: result.control.mode,
      qGeneral: m.qGeneral,
      qLev: m.qLev,
      qTotal: m.qTotal,
      ach: m.ach,
      roomDp: m.roomDp,
      hoodVel: m.hoodVel,
      speedCmd: result.control.speedCmd,
      speedFb: m.fanSpeed,
      dust: m.dust,
      voc: m.voc,
      temp: m.temp,
      powerKw,
      baselinePowerKw,
      energyKwh: energy.smartKwh,
      baselineKwh: energy.baselineKwh,
      loadPre: preLoad,
      loadHepa: hepaLoad,
    };
    history = pushBounded(history, sample, HISTORY_MAX_SAMPLES);
  }
  let timeline = state.timeline;
  for (const transition of result.transitions) timeline = pushBounded(timeline, transition, TIMELINE_MAX);

  return { ...state, t, step, seed, plant, sensors, control: result.control, alarms: result.alarms, energy, history, timeline, loadRates };
}

/** Run `seconds` of simulated time in one go (used by tests and fast-forward). */
export function runFor(state: SimState, cfg: SimConfig, seconds: number, scenario?: Scenario): SimState {
  const steps = Math.round(seconds / SIM_DT_S);
  let s = state;
  for (let i = 0; i < steps; i += 1) s = stepSimulation(s, cfg, scenario);
  return s;
}

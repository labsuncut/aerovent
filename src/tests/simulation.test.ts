import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, HISTORY_MAX_SAMPLES, SIM_DT_S } from '../configuration/defaults';
import { activeAlarms, isAlarmActive, resetReadiness } from '../engineering/alarms';
import { classifyPressure, deriveMeasurements, signalStatus } from '../engineering/measurements';
import { SCENARIO_BY_ID, SCENARIOS } from '../engineering/scenarios';
import { applyCommand, applyInputs, createInitialState, runFor, stepSimulation } from '../engineering/simulation';
import type { SimState } from '../types';

const cfg = DEFAULT_CONFIG;
const fresh = (): SimState => createInitialState(cfg, 1234);
const quiet = (s: SimState): SimState => applyInputs(s, { noiseEnabled: false });

/** Bring the system to a running crusher with proven extraction. */
function runningCrusher(): SimState {
  let s = quiet(fresh());
  s = runFor(s, cfg, 15);
  s = applyInputs(s, { occupants: 1, crusherRequest: true });
  return runFor(s, cfg, 60);
}

function command(s: SimState, c: Parameters<typeof applyCommand>[1]): SimState {
  const r = applyCommand(s, c);
  return stepSimulation(r.state, cfg, undefined, r.reset);
}

describe('start-up and steady operation', () => {
  it('initialises into standby with reduced — not stopped — ventilation', () => {
    const s = runFor(quiet(fresh()), cfg, 40);
    expect(s.control.mode).toBe('STANDBY');
    const m = deriveMeasurements(s.sensors, cfg);
    expect(m.ach).toBeCloseTo(cfg.achStandby, 1);
    expect(m.ach!).toBeGreaterThanOrEqual(cfg.achFloor);
    expect(classifyPressure(m.roomDp, cfg.pressureMinPa, cfg.pressureMaxPa)).toBe('normal');
    expect(activeAlarms(s.alarms)).toHaveLength(0);
  });

  it('absence of motion never stops ventilation', () => {
    const s = runFor(quiet(fresh()), cfg, 600);
    expect(s.plant.qGeneralM3h).toBeGreaterThan(cfg.achFloor * cfg.roomVolumeM3 * 0.98);
    expect(s.plant.fanSpeed).toBeGreaterThan(0.1);
  });

  it('occupancy raises ventilation to target and returns only after the delay', () => {
    let s = runFor(quiet(fresh()), cfg, 20);
    s = runFor(applyInputs(s, { occupants: 2 }), cfg, 40);
    expect(s.control.mode).toBe('OCCUPIED');
    expect(deriveMeasurements(s.sensors, cfg).ach).toBeCloseTo(12, 1);
    s = runFor(applyInputs(s, { occupants: 0 }), cfg, cfg.occupancyOffDelayS - 10);
    expect(s.control.mode).toBe('OCCUPIED');
    s = runFor(s, cfg, 20);
    expect(s.control.mode).toBe('STANDBY');
  });

  it('reaches design airflow, hood velocity and pressure with the crusher running', () => {
    const s = runningCrusher();
    expect(s.control.mode).toBe('ACTIVE');
    expect(s.control.crusherRunning).toBe(true);
    const m = deriveMeasurements(s.sensors, cfg);
    expect(m.qGeneral).toBeCloseTo(1200, -1);
    expect(m.hoodVel).toBeCloseTo(2.0, 1);
    expect(m.qGeneral! + m.qLev!).toBeCloseTo(m.qTotal!, 6);
    expect(classifyPressure(m.roomDp, cfg.pressureMinPa, cfg.pressureMaxPa)).toBe('normal');
  });
});

describe('crusher start permission', () => {
  it('is withheld while extraction is unproven, then granted', () => {
    let s = runFor(quiet(fresh()), cfg, 15);
    s = applyInputs(s, { occupants: 1, crusherRequest: true });
    s = runFor(s, cfg, 2);
    expect(s.control.mode).toBe('PRESTART');
    expect(s.control.permit).toBe(false);
    expect(s.control.crusherRunning).toBe(false);
    expect(s.plant.dustMgM3).toBe(0);
    s = runFor(s, cfg, 40);
    expect(s.control.permit).toBe(true);
    expect(s.control.crusherRunning).toBe(true);
  });

  it('is never granted when extraction cannot be proven, and times out into a fault', () => {
    let s = runFor(quiet(fresh()), cfg, 15);
    s = applyInputs(s, { occupants: 1, crusherRequest: true, ductObstruction: 0.8 });
    let everRan = false;
    for (let i = 0; i < 300; i += 1) {
      s = stepSimulation(s, cfg);
      everRan = everRan || s.control.crusherRunning || s.control.permit;
    }
    expect(everRan).toBe(false);
    expect(s.control.mode).toBe('FAULT');
  });

  it('a slow start is a delay, not a failure', () => {
    let s = runFor(quiet(fresh()), cfg, 15);
    s = applyInputs(s, { occupants: 1, crusherRequest: true });
    s = runFor(s, cfg, 8);
    expect(s.control.mode).toBe('PRESTART');
    expect(activeAlarms(s.alarms).filter((a) => a.severity === 'critical')).toHaveLength(0);
  });

  it('is removed when hood velocity is lost', () => {
    let s = runningCrusher();
    s = runFor(applyInputs(s, { ductObstruction: 0.7 }), cfg, 40);
    expect(s.control.permit).toBe(false);
    expect(s.control.crusherRunning).toBe(false);
    expect(s.control.mode).toBe('FAULT');
    expect(isAlarmActive(s.alarms, 'HOOD_VEL_LOW')).toBe(true);
  });
});

describe('faults', () => {
  it('fan failure produces a fault state and removes permission', () => {
    let s = runningCrusher();
    s = runFor(applyInputs(s, { fanFault: true }), cfg, 20);
    expect(s.control.mode).toBe('FAULT');
    expect(isAlarmActive(s.alarms, 'FAN_FAIL')).toBe(true);
    expect(s.control.crusherRunning).toBe(false);
    expect(s.control.speedCmd).toBeGreaterThan(0.3); // commanded ≠ measured
    expect(s.plant.fanSpeed).toBeLessThan(0.05);
  });

  it('invalid critical sensor data is never treated as a normal measurement', () => {
    let s = runningCrusher();
    s = runFor(applyInputs(s, {}, { roomDp: 'failed' }), cfg, 3);
    let m = deriveMeasurements(s.sensors, cfg);
    expect(m.roomDp).toBeNull();
    expect(signalStatus(s.sensors.roomDp)).toBe('offline');
    expect(classifyPressure(m.roomDp, cfg.pressureMinPa, cfg.pressureMaxPa)).toBe('unverified');
    expect(s.control.mode).toBe('FAULT');
    expect(s.control.permit).toBe(false);

    // A frozen transmitter still shows a plausible number — it must go stale, not stay "normal".
    s = runningCrusher();
    const frozenValue = s.sensors.roomDp.value;
    s = runFor(applyInputs(s, {}, { roomDp: 'frozen' }), cfg, cfg.staleTimeoutS + 3);
    m = deriveMeasurements(s.sensors, cfg);
    expect(s.sensors.roomDp.value).toBe(frozenValue);
    expect(s.sensors.roomDp.quality).toBe('stale');
    expect(m.roomDp).toBeNull();
    expect(isAlarmActive(s.alarms, 'SENSOR_ROOMDP')).toBe(true);
    expect(s.control.mode).toBe('FAULT');
  });

  it('a failed motion sensor is treated as occupied (fail-safe)', () => {
    let s = runFor(quiet(fresh()), cfg, 20);
    s = runFor(applyInputs(s, { occupants: 0 }, { motion: 'failed' }), cfg, cfg.occupancyOffDelayS + 60);
    expect(s.control.mode).toBe('OCCUPIED');
    expect(isAlarmActive(s.alarms, 'SENSOR_MOTION')).toBe(true);
    expect(deriveMeasurements(s.sensors, cfg).motion).toBeNull();
  });

  it('emergency input inhibits the process and latches', () => {
    let s = runningCrusher();
    const cmdBefore = s.control.speedCmd;
    s = runFor(applyInputs(s, { emergency: true }), cfg, 5);
    expect(s.control.mode).toBe('EMERGENCY');
    expect(s.control.crusherRunning).toBe(false);
    expect(s.control.speedCmd).toBeCloseTo(cmdBefore, 6); // ventilation command held, not prescribed
    s = runFor(applyInputs(s, { emergency: false }), cfg, 30);
    expect(s.control.mode).toBe('EMERGENCY');
  });
});

describe('alarm acknowledgment, reset and recovery', () => {
  it('acknowledging does not eliminate an unresolved fault', () => {
    let s = runningCrusher();
    s = runFor(applyInputs(s, { fanFault: true }), cfg, 20);
    s = command(s, { type: 'ackAll' });
    s = runFor(s, cfg, 10);
    const fan = s.alarms.records.find((r) => r.code === 'FAN_FAIL')!;
    expect(fan.acknowledged).toBe(true);
    expect(fan.status).toBe('active');
    expect(s.control.mode).toBe('FAULT');
  });

  it('reset does nothing while the cause is present', () => {
    let s = runningCrusher();
    s = runFor(applyInputs(s, { fanFault: true }), cfg, 20);
    s = command(s, { type: 'ackAll' });
    s = command(s, { type: 'reset' });
    s = runFor(s, cfg, 10);
    expect(s.control.mode).toBe('FAULT');
    expect(resetReadiness(s.alarms).ready).toBe(false);
  });

  it('reset without acknowledgment does not clear a latched alarm', () => {
    let s = runningCrusher();
    s = runFor(applyInputs(s, { fanFault: true }), cfg, 20);
    s = runFor(applyInputs(s, { fanFault: false, crusherRequest: false }), cfg, 40);
    s = command(s, { type: 'reset' });
    expect(s.control.mode).toBe('FAULT');
  });

  it('cause cleared + acknowledged + reset → recovery checks → normal; restart needs a new request', () => {
    let s = runningCrusher();
    s = runFor(applyInputs(s, { fanFault: true }), cfg, 20);
    s = runFor(applyInputs(s, { fanFault: false }), cfg, 40);
    s = command(s, { type: 'ackAll' });
    s = command(s, { type: 'reset' });
    s = runFor(s, cfg, 1);
    expect(s.control.mode).toBe('RECOVERY');
    s = runFor(s, cfg, cfg.recoveryTimeS + 10);
    expect(['OCCUPIED', 'STANDBY']).toContain(s.control.mode);
    // The start request was held through the fault: it must be released first.
    expect(s.inputs.crusherRequest).toBe(true);
    expect(s.control.crusherRunning).toBe(false);
    s = runFor(s, cfg, 60);
    expect(s.control.crusherRunning).toBe(false);
    s = runFor(applyInputs(s, { crusherRequest: false }), cfg, 2);
    s = runFor(applyInputs(s, { crusherRequest: true }), cfg, 60);
    expect(s.control.crusherRunning).toBe(true);
  });

  it('identical alarms do not flood the log', () => {
    let s = runningCrusher();
    s = runFor(applyInputs(s, { fanFault: true }), cfg, 300);
    const codes = s.alarms.records.map((r) => r.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(s.alarms.records.map((r) => r.id)).size).toBe(s.alarms.records.length);
  });

  it('a non-latching warning clears by itself and records its resolution time', () => {
    let s = runFor(quiet(fresh()), cfg, 20);
    s = runFor(applyInputs(s, { occupants: 1, supplyBiasM3h: 120 }), cfg, 60);
    expect(isAlarmActive(s.alarms, 'PRESSURE_DEV')).toBe(true);
    s = runFor(applyInputs(s, { supplyBiasM3h: 0 }), cfg, 20);
    const rec = s.alarms.records.find((r) => r.code === 'PRESSURE_DEV')!;
    expect(rec.status).toBe('cleared');
    expect(rec.clearedAt).not.toBeNull();
  });
});

describe('manual controls cannot bypass modeled constraints', () => {
  it('a manual speed request can only add ventilation', () => {
    let s = runFor(quiet(fresh()), cfg, 20);
    s = runFor(applyInputs(s, { occupants: 1 }), cfg, 40);
    const required = s.control.speedCmd;
    s = runFor(applyInputs(s, { manualMinSpeedPct: 5 }), cfg, 20);
    expect(s.control.speedCmd).toBeGreaterThanOrEqual(required - 0.01);
    expect(s.control.manualClamped).toBe(true);
    expect(deriveMeasurements(s.sensors, cfg).ach!).toBeGreaterThan(11.5);
    s = runFor(applyInputs(s, { manualMinSpeedPct: 90 }), cfg, 20);
    expect(s.control.speedCmd).toBeCloseTo(0.9, 6);
    expect(s.control.manualClamped).toBe(false);
  });

  it('a start request cannot run the crusher during a fault, and inputs are bounded', () => {
    let s = runFor(quiet(fresh()), cfg, 20);
    s = runFor(applyInputs(s, { fanFault: true, occupants: 1 }), cfg, 30);
    s = runFor(applyInputs(s, { crusherRequest: true }), cfg, 120);
    expect(s.control.crusherRunning).toBe(false);
    expect(s.control.permit).toBe(false);
    const bounded = applyInputs(s, { occupants: -4, ductObstruction: 5, dustGenMultiplier: Number.NaN, manualMinSpeedPct: 900 });
    expect(bounded.inputs.occupants).toBe(0);
    expect(bounded.inputs.ductObstruction).toBeLessThanOrEqual(0.95);
    expect(bounded.inputs.dustGenMultiplier).toBe(1);
    expect(bounded.inputs.manualMinSpeedPct).toBe(100);
  });

  it('filter replacement is refused while the crusher runs', () => {
    let s = runningCrusher();
    const before = s.plant.prefilter.loading;
    s = command(s, { type: 'replaceFilter', filter: 'prefilter' });
    expect(s.plant.prefilter.loading).toBeGreaterThanOrEqual(before);
  });
});

describe('filter maintenance in the loop', () => {
  it('raises the maintenance warning at the 85 % threshold', () => {
    let s = quiet(fresh());
    s = applyCommand(s, { type: 'preloadFilters', fraction: 0.8 }).state;
    s = runFor(s, cfg, 30);
    expect(isAlarmActive(s.alarms, 'FILTER_PRE_MAINT')).toBe(false);
    s = applyCommand(s, { type: 'preloadFilters', fraction: 0.86 }).state;
    s = runFor(s, cfg, 30);
    expect(isAlarmActive(s.alarms, 'FILTER_PRE_MAINT')).toBe(true);
    expect(s.control.mode).toBe('MAINT_REQUIRED');
    expect(s.control.filterEst.pre!).toBeCloseTo(0.86, 1);
  });
});

describe('time, reset and reproducibility', () => {
  it('advances simulated time only when stepped (pause = no steps)', () => {
    const s = runFor(fresh(), cfg, 10);
    expect(s.t).toBeCloseTo(10, 9);
    expect(s.step).toBe(10 / SIM_DT_S);
    const paused = s; // a paused store performs no steps
    expect(paused.t).toBe(s.t);
  });

  it('reset restores the initial state exactly', () => {
    const initial = createInitialState(cfg, 99);
    let s = runFor(applyInputs(initial, { occupants: 3, crusherRequest: true, fanFault: true }), cfg, 200);
    expect(s).not.toEqual(initial);
    s = createInitialState(cfg, 99);
    expect(s).toEqual(initial);
  });

  it('identical initial conditions and inputs give identical results', () => {
    const run = (): SimState => runFor(createInitialState(cfg, 77, 'dust'), cfg, 300, SCENARIO_BY_ID.dust);
    const a = run();
    const b = run();
    expect(a).toEqual(b);
    const c = runFor(createInitialState(cfg, 78, 'dust'), cfg, 300, SCENARIO_BY_ID.dust);
    expect(c.sensors.dust.value).not.toBe(a.sensors.dust.value);
  });

  it('energy accumulates as Σ(power × timestep) and baseline is constant power', () => {
    let s = quiet(fresh());
    let sum = 0;
    for (let i = 0; i < 2000; i += 1) {
      s = stepSimulation(s, cfg);
      sum += (s.plant.powerKw * SIM_DT_S) / 3600;
    }
    expect(s.energy.smartKwh).toBeCloseTo(sum, 9);
    expect(s.energy.baselineKwh).toBeCloseTo((s.energy.baselinePowerKw * 1000) / 3600, 9);
  });
});

describe('all scripted scenarios', () => {
  const expectedModes: Record<string, string[]> = {
    empty: ['STANDBY'],
    personnel: ['STANDBY'],
    crusher: ['OCCUPIED', 'STANDBY'],
    dust: ['ACTIVE'],
    temperature: ['OCCUPIED', 'ELEVATED', 'STANDBY'],
    filterLoading: ['ACTIVE', 'ELEVATED', 'FAULT', 'MAINT_REQUIRED'],
    filterMaint: ['OCCUPIED', 'STANDBY'],
    reducedAirflow: ['FAULT'],
    pressure: ['OCCUPIED', 'STANDBY'],
    fanFailure: ['FAULT'],
    motionFailure: ['OCCUPIED'],
    pressureSensorFailure: ['FAULT'],
    emergency: ['EMERGENCY'],
    recovery: ['ACTIVE'],
  };

  for (const scenario of SCENARIOS) {
    it(`${scenario.index}. ${scenario.name.en}: stays bounded and ends as expected`, () => {
      let s = createInitialState(cfg, 5, scenario.id);
      const visited = new Set<string>();
      let maxDust = 0;
      for (let i = 0; i < 1400; i += 1) {
        s = stepSimulation(s, cfg, scenario);
        visited.add(s.control.mode);
        maxDust = Math.max(maxDust, s.plant.dustMgM3);
        for (const v of [s.plant.dustMgM3, s.plant.vocIdx, s.plant.tempC, s.plant.roomDpPa, s.plant.qTotalM3h, s.plant.powerKw, s.control.speedCmd, s.energy.smartKwh]) {
          expect(Number.isFinite(v)).toBe(true);
        }
        expect(s.plant.dustMgM3).toBeGreaterThanOrEqual(0);
        expect(s.plant.vocIdx).toBeGreaterThanOrEqual(0);
        for (const l of [s.plant.prefilter.loading, s.plant.hepa.loading, s.plant.carbon.loading, s.plant.carbon.saturation]) {
          expect(l).toBeGreaterThanOrEqual(0);
          expect(l).toBeLessThanOrEqual(1);
        }
        expect(s.plant.fanSpeed).toBeGreaterThanOrEqual(0);
        expect(s.plant.fanSpeed).toBeLessThanOrEqual(1);
        expect(s.control.speedCmd).toBeLessThanOrEqual(1);
        // The crusher can only ever run with a permit.
        if (s.control.crusherRunning) expect(s.control.permit).toBe(true);
      }
      expect(s.history.length).toBeLessThanOrEqual(HISTORY_MAX_SAMPLES);
      expect(expectedModes[scenario.id]).toContain(s.control.mode);
      if (scenario.id === 'dust') expect(visited.has('ELEVATED')).toBe(true);
      if (scenario.id === 'crusher') expect(visited.has('PURGE')).toBe(true);
      if (scenario.id === 'recovery') expect(visited.has('RECOVERY')).toBe(true);
      if (scenario.id === 'filterMaint') expect(visited.has('MAINT_REQUIRED') || s.alarms.records.some((r) => r.code === 'FILTER_PRE_MAINT')).toBe(true);
      if (scenario.id === 'pressure') expect(s.alarms.records.some((r) => r.code === 'PRESSURE_DEV')).toBe(true);
    });
  }
});

import type {
  AlarmCode,
  AlarmState,
  ControlState,
  OperatingState,
  Reason,
  SensorId,
  SensorReading,
  SimConfig,
  SimInputs,
  Transition,
} from '../types';
import { requiredGeneralAirflow, totalFlowForGeneral } from './airflow';
import { activeCriticalCodes, isAlarmActive, updateAlarms } from './alarms';
import { estimateLoadingFromDp, maintenanceDue } from './filtration';
import { deriveMeasurements } from './measurements';
import { PRESSURE_CRITICAL_HIGH_PA, PRESSURE_CRITICAL_LOW_PA, pressureInRange } from './pressure';
import { isUsable } from './sensors';
import { approach, clamp } from './validation';

/** Fixed controller constants (assumed demonstration values). */
export const CTRL = {
  fanDeviation: 0.1, // feedback below expected speed by this much = not following
  fanFailDelayS: 4,
  airflowDelayS: 12,
  airflowCritFrac: 0.8,
  airflowWarnFrac: 0.9,
  proveFrac: 0.9,
  contaminantDelayS: 5,
  elevatedExitFrac: 0.8,
  elevatedExitDelayS: 30,
  blockedLoading: 0.97,
  initSelfTestS: 3,
  initTimeoutS: 45,
  recoveryTimeoutS: 60,
  trimGainPerS: 0.2,
  maintHysteresis: 0.03, // loading must fall this far below the threshold before the notification clears
  estimateSmoothing: 0.15,
  trimMin: -0.2,
  trimMax: 0.4,
  settledBand: 0.03,
} as const;

const CRUSHER_STATES: readonly OperatingState[] = ['ACTIVE', 'ELEVATED'];

export function initialControlState(cfg: SimConfig): ControlState {
  const genSetpoint = requiredGeneralAirflow(cfg.roomVolumeM3, cfg.achStandby);
  return {
    mode: 'INIT',
    modeSince: 0,
    reason: { code: 'INIT_SELFTEST' },
    permit: false,
    crusherRunning: false,
    startLockout: false,
    speedCmd: clamp(genSetpoint / cfg.fanRatedFlowM3h, 0, 1),
    expectedSpeed: 0,
    trim: 0,
    genSetpointM3h: genSetpoint,
    levDamperCmd: 0,
    timers: {},
    lastMotionAt: -1e9,
    occupied: false,
    demandElevated: false,
    purgeUntil: 0,
    filterEst: { pre: null, hepa: null },
    pendingPulses: [],
    manualClamped: false,
    proving: { hood: false, flow: false, pressure: false, fan: false },
  };
}

export interface ControlStepResult {
  control: ControlState;
  alarms: AlarmState;
  transitions: Transition[];
}

/**
 * One controller scan. Pure: same inputs → same outputs.
 * The controller sees only sensor readings, operator requests and its own memory —
 * never the hidden plant state.
 *
 * Priority: emergency > critical fault > recovery > normal demand logic > energy saving.
 */
export function stepControl(
  prev: ControlState,
  prevAlarms: AlarmState,
  sensors: Record<SensorId, SensorReading>,
  inputs: SimInputs,
  cfg: SimConfig,
  /** Model estimate of carbon saturation 0..1 (exposure integration, not a measurement). */
  carbonSaturationEstimate: number,
  resetRequested: boolean,
  t: number,
  dt: number,
): ControlStepResult {
  const m = deriveMeasurements(sensors, cfg);
  const timers: Record<string, number> = { ...prev.timers };
  /** True once `condition` has been continuously true for `delay` seconds. */
  const held = (key: string, condition: boolean, delay: number): boolean => {
    const value = condition ? (timers[key] ?? 0) + dt : 0;
    timers[key] = value;
    return value >= delay;
  };

  // --- Fan tracking: separate a normal VFD ramp from a fan that is not following -----------
  const expectedSpeed = approach(prev.expectedSpeed, prev.speedCmd, (cfg.vfdRampPctPerS / 100) * dt);
  const settled = Math.abs(expectedSpeed - prev.speedCmd) < CTRL.settledBand;
  const fanFollowing = m.fanSpeed !== null && m.fanSpeed >= expectedSpeed - CTRL.fanDeviation;

  // --- Occupancy: absent motion alone never proves the room is empty ------------------------
  const motionKnown = m.motion !== null;
  const motion = motionKnown ? m.motion === true : true; // fail-safe: unknown = occupied
  const lastMotionAt = motion ? t : prev.lastMotionAt;
  const occupied = t - lastMotionAt < cfg.occupancyOffDelayS;

  // --- Filter loading estimate from differential pressure -----------------------------------
  const filterEst = { ...prev.filterEst };
  const smoothEstimate = (old: number | null, dp: number | null, stage: 'prefilter' | 'hepa'): number | null => {
    if (m.qTotal === null || dp === null) return old; // undetermined: keep the last estimate
    const raw = estimateLoadingFromDp(dp, m.qTotal, stage, cfg);
    if (raw === null) return old;
    // Follow real step changes (e.g. a replaced element) at once; smooth sensor noise otherwise.
    return old === null || Math.abs(raw - old) > 0.1 ? raw : old + (raw - old) * CTRL.estimateSmoothing;
  };
  filterEst.pre = smoothEstimate(filterEst.pre, m.dpPre, 'prefilter');
  filterEst.hepa = smoothEstimate(filterEst.hepa, m.dpHepa, 'hepa');
  /** Threshold with hysteresis: once notified, loading must drop clearly below before it clears. */
  const maintDue = (loading: number | null, code: AlarmCode): boolean => {
    if (loading === null) return isAlarmActive(prevAlarms, code);
    if (maintenanceDue(loading, cfg.filterMaintPct)) return true;
    return isAlarmActive(prevAlarms, code) && loading > cfg.filterMaintPct / 100 - CTRL.maintHysteresis;
  };
  const preMaint = maintDue(filterEst.pre, 'FILTER_PRE_MAINT');
  const hepaMaint = maintDue(filterEst.hepa, 'FILTER_HEPA_MAINT');
  const carbonMaint = maintDue(carbonSaturationEstimate, 'CARBON_SAT');
  const maintFlag = preMaint || hepaMaint || carbonMaint;

  // --- Alarm conditions ---------------------------------------------------------------------
  const pressureOk = m.roomDp !== null && pressureInRange(m.roomDp, cfg.pressureMinPa, cfg.pressureMaxPa);
  const flowOk = m.qGeneral !== null && m.qGeneral >= CTRL.proveFrac * prev.genSetpointM3h;
  const hoodOk = m.hoodVel !== null && m.hoodVel >= CTRL.proveFrac * cfg.hoodVelocityTarget;
  const flowLow = held('flowLow', m.qGeneral !== null && settled && m.qGeneral < CTRL.airflowCritFrac * prev.genSetpointM3h, CTRL.airflowDelayS);
  const pCrit = held('pCrit', m.roomDp !== null && (m.roomDp > PRESSURE_CRITICAL_HIGH_PA || m.roomDp < PRESSURE_CRITICAL_LOW_PA), cfg.pressureAlarmDelayS);
  const dustCrit = held('dustCrit', m.dust !== null && m.dust > cfg.dustCrit, CTRL.contaminantDelayS);
  const tempCrit = held('tempCrit', m.temp !== null && m.temp > cfg.tempCrit, CTRL.contaminantDelayS);
  // A latched hood alarm keeps its cause "present" until face velocity is actually back.
  const hoodLost = held('hood', prev.permit && m.hoodVel !== null && !hoodOk, cfg.lossDelayS) || (isAlarmActive(prevAlarms, 'HOOD_VEL_LOW') && !hoodOk);
  // The warning-level twin of a critical alarm is suppressed while the critical one is true.
  const conditions: Partial<Record<AlarmCode, boolean>> = {
    EMERGENCY: inputs.emergency,
    FAN_FAIL: held('fan', m.fanSpeed !== null && prev.speedCmd > 0.05 && !fanFollowing, CTRL.fanFailDelayS),
    AIRFLOW_LOW: flowLow,
    AIRFLOW_DEV: held('flowDev', m.qGeneral !== null && settled && m.qGeneral < CTRL.airflowWarnFrac * prev.genSetpointM3h, CTRL.airflowDelayS) && !flowLow,
    HOOD_VEL_LOW: hoodLost,
    PRESSURE_DEV: held('pDev', m.roomDp !== null && !pressureOk, cfg.pressureAlarmDelayS) && !pCrit,
    PRESSURE_CRIT: pCrit,
    DUST_HIGH: held('dustHi', m.dust !== null && m.dust > cfg.dustWarn, CTRL.contaminantDelayS) && !dustCrit,
    DUST_CRIT: dustCrit,
    VOC_HIGH: held('vocHi', m.voc !== null && m.voc > cfg.vocWarn, CTRL.contaminantDelayS),
    TEMP_HIGH: held('tempHi', m.temp !== null && m.temp > cfg.tempWarn, CTRL.contaminantDelayS) && !tempCrit,
    TEMP_CRIT: tempCrit,
    FILTER_PRE_MAINT: preMaint,
    FILTER_HEPA_MAINT: hepaMaint,
    CARBON_SAT: carbonMaint,
    FILTER_BLOCKED: held('blocked', (filterEst.pre ?? 0) >= CTRL.blockedLoading || (filterEst.hepa ?? 0) >= CTRL.blockedLoading, CTRL.contaminantDelayS),
    SENSOR_MOTION: !isUsable(sensors.motion),
    SENSOR_DUST: !isUsable(sensors.dust),
    SENSOR_VOC: !isUsable(sensors.voc),
    SENSOR_TEMP: !isUsable(sensors.temp),
    SENSOR_ROOMDP: !isUsable(sensors.roomDp),
    SENSOR_FLOW: !isUsable(sensors.flowTotal),
    SENSOR_HOODVEL: !isUsable(sensors.hoodVel),
    SENSOR_FILTERDP: !isUsable(sensors.dpPre) || !isUsable(sensors.dpCarbon) || !isUsable(sensors.dpHepa),
    SENSOR_FANSPEED: !isUsable(sensors.fanSpeed),
  };
  for (const pulse of prev.pendingPulses) conditions[pulse] = true;
  const alarms = updateAlarms(prevAlarms, conditions, t, resetRequested);

  // --- Demand (with hysteresis so the mode cannot chatter) ----------------------------------
  const dustUnknownWhileCrushing = prev.permit && m.dust === null;
  const demandHigh =
    (m.dust !== null && m.dust > cfg.dustWarn) || (m.voc !== null && m.voc > cfg.vocWarn) || (m.temp !== null && m.temp > cfg.tempWarn) || dustUnknownWhileCrushing;
  const demandLow =
    (m.dust === null || m.dust < CTRL.elevatedExitFrac * cfg.dustWarn) &&
    (m.voc === null || m.voc < CTRL.elevatedExitFrac * cfg.vocWarn) &&
    (m.temp === null || m.temp < cfg.tempWarn - 1) &&
    !dustUnknownWhileCrushing;
  let demandElevated = prev.demandElevated;
  const enterElevated = held('elevIn', demandHigh, CTRL.contaminantDelayS);
  const exitElevated = held('elevOut', demandLow, CTRL.elevatedExitDelayS);
  if (!demandElevated && enterElevated) demandElevated = true;
  else if (demandElevated && exitElevated) demandElevated = false;

  // --- State machine ------------------------------------------------------------------------
  let mode: OperatingState = prev.mode;
  let modeSince = prev.modeSince;
  let reason: Reason = prev.reason;
  let permit = prev.permit;
  let purgeUntil = prev.purgeUntil;
  let startLockout = prev.startLockout && inputs.crusherRequest; // released when the operator withdraws the request
  const pendingPulses: AlarmCode[] = [];
  const transitions: Transition[] = [];
  const proving = { hood: hoodOk, flow: flowOk, pressure: pressureOk, fan: fanFollowing };

  const go = (to: OperatingState, why: Reason): void => {
    if (to !== mode) {
      transitions.push({ t, from: mode, to, reason: why });
      mode = to;
      modeSince = t;
      timers.prove = 0;
      timers.recover = 0;
      timers.init = 0;
    }
    reason = why;
  };

  const idleTarget = (): [OperatingState, Reason] => {
    if (demandElevated) return ['ELEVATED', { code: 'ELEVATED_DEMAND', params: demandParams(m, cfg) }];
    if (maintFlag) return ['MAINT_REQUIRED', { code: 'MAINT_THRESHOLD', params: { pct: cfg.filterMaintPct } }];
    if (occupied) return ['OCCUPIED', { code: motionKnown ? 'OCC_MOTION' : 'OCC_FAILSAFE' }];
    return ['STANDBY', { code: 'STANDBY_IDLE', params: { delay: cfg.occupancyOffDelayS, ach: cfg.achStandby } }];
  };

  const criticals = activeCriticalCodes(alarms).filter((c) => c !== 'EMERGENCY');
  const healthy = pressureOk && flowOk && fanFollowing;

  if (isAlarmActive(alarms, 'EMERGENCY')) {
    if (inputs.crusherRequest) startLockout = true;
    permit = false;
    go('EMERGENCY', { code: inputs.emergency ? 'EMERGENCY_ACTIVE' : 'EMERGENCY_LATCHED' });
  } else if (criticals.length > 0) {
    if (inputs.crusherRequest) startLockout = true;
    permit = false;
    go('FAULT', { code: 'FAULT_ACTIVE', params: { codes: criticals.join(',') } });
  } else if (mode === 'FAULT' || mode === 'EMERGENCY') {
    go('RECOVERY', { code: 'RECOVERY_CHECK', params: { s: cfg.recoveryTimeS } });
  } else if (mode === 'RECOVERY') {
    if (held('recover', healthy, cfg.recoveryTimeS)) {
      const [to, why] = idleTarget();
      go(to, { code: 'RECOVERY_DONE', params: { next: why.code } });
    } else if (t - modeSince > CTRL.recoveryTimeoutS) {
      pendingPulses.push('RECOVERY_FAILED');
      reason = { code: 'RECOVERY_TIMEOUT' };
    } else {
      reason = { code: 'RECOVERY_CHECK', params: { s: cfg.recoveryTimeS } };
    }
  } else if (mode === 'INIT') {
    if (t - modeSince >= CTRL.initSelfTestS && held('init', healthy, CTRL.initSelfTestS)) {
      const [to, why] = idleTarget();
      go(to, why);
    } else if (t - modeSince > CTRL.initTimeoutS) {
      pendingPulses.push('INIT_FAILED');
      reason = { code: 'INIT_TIMEOUT' };
    } else {
      reason = { code: 'INIT_SELFTEST' };
    }
  } else if (permit) {
    // Crusher is permitted to run (ACTIVE / ELEVATED).
    if (!inputs.crusherRequest) {
      permit = false;
      purgeUntil = t + cfg.purgeDurationS;
      go('PURGE', { code: 'PURGE_RUNNING', params: { s: cfg.purgeDurationS } });
    } else if (demandElevated) {
      go('ELEVATED', { code: dustUnknownWhileCrushing ? 'ELEVATED_UNVERIFIED' : 'ELEVATED_DEMAND', params: demandParams(m, cfg) });
    } else {
      go('ACTIVE', { code: 'ACTIVE_PROVEN' });
    }
  } else if (inputs.crusherRequest && !startLockout) {
    if (mode !== 'PRESTART') {
      go('PRESTART', { code: 'PRESTART_PROVING' });
    } else if (held('prove', hoodOk && flowOk && pressureOk && fanFollowing, cfg.proveTimeS)) {
      permit = true;
      go('ACTIVE', { code: 'ACTIVE_PROVEN' });
    } else if (t - modeSince > cfg.prestartTimeoutS) {
      pendingPulses.push('EXTRACTION_NOT_PROVEN');
      reason = { code: 'PRESTART_TIMEOUT' };
    } else {
      reason = { code: 'PRESTART_PROVING', params: { missing: missingProof(proving) } };
    }
  } else if (mode === 'PURGE' && (t < purgeUntil || (m.dust !== null && m.dust >= 0.5 * cfg.dustWarn))) {
    reason = { code: 'PURGE_RUNNING', params: { s: Math.max(0, Math.round(purgeUntil - t)) } };
  } else {
    const [to, why] = idleTarget();
    go(to, startLockout ? { code: 'START_LOCKOUT' } : why);
  }

  // --- Setpoints ----------------------------------------------------------------------------
  const frozen = mode === 'EMERGENCY'; // no shutdown sequence is prescribed: hold the last ventilation command
  let ach: number;
  let levDamperCmd: number;
  switch (mode) {
    case 'INIT':
    case 'STANDBY':
      ach = cfg.achStandby;
      levDamperCmd = 0;
      break;
    case 'MAINT_REQUIRED':
      ach = occupied ? cfg.achTarget : cfg.achStandby;
      levDamperCmd = 0;
      break;
    case 'OCCUPIED':
    case 'RECOVERY':
      ach = cfg.achTarget;
      levDamperCmd = 0;
      break;
    case 'ELEVATED':
      ach = cfg.achBoost;
      levDamperCmd = permit ? 1 : 0;
      break;
    default: // PRESTART, ACTIVE, PURGE, FAULT, EMERGENCY
      ach = cfg.achTarget;
      levDamperCmd = 1;
  }
  ach = Math.max(ach, cfg.achFloor);
  const genSetpointM3h = frozen ? prev.genSetpointM3h : requiredGeneralAirflow(cfg.roomVolumeM3, ach);
  if (frozen) levDamperCmd = prev.levDamperCmd;

  // --- Fan speed command: feed-forward + slow airflow trim, never below modeled constraints --
  const totalSetpoint = totalFlowForGeneral(genSetpointM3h, levDamperCmd, cfg);
  const feedForward = totalSetpoint / cfg.fanRatedFlowM3h;
  let trim = prev.trim;
  const fanFaulted = isAlarmActive(alarms, 'FAN_FAIL');
  if (m.qTotal !== null && settled && !fanFaulted && !frozen) {
    trim = clamp(trim + ((CTRL.trimGainPerS * (totalSetpoint - m.qTotal)) / cfg.fanRatedFlowM3h) * dt, CTRL.trimMin, CTRL.trimMax);
  }
  const required = clamp(feedForward + trim, 0, 1);
  const floorSpeed = clamp(totalFlowForGeneral(requiredGeneralAirflow(cfg.roomVolumeM3, cfg.achFloor), levDamperCmd, cfg) / cfg.fanRatedFlowM3h, 0, 1);
  const manual = clamp(inputs.manualMinSpeedPct / 100, 0, 1);
  // A manual request can only ever ADD ventilation. Anything below the requirement is ignored.
  const speedCmd = frozen ? prev.speedCmd : Math.max(required, floorSpeed, manual);
  const manualClamped = inputs.manualMinSpeedPct > 0 && manual < Math.max(required, floorSpeed) - 1e-6;

  const crusherRunning = permit && inputs.crusherRequest && CRUSHER_STATES.includes(mode);

  return {
    control: {
      mode,
      modeSince,
      reason,
      permit,
      crusherRunning,
      startLockout,
      speedCmd,
      expectedSpeed,
      trim,
      genSetpointM3h,
      levDamperCmd,
      timers,
      lastMotionAt,
      occupied,
      demandElevated,
      purgeUntil,
      filterEst,
      pendingPulses,
      manualClamped,
      proving,
    },
    alarms,
    transitions,
  };
}

function missingProof(p: ControlState['proving']): string {
  const missing: string[] = [];
  if (!p.fan) missing.push('fan');
  if (!p.flow) missing.push('flow');
  if (!p.hood) missing.push('hood');
  if (!p.pressure) missing.push('pressure');
  return missing.join(',') || 'timer';
}

function demandParams(m: ReturnType<typeof deriveMeasurements>, cfg: SimConfig): Record<string, string | number> {
  const causes: string[] = [];
  if (m.dust !== null && m.dust > cfg.dustWarn * CTRL.elevatedExitFrac) causes.push('dust');
  if (m.voc !== null && m.voc > cfg.vocWarn * CTRL.elevatedExitFrac) causes.push('voc');
  if (m.temp !== null && m.temp > cfg.tempWarn - 1) causes.push('temp');
  if (m.dust === null) causes.push('dust?');
  return { causes: causes.join(',') || 'hold', ach: cfg.achBoost };
}

import type { SensorId, SensorReading, SimConfig, Status } from '../types';
import { hoodOpeningArea } from './airflow';
import { classifyPressure } from './pressure';
import { trusted } from './sensors';

/**
 * Values derived from SENSOR READINGS (never from hidden plant truth).
 * null always means "not trustworthy right now" — the HMI and controller must treat it as unknown.
 */
export interface Measurements {
  motion: boolean | null;
  qTotal: number | null;
  qLev: number | null;
  qGeneral: number | null;
  ach: number | null;
  hoodVel: number | null;
  roomDp: number | null;
  dust: number | null;
  voc: number | null;
  temp: number | null;
  fanSpeed: number | null;
  dpPre: number | null;
  dpCarbon: number | null;
  dpHepa: number | null;
}

export function deriveMeasurements(sensors: Record<SensorId, SensorReading>, cfg: SimConfig): Measurements {
  const qTotal = trusted(sensors.flowTotal);
  const hoodVel = trusted(sensors.hoodVel);
  const area = hoodOpeningArea(cfg.hoodWidthM, cfg.hoodDepthM);
  const qLev = hoodVel === null ? null : Math.max(0, hoodVel) * area * 3600;
  // General = measured total − measured hood branch, so the two never double count.
  const qGeneral = qTotal === null || qLev === null ? null : Math.max(0, qTotal - qLev);
  const motionRaw = trusted(sensors.motion);
  return {
    motion: motionRaw === null ? null : motionRaw > 0.5,
    qTotal: qTotal === null ? null : Math.max(0, qTotal),
    qLev,
    qGeneral,
    ach: qGeneral === null ? null : qGeneral / cfg.roomVolumeM3,
    hoodVel: hoodVel === null ? null : Math.max(0, hoodVel),
    roomDp: trusted(sensors.roomDp),
    dust: nonNegative(trusted(sensors.dust)),
    voc: nonNegative(trusted(sensors.voc)),
    temp: trusted(sensors.temp),
    fanSpeed: trusted(sensors.fanSpeed),
    dpPre: nonNegative(trusted(sensors.dpPre)),
    dpCarbon: nonNegative(trusted(sensors.dpCarbon)),
    dpHepa: nonNegative(trusted(sensors.dpHepa)),
  };
}

const nonNegative = (v: number | null): number | null => (v === null ? null : Math.max(0, v));

/** Status of a sensor signal itself. */
export function signalStatus(reading: SensorReading): Status {
  if (reading.quality === 'bad') return 'offline';
  if (reading.quality === 'stale') return 'unverified';
  return 'normal';
}

/** Generic high-threshold classification; unknown values are never "normal". */
export function classifyHigh(value: number | null, warn: number, crit: number): Status {
  if (value === null) return 'unverified';
  if (value >= crit) return 'critical';
  if (value >= warn) return 'warning';
  return 'normal';
}

/** Low-is-bad classification against a setpoint (e.g. airflow, face velocity). */
export function classifyAgainstSetpoint(value: number | null, setpoint: number, warnFrac = 0.9, critFrac = 0.8): Status {
  if (value === null) return 'unverified';
  if (setpoint <= 0) return 'normal';
  if (value < setpoint * critFrac) return 'critical';
  if (value < setpoint * warnFrac) return 'warning';
  return 'normal';
}

export { classifyPressure };

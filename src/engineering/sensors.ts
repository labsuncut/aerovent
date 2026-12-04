import type { SensorFault, SensorId, SensorReading, SignalQuality } from '../types';

export const SENSOR_IDS: readonly SensorId[] = [
  'motion', 'dust', 'voc', 'temp', 'roomDp', 'flowTotal', 'hoodVel', 'dpPre', 'dpCarbon', 'dpHepa', 'fanSpeed',
];

/** Noise standard deviation per sensor: absolute + proportional part (assumed). */
const NOISE: Record<SensorId, { abs: number; rel: number }> = {
  motion: { abs: 0, rel: 0 },
  dust: { abs: 0.01, rel: 0.02 },
  voc: { abs: 0.05, rel: 0.02 },
  temp: { abs: 0.03, rel: 0 },
  roomDp: { abs: 0.12, rel: 0 },
  flowTotal: { abs: 2, rel: 0.004 },
  hoodVel: { abs: 0.005, rel: 0.004 },
  dpPre: { abs: 0.3, rel: 0.005 },
  dpCarbon: { abs: 0.3, rel: 0.005 },
  dpHepa: { abs: 0.3, rel: 0.005 },
  fanSpeed: { abs: 0, rel: 0 },
};

export function noiseSigma(id: SensorId, truth: number): number {
  const n = NOISE[id];
  return n.abs + n.rel * Math.abs(truth);
}

/**
 * One sensor sample.
 *  ok     → fresh value (truth + optional noise), quality good.
 *  frozen → transmitter stops updating; last value is retained and becomes STALE after the timeout.
 *  failed → no signal; value null, quality BAD immediately.
 */
export function sampleSensor(
  previous: SensorReading,
  truth: number,
  fault: SensorFault,
  noise: number,
  t: number,
  staleTimeoutS: number,
): SensorReading {
  if (fault === 'failed') return { value: null, quality: 'bad', updatedAt: previous.updatedAt };
  if (fault === 'frozen') {
    const quality: SignalQuality = t - previous.updatedAt > staleTimeoutS ? 'stale' : previous.quality === 'bad' ? 'bad' : 'good';
    return { value: previous.value, quality, updatedAt: previous.updatedAt };
  }
  const value = truth + noise;
  if (!Number.isFinite(value)) return { value: null, quality: 'bad', updatedAt: previous.updatedAt };
  return { value, quality: 'good', updatedAt: t };
}

/** A reading may be used for control or shown as a live value only when this is true. */
export function isUsable(reading: SensorReading | undefined): reading is SensorReading & { value: number } {
  return !!reading && reading.quality === 'good' && reading.value !== null && Number.isFinite(reading.value);
}

/** Value if trustworthy, otherwise null. Use this everywhere instead of reading `.value` directly. */
export function trusted(reading: SensorReading | undefined): number | null {
  return isUsable(reading) ? reading.value : null;
}

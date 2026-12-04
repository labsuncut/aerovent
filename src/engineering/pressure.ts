import type { Status } from '../types';
import { requireFinite, requirePositive } from './validation';

/**
 * Quasi-steady room differential pressure from the supply/exhaust imbalance.
 * The imbalance must be made up through envelope leakage: Q_leak = C·|ΔP|ⁿ, so
 *   ΔP = −sign(Q_exh − Q_sup) · (|Q_exh − Q_sup| / C)^(1/n)
 * Negative result = room below surroundings (containment direction).
 * Pressure therefore depends on the airflow balance and leakage, not on fan speed alone.
 */
export function roomPressureFromImbalance(exhaustM3h: number, supplyM3h: number, leakCoeff: number, leakExp: number): number {
  requireFinite(exhaustM3h, 'Exhaust airflow');
  requireFinite(supplyM3h, 'Supply airflow');
  requirePositive(leakCoeff, 'Leakage coefficient');
  requirePositive(leakExp, 'Leakage exponent');
  const imbalance = exhaustM3h - supplyM3h;
  if (imbalance === 0) return 0;
  const magnitude = Math.pow(Math.abs(imbalance) / leakCoeff, 1 / leakExp);
  return imbalance > 0 ? -magnitude : magnitude;
}

/** True when the pressure lies inside the stated range, limits included. */
export function pressureInRange(pressurePa: number, minPa: number, maxPa: number): boolean {
  return Number.isFinite(pressurePa) && pressurePa >= minPa && pressurePa <= maxPa;
}

/** Margin (Pa) beyond the stated range at which the demo treats pressure as critical. */
export const PRESSURE_CRITICAL_HIGH_PA = -1;
export const PRESSURE_CRITICAL_LOW_PA = -30;

export function classifyPressure(pressurePa: number | null, minPa: number, maxPa: number): Status {
  if (pressurePa === null || !Number.isFinite(pressurePa)) return 'unverified';
  if (pressureInRange(pressurePa, minPa, maxPa)) return 'normal';
  if (pressurePa > PRESSURE_CRITICAL_HIGH_PA || pressurePa < PRESSURE_CRITICAL_LOW_PA) return 'critical';
  return 'warning';
}

import { RESISTANCE_SHARES } from '../configuration/defaults';
import type { SimConfig } from '../types';
import { loadingFromMultiplier } from './airflow';
import { clamp, requireNonNegative, requirePositive } from './validation';

/** New loading fraction after collecting `massMg` on a filter of `capacityG`. Bounded to 0..1. */
export function advanceLoading(loading: number, massMg: number, capacityG: number): number {
  requirePositive(capacityG, 'Filter capacity');
  requireNonNegative(massMg, 'Collected mass');
  return clamp(loading + massMg / (capacityG * 1000), 0, 1);
}

/** Maintenance notification is due at or above the threshold (source proposal: 85 %). */
export function maintenanceDue(loadingFraction: number, thresholdPct: number): boolean {
  return Number.isFinite(loadingFraction) && loadingFraction * 100 >= thresholdPct - 1e-9;
}

/**
 * Estimate particulate loading from a measured pressure drop and measured total flow.
 * Returns null when flow is too low for the ratio to mean anything (undetermined).
 * Applies to particulate filters only: carbon saturation cannot be inferred this way.
 */
export function estimateLoadingFromDp(dpPa: number, totalFlowM3h: number, stage: 'prefilter' | 'hepa', cfg: SimConfig): number | null {
  if (!Number.isFinite(dpPa) || !Number.isFinite(totalFlowM3h)) return null;
  const q = totalFlowM3h / cfg.fanRatedFlowM3h;
  if (q < 0.15) return null;
  const cleanDp = cfg.fanDesignPa * RESISTANCE_SHARES[stage] * q * q;
  return loadingFromMultiplier(dpPa / cleanDp);
}

/**
 * Model estimate of hours until the threshold is reached at the current loading rate.
 * null = not determinable (no meaningful loading rate). Not a measured remaining life.
 */
export function remainingHoursEstimate(loading: number, ratePerHour: number, thresholdPct: number): number | null {
  if (!Number.isFinite(ratePerHour) || ratePerHour <= 1e-9) return null;
  const remaining = thresholdPct / 100 - loading;
  if (remaining <= 0) return 0;
  return remaining / ratePerHour;
}

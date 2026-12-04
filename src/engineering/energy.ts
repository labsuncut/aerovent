import { clamp, requireNonNegative, requirePositive } from './validation';

/**
 * Idealised fan affinity law: P = P_rated × (speed/rated_speed)³.
 * Ignores motor/VFD efficiency changes, static-pressure control offsets and system effects.
 */
export function affinityPowerKw(ratedPowerKw: number, speedRatio: number): number {
  requireNonNegative(ratedPowerKw, 'Rated power');
  const s = clamp(Number.isFinite(speedRatio) ? speedRatio : 0, 0, 1);
  return ratedPowerKw * s * s * s;
}

/** Energy [kWh] added over one step = power [kW] × timestep [h]. */
export function energyIncrementKwh(powerKw: number, dtHours: number): number {
  requireNonNegative(powerKw, 'Power');
  requireNonNegative(dtHours, 'Timestep');
  return powerKw * dtHours;
}

/** Energy [kWh] = Σ(power_kW × timestep_hours) over a series of samples. */
export function integrateEnergyKwh(powersKw: readonly number[], dtHours: number): number {
  return powersKw.reduce((sum, p) => sum + energyIncrementKwh(p, dtHours), 0);
}

/**
 * Savings % = (baseline − simulated) / baseline × 100.
 * Returns null when the baseline is zero (comparison undefined) instead of dividing by zero.
 */
export function savingsPercent(baselineKwh: number, simulatedKwh: number): number | null {
  if (!Number.isFinite(baselineKwh) || !Number.isFinite(simulatedKwh) || baselineKwh <= 0) return null;
  return ((baselineKwh - simulatedKwh) / baselineKwh) * 100;
}

export function energyCost(energyKwh: number, tariffPerKwh: number): number {
  requireNonNegative(energyKwh, 'Energy');
  requireNonNegative(tariffPerKwh, 'Tariff');
  return energyKwh * tariffPerKwh;
}

export interface AnnualProjection {
  baselineKwh: number;
  smartKwh: number;
  savedKwh: number;
  baselineCost: number;
  smartCost: number;
  savedCost: number;
  /** null unless an emission factor > 0 was entered. */
  savedCo2Kg: number | null;
}

/**
 * Projects the simulated average powers over `annualHours`.
 * Assumes the simulated duty profile repeats unchanged for those hours — disclosed in the UI.
 * Returns null until some simulated time exists.
 */
export function projectAnnual(
  baselineKwh: number,
  smartKwh: number,
  simulatedHours: number,
  annualHours: number,
  tariffPerKwh: number,
  emissionFactorKgPerKwh: number,
): AnnualProjection | null {
  if (!(simulatedHours > 0) || !(annualHours > 0)) return null;
  const scale = annualHours / simulatedHours;
  const b = baselineKwh * scale;
  const s = smartKwh * scale;
  return {
    baselineKwh: b,
    smartKwh: s,
    savedKwh: b - s,
    baselineCost: b * tariffPerKwh,
    smartCost: s * tariffPerKwh,
    savedCost: (b - s) * tariffPerKwh,
    savedCo2Kg: emissionFactorKgPerKwh > 0 ? (b - s) * emissionFactorKgPerKwh : null,
  };
}

/**
 * Simple payback [years] = extra capital / net annual saving.
 * Returns null when there is no positive net annual saving — never a misleading positive payback.
 * Returns 0 when the smart system costs no more up front and still saves money.
 */
export function simplePaybackYears(extraCapex: number, netAnnualSaving: number): number | null {
  if (!Number.isFinite(extraCapex) || !Number.isFinite(netAnnualSaving)) return null;
  if (netAnnualSaving <= 0) return null;
  if (extraCapex <= 0) return 0;
  return extraCapex / netAnnualSaving;
}

/** Undiscounted life-cycle cost = capital + years × (annual energy cost + annual maintenance). */
export function lifeCycleCost(capex: number, annualEnergyCost: number, annualMaintenance: number, years: number): number {
  requireNonNegative(capex, 'Capital cost');
  requireNonNegative(annualEnergyCost, 'Annual energy cost');
  requireNonNegative(annualMaintenance, 'Annual maintenance');
  requirePositive(years, 'Life-cycle period');
  return capex + years * (annualEnergyCost + annualMaintenance);
}

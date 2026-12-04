import { clamp, requireNonNegative, requirePositive } from './validation';

/**
 * Illustrative well-mixed single-zone mass balance, solved exactly over one step:
 *   V·dC/dt = S − (Q + k·V)·C
 *   C(t+Δt) = C_ss + (C − C_ss)·e^(−λΔt),  λ = (Q + k·V)/V,  C_ss = S/(Q + k·V)
 * Units: C [unit/m³], S [unit/h], Q [m³/h], k [1/h], V [m³], Δt [h].
 * The exact form is unconditionally stable and can never produce a negative concentration.
 */
export function stepWellMixed(
  concentration: number,
  sourceToRoomPerH: number,
  removalFlowM3h: number,
  firstOrderLossPerH: number,
  volumeM3: number,
  dtHours: number,
): number {
  requirePositive(volumeM3, 'Room volume');
  requireNonNegative(dtHours, 'Timestep');
  const c0 = Math.max(0, Number.isFinite(concentration) ? concentration : 0);
  const s = Math.max(0, sourceToRoomPerH);
  const sink = Math.max(0, removalFlowM3h) + Math.max(0, firstOrderLossPerH) * volumeM3;
  if (sink <= 1e-12) return c0 + (s * dtHours) / volumeM3;
  const steady = s / sink;
  const lambda = sink / volumeM3;
  return Math.max(0, steady + (c0 - steady) * Math.exp(-lambda * dtHours));
}

/**
 * Illustrative source-capture efficiency of the hood as a function of face velocity.
 * Reaches `maxEfficiency` at the target velocity and falls off below it. Not a validated hood model.
 */
export function captureEfficiency(faceVelocity: number, targetVelocity: number, maxEfficiency: number): number {
  if (!(targetVelocity > 0) || !(faceVelocity > 0)) return 0;
  const ratio = clamp(faceVelocity / targetVelocity, 0, 1);
  return clamp(maxEfficiency, 0, 1) * Math.pow(ratio, 1.5);
}

/** Volumetric heat capacity of air, kWh per m³ per K (ρ·cp = 1.2 kg/m³ × 1.005 kJ/kg·K ÷ 3600). */
export const AIR_VOLUMETRIC_HEAT_KWH = (1.2 * 1.005) / 3600;

/**
 * Lumped room air temperature step.
 *   C·dT/dt = H − Q·ρcp·(T − T_supply) − UA·(T − T_ambient)
 */
export function stepTemperature(
  tempC: number,
  heatKw: number,
  exhaustFlowM3h: number,
  supplyTempC: number,
  ambientTempC: number,
  uaKwPerK: number,
  volumeM3: number,
  thermalMassMult: number,
  dtHours: number,
): number {
  requirePositive(volumeM3, 'Room volume');
  const capacity = volumeM3 * AIR_VOLUMETRIC_HEAT_KWH * Math.max(1, thermalMassMult);
  const ventLoss = Math.max(0, exhaustFlowM3h) * AIR_VOLUMETRIC_HEAT_KWH; // kW per K
  const totalLoss = ventLoss + Math.max(0, uaKwPerK);
  if (totalLoss <= 1e-12) return tempC + (heatKw * dtHours) / capacity;
  const steady = (heatKw + ventLoss * supplyTempC + uaKwPerK * ambientTempC) / totalLoss;
  const next = steady + (tempC - steady) * Math.exp((-totalLoss / capacity) * dtHours);
  return clamp(next, -40, 120);
}

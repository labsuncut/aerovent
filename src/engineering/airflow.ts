import { DUST_SPLIT, FILTER_LOADING_K, RESISTANCE_SHARES } from '../configuration/defaults';
import type { SimConfig } from '../types';
import { clamp, requireNonNegative, requirePositive } from './validation';

/** Q_general [m³/h] = V [m³] × ACH [1/h]. */
export function requiredGeneralAirflow(roomVolumeM3: number, ach: number): number {
  requirePositive(roomVolumeM3, 'Room volume');
  requireNonNegative(ach, 'Air change rate');
  return roomVolumeM3 * ach;
}

/** ACH_actual [1/h] = Q_general_actual [m³/h] / V [m³]. */
export function actualAch(generalAirflowM3h: number, roomVolumeM3: number): number {
  requirePositive(roomVolumeM3, 'Room volume');
  requireNonNegative(generalAirflowM3h, 'Airflow');
  return generalAirflowM3h / roomVolumeM3;
}

/** Hood opening area [m²] = width × depth. Depth is an assumption in this simulator. */
export function hoodOpeningArea(widthM: number, depthM: number): number {
  requirePositive(widthM, 'Hood width');
  requirePositive(depthM, 'Hood depth');
  return widthM * depthM;
}

/**
 * Q_hood [m³/h] = face velocity [m/s] × opening area [m²] × 3600 [s/h].
 * Valid for FACE velocity at the opening plane only — not capture velocity at a distance.
 */
export function hoodAirflow(faceVelocityMs: number, openingAreaM2: number): number {
  requireNonNegative(faceVelocityMs, 'Face velocity');
  requirePositive(openingAreaM2, 'Opening area');
  return faceVelocityMs * openingAreaM2 * 3600;
}

/** Face velocity [m/s] = Q [m³/h] / (area [m²] × 3600). */
export function hoodFaceVelocity(hoodAirflowM3h: number, openingAreaM2: number): number {
  requireNonNegative(hoodAirflowM3h, 'Hood airflow');
  requirePositive(openingAreaM2, 'Opening area');
  return hoodAirflowM3h / (openingAreaM2 * 3600);
}

/** Design airflows for a configuration: general, hood and their (non-double-counted) sum. */
export function designAirflows(cfg: SimConfig): { general: number; hood: number; combined: number; hoodArea: number } {
  const hoodArea = hoodOpeningArea(cfg.hoodWidthM, cfg.hoodDepthM);
  const general = requiredGeneralAirflow(cfg.roomVolumeM3, cfg.achTarget);
  const hood = hoodAirflow(cfg.hoodVelocityTarget, hoodArea);
  return { general, hood, combined: general + hood, hoodArea };
}

/** Filter resistance multiplier vs clean, as a function of loading fraction 0..1 (assumed quadratic). */
export function filterResistanceMultiplier(loading: number): number {
  const l = clamp(loading, 0, 1);
  return 1 + FILTER_LOADING_K * l * l;
}

/** Inverse of filterResistanceMultiplier. */
export function loadingFromMultiplier(multiplier: number): number {
  if (!Number.isFinite(multiplier) || multiplier <= 1) return 0;
  return clamp(Math.sqrt((multiplier - 1) / FILTER_LOADING_K), 0, 1);
}

export interface SystemResistanceInput {
  prefilterLoading: number;
  hepaLoading: number;
  carbonLoading: number;
  /** Fraction of duct free area blocked, 0..0.95. */
  ductObstruction: number;
}

/** System resistance relative to the clean design system (1.0 = clean). */
export function relativeSystemResistance(r: SystemResistanceInput): number {
  const open = 1 - clamp(r.ductObstruction, 0, 0.95);
  return (
    RESISTANCE_SHARES.duct / (open * open) +
    RESISTANCE_SHARES.prefilter * filterResistanceMultiplier(r.prefilterLoading) +
    RESISTANCE_SHARES.carbon * filterResistanceMultiplier(r.carbonLoading) +
    RESISTANCE_SHARES.hepa * filterResistanceMultiplier(r.hepaLoading)
  );
}

export interface FlowSolution {
  qTotalM3h: number;
  qGeneralM3h: number;
  qLevM3h: number;
  hoodVelocity: number;
  dpPre: number;
  dpCarbon: number;
  dpHepa: number;
}

/**
 * Operating point of an idealised parabolic fan curve against a quadratic system curve.
 *   fan:    ΔP = P0·s² − (P0 − Pd)·q²        (q = Q/Q_rated, s = speed ratio)
 *   system: ΔP = Pd·r·q²                      (r = relative resistance)
 *   ⇒  q = s·√( P0 / ((P0 − Pd) + Pd·r) )
 * Total flow is then split between the general branch and the hood branch in
 * proportion to their design flows and the hood damper position, so the two
 * branch flows always sum to the measured total (no double counting).
 */
export function solveFlows(speedRatio: number, levDamper: number, res: SystemResistanceInput, cfg: SimConfig): FlowSolution {
  const s = clamp(speedRatio, 0, 1);
  const d = clamp(levDamper, 0, 1);
  const r = relativeSystemResistance(res);
  const p0 = cfg.fanShutoffPa;
  const pd = cfg.fanDesignPa;
  const q = s * Math.sqrt(p0 / (p0 - pd + pd * r));
  const qTotal = q * cfg.fanRatedFlowM3h;
  const design = designAirflows(cfg);
  const wG = design.general;
  const wL = design.hood * d;
  const qLev = wG + wL > 0 ? (qTotal * wL) / (wG + wL) : 0;
  const qGeneral = qTotal - qLev;
  const base = pd * q * q;
  return {
    qTotalM3h: qTotal,
    qGeneralM3h: qGeneral,
    qLevM3h: qLev,
    hoodVelocity: hoodFaceVelocity(qLev, design.hoodArea),
    dpPre: base * RESISTANCE_SHARES.prefilter * filterResistanceMultiplier(res.prefilterLoading),
    dpCarbon: base * RESISTANCE_SHARES.carbon * filterResistanceMultiplier(res.carbonLoading),
    dpHepa: base * RESISTANCE_SHARES.hepa * filterResistanceMultiplier(res.hepaLoading),
  };
}

/** Total fan flow needed so that the general branch receives `generalSetpoint` with the damper at `levDamper`. */
export function totalFlowForGeneral(generalSetpointM3h: number, levDamper: number, cfg: SimConfig): number {
  const design = designAirflows(cfg);
  if (design.general <= 0) return 0;
  return (generalSetpointM3h * (design.general + design.hood * clamp(levDamper, 0, 1))) / design.general;
}

export { DUST_SPLIT };

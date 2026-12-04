import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, validateConfig, validateParam } from '../configuration/defaults';
import { actualAch, designAirflows, hoodAirflow, hoodFaceVelocity, requiredGeneralAirflow, solveFlows } from '../engineering/airflow';
import { captureEfficiency, stepTemperature, stepWellMixed } from '../engineering/contaminant';
import { affinityPowerKw, integrateEnergyKwh, lifeCycleCost, projectAnnual, savingsPercent, simplePaybackYears } from '../engineering/energy';
import { advanceLoading, estimateLoadingFromDp, maintenanceDue, remainingHoursEstimate } from '../engineering/filtration';
import { classifyPressure, pressureInRange, roomPressureFromImbalance } from '../engineering/pressure';
import { nextNoise, nextRandom } from '../engineering/rng';
import { EngineeringInputError } from '../engineering/validation';

const cfg = DEFAULT_CONFIG;
const clean = { prefilterLoading: 0, hepaLoading: 0, carbonLoading: 0, ductObstruction: 0 };

describe('ventilation airflow', () => {
  it('100 m³ × 12 ACH produces 1,200 m³/h', () => {
    expect(requiredGeneralAirflow(100, 12)).toBe(1200);
  });

  it('rejects an invalid room volume', () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => requiredGeneralAirflow(bad, 12)).toThrow(EngineeringInputError);
      expect(() => actualAch(1200, bad)).toThrow(EngineeringInputError);
    }
    expect(validateParam('roomVolumeM3', 0)).not.toBeNull();
    expect(validateParam('roomVolumeM3', Number.NaN)).not.toBeNull();
    expect(validateConfig({ ...cfg, roomVolumeM3: -1 }).length).toBeGreaterThan(0);
  });

  it('zero airflow gives zero actual ACH for a valid volume', () => {
    expect(actualAch(0, 100)).toBe(0);
  });

  it('actual ACH inverts the airflow relationship', () => {
    expect(actualAch(1200, 100)).toBe(12);
  });

  it('hood airflow = velocity × area × 3600 and inverts cleanly', () => {
    const q = hoodAirflow(2.0, 0.8 * 0.15);
    expect(q).toBeCloseTo(864, 6);
    expect(hoodFaceVelocity(q, 0.8 * 0.15)).toBeCloseTo(2.0, 9);
    expect(() => hoodAirflow(2, 0)).toThrow(EngineeringInputError);
  });

  it('general and hood flows always sum to total (no double counting)', () => {
    for (const speed of [0, 0.2, 0.5, 0.74, 1]) {
      for (const damper of [0, 0.3, 1]) {
        const f = solveFlows(speed, damper, clean, cfg);
        expect(f.qGeneralM3h + f.qLevM3h).toBeCloseTo(f.qTotalM3h, 9);
        expect(f.qGeneralM3h).toBeGreaterThanOrEqual(0);
        expect(f.qLevM3h).toBeGreaterThanOrEqual(0);
      }
    }
    expect(solveFlows(0.7, 0, clean, cfg).qLevM3h).toBe(0);
  });

  it('clean system at 100 % speed delivers rated flow; design duty gives both targets', () => {
    expect(solveFlows(1, 1, clean, cfg).qTotalM3h).toBeCloseTo(cfg.fanRatedFlowM3h, 6);
    const design = designAirflows(cfg);
    const f = solveFlows(design.combined / cfg.fanRatedFlowM3h, 1, clean, cfg);
    expect(f.qGeneralM3h).toBeCloseTo(1200, 6);
    expect(f.hoodVelocity).toBeCloseTo(2.0, 6);
  });

  it('loaded filters and obstruction reduce flow at the same speed', () => {
    const base = solveFlows(0.8, 1, clean, cfg).qTotalM3h;
    expect(solveFlows(0.8, 1, { ...clean, prefilterLoading: 0.9, hepaLoading: 0.9 }, cfg).qTotalM3h).toBeLessThan(base);
    expect(solveFlows(0.8, 1, { ...clean, ductObstruction: 0.5 }, cfg).qTotalM3h).toBeLessThan(base);
  });
});

describe('room pressure', () => {
  it('both −12 Pa and −5 Pa satisfy the stated range', () => {
    expect(pressureInRange(-12, -12, -5)).toBe(true);
    expect(pressureInRange(-5, -12, -5)).toBe(true);
    expect(classifyPressure(-12, -12, -5)).toBe('normal');
    expect(classifyPressure(-5, -12, -5)).toBe('normal');
    expect(classifyPressure(-8.5, -12, -5)).toBe('normal');
  });

  it('pressure outside the range gets the appropriate modeled status', () => {
    expect(classifyPressure(-4.9, -12, -5)).toBe('warning');
    expect(classifyPressure(-12.1, -12, -5)).toBe('warning');
    expect(classifyPressure(0, -12, -5)).toBe('critical');
    expect(classifyPressure(3, -12, -5)).toBe('critical');
    expect(classifyPressure(-40, -12, -5)).toBe('critical');
    expect(classifyPressure(null, -12, -5)).toBe('unverified');
    expect(classifyPressure(Number.NaN, -12, -5)).toBe('unverified');
  });

  it('depends on the supply/exhaust balance, not on fan speed alone', () => {
    const balanced = roomPressureFromImbalance(2000, 2000, cfg.leakCoeff, cfg.leakExp);
    const negative = roomPressureFromImbalance(2000, 1800, cfg.leakCoeff, cfg.leakExp);
    const sameOffsetLowerFlow = roomPressureFromImbalance(800, 600, cfg.leakCoeff, cfg.leakExp);
    const positive = roomPressureFromImbalance(1800, 2000, cfg.leakCoeff, cfg.leakExp);
    expect(balanced).toBe(0);
    expect(negative).toBeLessThan(0);
    expect(sameOffsetLowerFlow).toBeCloseTo(negative, 9);
    expect(positive).toBeCloseTo(-negative, 9);
    expect(pressureInRange(negative, cfg.pressureMinPa, cfg.pressureMaxPa)).toBe(true);
  });
});

describe('filtration', () => {
  it('85 % loading triggers the maintenance notification, 84.9 % does not', () => {
    expect(maintenanceDue(0.85, 85)).toBe(true);
    expect(maintenanceDue(0.9, 85)).toBe(true);
    expect(maintenanceDue(0.849, 85)).toBe(false);
  });

  it('loading stays within 0..1', () => {
    expect(advanceLoading(0.99, 1e9, 2000)).toBe(1);
    expect(advanceLoading(0, 0, 2000)).toBe(0);
    expect(() => advanceLoading(0.5, -1, 2000)).toThrow(EngineeringInputError);
  });

  it('loading estimated from ΔP matches the true loading; undetermined at very low flow', () => {
    for (const loading of [0, 0.3, 0.85, 1]) {
      const f = solveFlows(0.7, 1, { ...clean, prefilterLoading: loading }, cfg);
      expect(estimateLoadingFromDp(f.dpPre, f.qTotalM3h, 'prefilter', cfg)).toBeCloseTo(loading, 6);
    }
    expect(estimateLoadingFromDp(5, 50, 'prefilter', cfg)).toBeNull();
  });

  it('remaining-life estimate is null without a loading rate', () => {
    expect(remainingHoursEstimate(0.5, 0, 85)).toBeNull();
    expect(remainingHoursEstimate(0.5, 0.07, 85)).toBeCloseTo(5, 9);
    expect(remainingHoursEstimate(0.9, 0.07, 85)).toBe(0);
  });
});

describe('contaminant and thermal models', () => {
  it('approaches the analytic steady state S/Q', () => {
    let c = 0;
    for (let i = 0; i < 20000; i += 1) c = stepWellMixed(c, 1800, 2000, 0, 100, 0.5 / 3600);
    expect(c).toBeCloseTo(0.9, 3);
  });

  it('never goes negative and survives bad input', () => {
    expect(stepWellMixed(-5, 0, 1000, 0, 100, 1)).toBeGreaterThanOrEqual(0);
    expect(stepWellMixed(Number.NaN, 100, 1000, 0, 100, 0.001)).toBeGreaterThanOrEqual(0);
    expect(stepWellMixed(5, 0, 0, 0, 100, 1)).toBe(5);
    expect(stepWellMixed(10, 0, 1e9, 0, 100, 10)).toBeGreaterThanOrEqual(0);
  });

  it('capture efficiency is bounded and zero without hood flow', () => {
    expect(captureEfficiency(0, 2, 0.95)).toBe(0);
    expect(captureEfficiency(2, 2, 0.95)).toBeCloseTo(0.95, 9);
    expect(captureEfficiency(9, 2, 0.95)).toBeCloseTo(0.95, 9);
    expect(captureEfficiency(1, 2, 0.95)).toBeLessThan(0.95);
  });

  it('room with no heat load settles between supply and ambient temperature', () => {
    let t = 30;
    for (let i = 0; i < 40000; i += 1) t = stepTemperature(t, 0, 1200, 22, 24, 0.05, 100, 5, 0.5 / 3600);
    expect(t).toBeGreaterThan(22);
    expect(t).toBeLessThan(24);
  });
});

describe('energy and economics', () => {
  it('a known constant load integrates to the correct energy', () => {
    const twoHoursAtHalfSecond = new Array<number>(14400).fill(1.5);
    expect(integrateEnergyKwh(twoHoursAtHalfSecond, 0.5 / 3600)).toBeCloseTo(3.0, 9);
  });

  it('affinity law is cubic and bounded', () => {
    expect(affinityPowerKw(2.2, 1)).toBeCloseTo(2.2, 12);
    expect(affinityPowerKw(2.2, 0.5)).toBeCloseTo(0.275, 12);
    expect(affinityPowerKw(2.2, 0)).toBe(0);
    expect(affinityPowerKw(2.2, 1.7)).toBeCloseTo(2.2, 12);
    expect(affinityPowerKw(2.2, Number.NaN)).toBe(0);
  });

  it('zero baseline energy does not divide by zero', () => {
    expect(savingsPercent(0, 0)).toBeNull();
    expect(savingsPercent(0, 5)).toBeNull();
    expect(savingsPercent(10, 6)).toBeCloseTo(40, 12);
    expect(savingsPercent(10, 12)).toBeCloseTo(-20, 12);
  });

  it('no positive payback is reported without a positive saving', () => {
    expect(simplePaybackYears(1500, 0)).toBeNull();
    expect(simplePaybackYears(1500, -200)).toBeNull();
    expect(simplePaybackYears(1500, 500)).toBeCloseTo(3, 12);
    expect(simplePaybackYears(0, 500)).toBe(0);
  });

  it('annual projection scales simulated energy and hides CO₂ without a factor', () => {
    expect(projectAnnual(1, 0.5, 0, 8760, 0.12, 0)).toBeNull();
    const p = projectAnnual(2, 1, 1, 8760, 0.1, 0);
    expect(p?.savedKwh).toBeCloseTo(8760, 6);
    expect(p?.savedCost).toBeCloseTo(876, 6);
    expect(p?.savedCo2Kg).toBeNull();
    expect(projectAnnual(2, 1, 1, 8760, 0.1, 0.5)?.savedCo2Kg).toBeCloseTo(4380, 6);
  });

  it('life-cycle cost adds capital and recurring costs', () => {
    expect(lifeCycleCost(4000, 900, 400, 10)).toBe(17000);
  });
});

describe('seeded random generator', () => {
  it('is reproducible and in range', () => {
    const a = nextRandom(42);
    const b = nextRandom(42);
    expect(a).toEqual(b);
    let seed = 7;
    for (let i = 0; i < 1000; i += 1) {
      const r = nextRandom(seed);
      expect(r.value).toBeGreaterThanOrEqual(0);
      expect(r.value).toBeLessThan(1);
      seed = r.seed;
      const n = nextNoise(seed);
      expect(Math.abs(n.value)).toBeLessThanOrEqual(3);
    }
  });
});

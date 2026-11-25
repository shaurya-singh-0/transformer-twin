import { describe, expect, it } from 'vitest';
import { buildAssetConfig, withBlankParam, createDemoAssetConfig } from '../config';
import { demoDynamicsParams } from '../testing';
import { resolveLoadingLimits } from './limits';
import {
  hotSpotC,
  hotSpotGradientUltimateK,
  steadyState,
  steadyThermalState,
  stepThermal,
  topOilResidualC,
  topOilRiseUltimateK,
  type ThermalState,
} from './model';

const p = demoDynamicsParams().thermal;

describe('steady state (spec 2.4, 9.2)', () => {
  it('K = 1 at 20 C ambient gives a 98.1 C hot-spot, the design point', () => {
    const s = steadyState(p, { loadK: 1, ambientC: 20 });
    expect(s.topOilC).toBeCloseTo(70.5, 9); // 20 + 50.5
    expect(s.hotSpotC).toBeCloseTo(98.1, 9); // 20 + 50.5 + 1.2 * 23
  });

  it('K = 1.2 at 30 C ambient gives about 62.5 K top-oil rise and a 127.5 C hot-spot', () => {
    expect(topOilRiseUltimateK(p, 1.2)).toBeCloseTo(62.5, 1);
    const s = steadyState(p, { loadK: 1.2, ambientC: 30 });
    expect(s.hotSpotC).toBeCloseTo(127.5, 1);
  });

  it('K = 0 leaves only the no-load top-oil rise and no winding gradient', () => {
    expect(hotSpotGradientUltimateK(p, 0)).toBe(0);
    const noLoadRise = topOilRiseUltimateK(p, 0);
    expect(noLoadRise).toBeCloseTo(50.5 * (1 / (1 + 160 / 70)) ** 0.8, 9);
    expect(steadyState(p, { loadK: 0, ambientC: 20 }).hotSpotC).toBeCloseTo(20 + noLoadRise, 9);
  });

  it('adds the ambient surcharge', () => {
    const indoor = { ...p, ambientSurchargeK: 10 };
    const a = steadyState(p, { loadK: 1, ambientC: 20 });
    const b = steadyState(indoor, { loadK: 1, ambientC: 20 });
    expect(b.hotSpotC - a.hotSpotC).toBeCloseTo(10, 9);
  });

  it('rejects invalid inputs', () => {
    expect(() => steadyState(p, { loadK: -0.1, ambientC: 20 })).toThrow(RangeError);
    expect(() => steadyState(p, { loadK: Number.NaN, ambientC: 20 })).toThrow(RangeError);
    expect(() => steadyState(p, { loadK: 1, ambientC: Number.POSITIVE_INFINITY })).toThrow(
      RangeError,
    );
  });
});

describe('dynamics (spec 2.1)', () => {
  const input = { loadK: 1, ambientC: 20 };

  it('starts at steady state for the initial load and stays there (spec 2.5)', () => {
    const s0 = steadyThermalState(p, input);
    expect(hotSpotC(s0)).toBeCloseTo(98.1, 9);
    const s1 = stepThermal(p, s0, input, 5);
    expect(s1.topOilC).toBeCloseTo(s0.topOilC, 9);
    expect(hotSpotC(s1)).toBeCloseTo(hotSpotC(s0), 9);
  });

  it('rises monotonically toward steady state and converges', () => {
    const target = steadyState(p, { loadK: 1.2, ambientC: 30 });
    let s: ThermalState = steadyThermalState(p, { loadK: 0.5, ambientC: 30 });
    let previous = hotSpotC(s);
    for (let i = 0; i < 2000; i += 1) {
      s = stepThermal(p, s, { loadK: 1.2, ambientC: 30 }, 5);
      // 1e-9 of slack: at the plateau the value can move by floating-point noise (about 1e-14).
      expect(hotSpotC(s)).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = hotSpotC(s);
    }
    expect(s.topOilC).toBeCloseTo(target.topOilC, 6);
    expect(hotSpotC(s)).toBeCloseTo(target.hotSpotC, 6);
  });

  it('cools toward a lower steady state when load falls', () => {
    let s = steadyThermalState(p, { loadK: 1.2, ambientC: 30 });
    const start = hotSpotC(s);
    s = stepThermal(p, s, { loadK: 0.4, ambientC: 30 }, 30);
    expect(hotSpotC(s)).toBeLessThan(start);
  });

  it('is exact for any step size: one 15-minute step equals fifteen 1-minute steps', () => {
    const start = steadyThermalState(p, { loadK: 0.4, ambientC: 15 });
    const hot = { loadK: 1.3, ambientC: 15 };
    const one = stepThermal(p, start, hot, 15);
    let many = start;
    for (let i = 0; i < 15; i += 1) many = stepThermal(p, many, hot, 1);
    expect(many.topOilC).toBeCloseTo(one.topOilC, 9);
    expect(many.dthetaH1K).toBeCloseTo(one.dthetaH1K, 9);
    expect(many.dthetaH2K).toBeCloseTo(one.dthetaH2K, 9);
  });

  it('hot-spot is top-oil plus dtheta_h1 minus dtheta_h2', () => {
    expect(hotSpotC({ topOilC: 70, dthetaH1K: 40, dthetaH2K: 16 })).toBe(94);
  });

  it('keeps state JSON-safe', () => {
    const s = stepThermal(p, steadyThermalState(p, input), { loadK: 1.1, ambientC: 22 }, 5);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  it('rejects a zero, negative or non-finite step', () => {
    const s = steadyThermalState(p, input);
    for (const dt of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => stepThermal(p, s, input, dt)).toThrow(RangeError);
    }
  });
});

describe('why the exact form (spec 2.2)', () => {
  // Explicit Euler for comparison. Reference is the exact form over the full golden profile.
  const golden = { ...p, ambientSurchargeK: 10 };
  const load = (i: number) => (500 + 500 * Math.sin((i * 900 * 2 * Math.PI) / 43200)) / 1600;

  function maxEulerError(eulerStepsPerInterval: number): number {
    let exact: ThermalState = { topOilC: 30, dthetaH1K: 0, dthetaH2K: 0 };
    let euler = { ...exact };
    let worst = 0;
    for (let i = 1; i < 288; i += 1) {
      const K = load(i);
      exact = stepThermal(golden, exact, { loadK: K, ambientC: 20 }, 15);
      const dt = 15 / eulerStepsPerInterval;
      for (let j = 0; j < eulerStepsPerInterval; j += 1) {
        const gradient = hotSpotGradientUltimateK(golden, K);
        euler = {
          topOilC:
            euler.topOilC +
            (dt / (golden.k11 * golden.tauOMin)) *
              (20 + golden.ambientSurchargeK + topOilRiseUltimateK(golden, K) - euler.topOilC),
          dthetaH1K:
            euler.dthetaH1K +
            (dt / (golden.k22 * golden.tauWMin)) * (golden.k21 * gradient - euler.dthetaH1K),
          dthetaH2K:
            euler.dthetaH2K +
            ((golden.k22 * dt) / golden.tauOMin) * ((golden.k21 - 1) * gradient - euler.dthetaH2K),
        };
      }
      worst = Math.max(worst, Math.abs(hotSpotC(euler) - hotSpotC(exact)));
    }
    return worst;
  }

  it('reproduces the spec 2.2 error figures: about 6.2 K at 15 min and 0.21 K at 1 min', () => {
    // Spec figures are against the published output; we measure against the exact form,
    // which matches the published output to three decimals (spec 9.1).
    expect(maxEulerError(1)).toBeGreaterThan(6.0);
    expect(maxEulerError(1)).toBeLessThan(6.4);
    expect(maxEulerError(15)).toBeGreaterThan(0.19);
    expect(maxEulerError(15)).toBeLessThan(0.23);
  });
});

describe('top-oil residual', () => {
  it('is measured minus modelled, and null on dropout (never zero)', () => {
    expect(topOilResidualC(72.5, 70)).toBeCloseTo(2.5, 12);
    expect(topOilResidualC(65, 70)).toBeCloseTo(-5, 12);
    expect(topOilResidualC(null, 70)).toBeNull();
  });
});

describe('loading limits (spec 2.6)', () => {
  it('returns the four regimes, with the TUP continuous hot-spot limit of 110 C', () => {
    const r = resolveLoadingLimits(createDemoAssetConfig());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toEqual({
      continuous: { topOilRiseK: 60, hotSpotC: 110 },
      normalCyclic: { topOilC: 105, hotSpotC: 120, loadPct: 150 },
      longTermEmergency: { topOilC: 115, hotSpotC: 140, loadPct: 150 },
      shortTermEmergency: { topOilC: 115, hotSpotC: 160, loadPct: 180 },
    });
  });

  it('uses 98 C for normal paper', () => {
    const r = resolveLoadingLimits(buildAssetConfig({ paperType: 'NORMAL' }));
    expect(r.ok && r.value.continuous.hotSpotC).toBe(98);
  });

  it('reports a blank limit instead of guessing it', () => {
    const cfg = withBlankParam(createDemoAssetConfig(), 'limits.normalCyclic.hotSpotC', 'blank');
    expect(resolveLoadingLimits(cfg)).toEqual({
      ok: false,
      missing: ['limits.normalCyclic.hotSpotC'],
      flags: ['limits.normalCyclic.hotSpotC.unavailable'],
    });
  });
});

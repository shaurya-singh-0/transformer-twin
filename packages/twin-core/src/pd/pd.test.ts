import { ValidationError } from '@twin/shared';
import { describe, expect, it } from 'vitest';
import { buildAssetConfig, ours, withBlankParam, withParam } from '../config';
import { createPdState, requirePdParams, resolvePdParams, stepPd } from './index';

describe('pd/params', () => {
  it('preserves site-specific PD limits as null (unavailable) per spec 5.2', () => {
    const params = requirePdParams(buildAssetConfig());
    expect(params.siteCeilingPc).toBeNull();
    expect(params.siteBaselineMultiplier).toBeNull();
    expect(params.baselineWindowSamples).toBe(12);
  });

  it('allows site-specific limits when explicitly provided and rejects invalid values', () => {
    const cfg = withParam(buildAssetConfig(), 'pd.siteCeilingPc', ours(250, 'site limit', 'pC'));
    expect(requirePdParams(cfg).siteCeilingPc).toBe(250);

    const badCeiling = withParam(buildAssetConfig(), 'pd.siteCeilingPc', ours(-1, 'bad'));
    expect(() => resolvePdParams(badCeiling)).toThrow(ValidationError);

    const badWindow = withParam(buildAssetConfig(), 'pd.trendMinSamples', ours(50, 'bad'));
    expect(() => resolvePdParams(badWindow)).toThrow(ValidationError);

    const badAlpha = withParam(buildAssetConfig(), 'pd.baselineEwmaAlpha', ours(1.5, 'bad'));
    expect(() => resolvePdParams(badAlpha)).toThrow(ValidationError);

    const blank = withBlankParam(buildAssetConfig(), 'pd.baselineWindowSamples', 'blank');
    expect(resolvePdParams(blank).ok).toBe(false);
  });
});

describe('pd/model', () => {
  const params = requirePdParams(buildAssetConfig());

  it('tracks baseline over quiet samples, freezes on bursts, and computes activity slope', () => {
    let state = createPdState();
    for (let i = 0; i < 6; i += 1) {
      const res = stepPd(params, state, { qPc: 40, rateHz: 10 }, 5);
      state = res.state;
      expect(res.pd).toEqual({ qPc: 40, baselineRatio: 1 });
      expect(res.flags).toEqual([]);
      if (i < 5) {
        expect(res.diagnostics.activitySlopePerHour).toBeNull();
      } else {
        expect(res.diagnostics.activitySlopePerHour).toBeCloseTo(0, 6);
      }
    }

    // Burst: 400 pC is 10x baseline (freezeRatio = 2.0) -> baseline stays at 40 pC.
    const burst1 = stepPd(params, state, { qPc: 400, rateHz: 200 }, 5);
    expect(burst1.pd.baselineRatio).toBeCloseTo(10, 6);
    expect(burst1.diagnostics.baselineQPc).toBeCloseTo(40, 6);
    expect(burst1.diagnostics.sustainedElevatedCount).toBe(1);
    expect(burst1.diagnostics.activitySlopePerHour!).toBeGreaterThan(0);

    const burst2 = stepPd(params, burst1.state, { qPc: 480, rateHz: 240 }, 5);
    expect(burst2.diagnostics.sustainedElevatedCount).toBe(2);
    expect(burst2.diagnostics.baselineQPc).toBeCloseTo(40, 6);
  });

  it('uses slow EWMA after the initial baseline window fills', () => {
    let state = createPdState();
    for (let i = 0; i < params.baselineWindowSamples; i += 1) {
      state = stepPd(params, state, { qPc: 40 }, 5).state;
    }
    const next = stepPd(params, state, { qPc: 50 }, 5);
    expect(next.diagnostics.baselineQPc).toBeCloseTo(40 * 0.95 + 50 * 0.05, 6);
    expect(next.pd.baselineRatio).toBeCloseTo(50 / (40 * 0.95 + 50 * 0.05), 6);
  });

  it('flags missing PD samples without corrupting baseline', () => {
    const s1 = stepPd(params, createPdState(), { qPc: 35, rateHz: 8 }, 5);
    const missing = stepPd(params, s1.state, null, 5);
    expect(missing.pd).toEqual({ qPc: null, baselineRatio: null });
    expect(missing.flags).toEqual(['pd.sample.missing']);
    expect(missing.diagnostics.baselineQPc).toBe(35);
  });

  it('handles zero baseline cleanly and validates inputs', () => {
    let state = createPdState();
    for (let i = 0; i < params.baselineWindowSamples; i += 1) {
      const z0 = stepPd(params, state, { qPc: 0 }, 5);
      state = z0.state;
      expect(z0.pd).toEqual({ qPc: 0, baselineRatio: 1 });
    }
    const z1 = stepPd(params, state, { qPc: 25 }, 5);
    expect(z1.pd).toEqual({ qPc: 25, baselineRatio: null });
    expect(z1.flags).toContain('pd.baseline.zero');

    expect(() => stepPd(params, createPdState(), { qPc: -1 }, 5)).toThrow(ValidationError);
    expect(() => stepPd(params, createPdState(), { qPc: 10, rateHz: -5 }, 5)).toThrow(
      ValidationError,
    );
    expect(() => stepPd(params, createPdState(), { qPc: 10 }, 0)).toThrow(RangeError);
  });
});

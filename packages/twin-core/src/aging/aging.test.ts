import { ValidationError } from '@twin/shared';
import { describe, expect, it } from 'vitest';
import {
  buildAssetConfig,
  createDemoAssetConfig,
  verified,
  withBlankParam,
  withParam,
} from '../config';
import {
  agingFactor,
  agingFactorNormal,
  agingFactorTup,
  createAgingState,
  equivalentAgingFactor,
  lolPct,
  rulHours,
  stepAging,
} from './model';
import { type AgingParams, resolveAgingParams } from './params';

function paramsFor(options = {}): AgingParams {
  const r = resolveAgingParams(buildAssetConfig(options));
  if (!r.ok) throw new Error(`unexpected blanks: ${r.missing.join(', ')}`);
  return r.value;
}

const tup = paramsFor({ paperType: 'TUP' });
const normal = paramsFor({ paperType: 'NORMAL' });

describe('aging factor, TUP (spec 3.2, 3.4)', () => {
  it('is 1 at the 110 C reference, using 273 and 383 together', () => {
    expect(agingFactorTup(110, tup)).toBeCloseTo(1, 12);
  });

  it('matches the hand-computed values in spec 3.4', () => {
    expect(agingFactorTup(98.1, tup)).toBeCloseTo(0.285, 3);
    expect(agingFactorTup(127.5, tup)).toBeCloseTo(5.54, 2);
  });

  it('increases with temperature', () => {
    expect(agingFactorTup(120, tup)).toBeGreaterThan(agingFactorTup(110, tup));
    expect(agingFactorTup(80, tup)).toBeLessThan(agingFactorTup(110, tup));
  });

  it('is not 1 at 110 C if 383 is mixed with a 273.15 offset (why the pair is guarded)', () => {
    // Spec 3.2 quotes 1.016 for this mix; the computed value is 1.0154, which agrees to 2 decimals.
    const mixed = { ...tup, tupOffsetK: 273.15 };
    expect(agingFactorTup(110, mixed)).toBeCloseTo(1.016, 2);
    expect(agingFactorTup(110, mixed)).not.toBeCloseTo(1, 2);
  });

  it('rejects a temperature at or below absolute zero for the offset', () => {
    expect(() => agingFactorTup(-273, tup)).toThrow(RangeError);
  });
});

describe('aging factor, NORMAL paper (spec 3.2, 9.2)', () => {
  it('is 1 at the 98 C reference', () => {
    expect(agingFactorNormal(98, normal)).toBe(1);
  });

  it('gives 1.259921 at 100 C, which is 2^(2/6)', () => {
    expect(agingFactorNormal(100, normal)).toBeCloseTo(1.259921, 6);
  });

  it('doubles for every 6 K', () => {
    expect(agingFactorNormal(104, normal)).toBeCloseTo(2, 12);
    expect(agingFactorNormal(92, normal)).toBeCloseTo(0.5, 12);
  });
});

describe('paper type selects the formula (spec 3.1)', () => {
  it('uses the TUP formula for TUP and the normal formula for NORMAL', () => {
    expect(agingFactor('TUP', 110, tup)).toBeCloseTo(1, 12);
    expect(agingFactor('NORMAL', 98, normal)).toBe(1);
    // At 110 C the two formulas disagree, so the flag matters.
    expect(agingFactor('NORMAL', 110, normal)).toBeCloseTo(4, 12);
  });

  it('rejects a non-finite hot-spot', () => {
    expect(() => agingFactor('TUP', Number.NaN, tup)).toThrow(RangeError);
  });
});

describe('accumulation (spec 3.3)', () => {
  it('starts with all life remaining', () => {
    const s = createAgingState(tup);
    expect(lolPct(s, tup)).toBe(0);
    expect(rulHours(s, tup)).toBe(180000);
    expect(equivalentAgingFactor(s)).toBeNull();
  });

  it('F_AA = 1 for 180,000 h consumes all of L_normal: 100% lost, 0 h left', () => {
    let s = createAgingState(tup);
    s = stepAging(s, 1, 180000 * 60);
    expect(lolPct(s, tup)).toBeCloseTo(100, 9);
    expect(rulHours(s, tup)).toBeCloseTo(0, 6);
    expect(equivalentAgingFactor(s)).toBe(1);
  });

  it('RUL follows RUL[n] = RUL[n-1] - F_AA * dt', () => {
    let s = createAgingState(tup);
    let rul = 180000;
    for (const faa of [0.3, 1, 5.5, 2]) {
      s = stepAging(s, faa, 30);
      rul -= faa * 0.5; // 30 minutes = 0.5 h
      expect(rulHours(s, tup)).toBeCloseTo(rul, 9);
    }
  });

  it('LOL% equals F_EQA * sum(dt) / L_normal * 100', () => {
    let s = createAgingState(tup);
    s = stepAging(s, 2, 60);
    s = stepAging(s, 4, 180); // 1 h at F=2, 3 h at F=4: F_EQA = (2 + 12) / 4 = 3.5
    expect(equivalentAgingFactor(s)).toBeCloseTo(3.5, 12);
    expect(lolPct(s, tup)).toBeCloseTo(((3.5 * 4) / 180000) * 100, 12);
  });

  it('keeps already-consumed life separate from the run average', () => {
    const aged = paramsFor();
    const p = { ...aged, initialLifeConsumedPct: 25 };
    let s = createAgingState(p);
    expect(lolPct(s, p)).toBe(25);
    expect(rulHours(s, p)).toBe(135000);
    s = stepAging(s, 1, 60);
    expect(equivalentAgingFactor(s)).toBe(1);
    expect(lolPct(s, p)).toBeCloseTo(25 + (1 / 180000) * 100, 9);
  });

  it('RUL never goes below zero while LOL% keeps counting past 100', () => {
    let s = createAgingState(tup);
    s = stepAging(s, 10, 180000 * 60);
    expect(rulHours(s, tup)).toBe(0);
    expect(lolPct(s, tup)).toBeGreaterThan(100);
  });

  it('rejects an invalid step or factor', () => {
    const s = createAgingState(tup);
    expect(() => stepAging(s, 1, 0)).toThrow(RangeError);
    expect(() => stepAging(s, -1, 5)).toThrow(RangeError);
    expect(() => stepAging(s, Number.NaN, 5)).toThrow(RangeError);
  });

  it('keeps state JSON-safe', () => {
    const s = stepAging(createAgingState(tup), 1.7, 5);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe('aging parameters', () => {
  it('resolves the demo defaults without flags', () => {
    const r = resolveAgingParams(createDemoAssetConfig());
    expect(r.ok && r.flags).toEqual([]);
    expect(tup).toMatchObject({
      tupExpConstK: 15000,
      tupRefTempK: 383,
      tupOffsetK: 273,
      lNormalH: 180000,
      initialLifeConsumedPct: 0,
    });
  });

  it('flags the assumed L_normal for NORMAL paper', () => {
    const r = resolveAgingParams(buildAssetConfig({ paperType: 'NORMAL' }));
    expect(r.ok && r.flags).toEqual(['aging.lNormal.assumedForNormalPaper']);
  });

  it('refuses inconsistent 273 and 383 constants', () => {
    const cfg = withParam(
      createDemoAssetConfig(),
      'aging.tup.offsetK',
      verified(273.15, 'test: mixing offsets', 'K'),
    );
    expect(() => resolveAgingParams(cfg)).toThrow(ValidationError);
    expect(() => resolveAgingParams(cfg)).toThrow(/273 and 383/);
  });

  it('reports a blank parameter instead of guessing it', () => {
    const cfg = withBlankParam(createDemoAssetConfig(), 'aging.lNormalH', 'blank');
    expect(resolveAgingParams(cfg)).toEqual({
      ok: false,
      missing: ['aging.lNormalH'],
      flags: ['aging.lNormalH.unavailable'],
    });
  });
});

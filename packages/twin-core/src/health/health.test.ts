import { GAS_KEYS, type GasKey, type TwinOutput, ValidationError } from '@twin/shared';
import { describe, expect, it } from 'vitest';
import { buildAssetConfig, ours, withParam } from '../config';
import { resolveDgaParams } from '../dga/params';
import {
  classifyHealthBand,
  createHealthState,
  evaluateHealthCap,
  requireHealthParams,
  resolveHealthParams,
  scoreGasSub,
  scoreLifeSub,
  scorePdSub,
  scoreThermalSub,
  stepHealth,
} from './index';

function makeHealthyDga(overrides: Partial<TwinOutput['dga']> = {}): TwinOutput['dga'] {
  const perGas: TwinOutput['dga']['perGas'] = {};
  for (const gas of GAS_KEYS) {
    perGas[gas] = { ppm: 0, status: 1, ratePerYear: 0 };
  }
  return {
    overallStatus: 1,
    perGas,
    tdcg: 0,
    duval: null,
    iecCases: [],
    ...overrides,
  };
}

describe('health/params', () => {
  it('resolves demo asset health parameters and validates weights', () => {
    const params = requireHealthParams(buildAssetConfig());
    expect(params.weightGas).toBe(0.4);
    expect(params.c2h2LimitPpm).toBe(2);

    const zeroWeights = buildAssetConfig();
    for (const k of ['gas', 'thermal', 'life', 'pd']) {
      zeroWeights.params[`health.weight.${k}`] = ours(0, 'zero');
    }
    expect(() => resolveHealthParams(zeroWeights)).toThrow(ValidationError);

    const badC2h2 = withParam(buildAssetConfig(), 'dga.table2.C2H2', ours(-5, 'bad'));
    expect(() => resolveHealthParams(badC2h2)).toThrow(ValidationError);
  });

  it('handles blank Table 2 C2H2 without crashing', () => {
    const gt02 = buildAssetConfig({ o2n2Basis: 'gt_0.2' });
    const params = requireHealthParams(gt02);
    expect(params.c2h2LimitPpm).toBeNull();
  });
});

describe('health/sub-scores and bands', () => {
  const cfg = buildAssetConfig();
  const params = requireHealthParams(cfg);
  const dgaParams = resolveDgaParams(cfg);

  it('evaluates thermal sub-score across IEC 60076-7 limits', () => {
    expect(scoreThermalSub(60, params)).toBe(100);
    expect(scoreThermalSub(70, params)).toBe(100);
    expect(scoreThermalSub(110, params)).toBe(85);
    expect(scoreThermalSub(120, params)).toBe(55);
    expect(scoreThermalSub(140, params)).toBe(25);
    expect(scoreThermalSub(160, params)).toBe(0);
    expect(scoreThermalSub(180, params)).toBe(0);
    expect(scoreThermalSub(98.1, params)).toBeGreaterThan(88);
  });

  it('evaluates life sub-score across LOL% anchors', () => {
    expect(scoreLifeSub(0, params)).toBe(100);
    expect(scoreLifeSub(25, params)).toBe(85);
    expect(scoreLifeSub(50, params)).toBe(65);
    expect(scoreLifeSub(75, params)).toBe(40);
    expect(scoreLifeSub(100, params)).toBe(0);
    expect(scoreLifeSub(120, params)).toBe(0);
  });

  it('evaluates PD sub-score across baseline ratios and falls back on null', () => {
    expect(scorePdSub(1.0, null, params)).toEqual({ score: 100, usedFallback: false });
    expect(scorePdSub(2.0, null, params).score).toBe(80);
    expect(scorePdSub(5.0, null, params).score).toBe(50);
    expect(scorePdSub(10.0, null, params).score).toBe(20);
    expect(scorePdSub(25.0, null, params).score).toBe(0);
    expect(scorePdSub(null, 77, params)).toEqual({ score: 77, usedFallback: true });
    expect(scorePdSub(null, null, params)).toEqual({ score: 100, usedFallback: true });
  });

  it('evaluates gas sub-score across Status 1, 2, 3 and fallback', () => {
    expect(scoreGasSub(makeHealthyDga(), dgaParams, null, params).score).toBe(100);

    const status2 = makeHealthyDga({ overallStatus: 2 });
    status2.perGas.C2H4 = { ppm: 75, status: 2, ratePerYear: 0 };
    const s2 = scoreGasSub(status2, dgaParams, null, params).score;
    expect(s2).toBeLessThanOrEqual(65);
    expect(s2).toBeGreaterThanOrEqual(45);

    const status3 = makeHealthyDga({ overallStatus: 3 });
    status3.perGas.C2H4 = { ppm: 200, status: 3, ratePerYear: 100 };
    expect(scoreGasSub(status3, dgaParams, null, params).score).toBeCloseTo(8.75, 6);
    status3.perGas.C2H4 = { ppm: 300, status: 3, ratePerYear: 100 };
    expect(scoreGasSub(status3, dgaParams, null, params).score).toBe(0);

    const empty = makeHealthyDga({ overallStatus: null, perGas: {} });
    expect(scoreGasSub(empty, dgaParams, 88, params)).toEqual({ score: 88, usedFallback: true });
  });

  it('classifies all five health bands at spec 6.1 boundaries', () => {
    expect(classifyHealthBand(100, params)).toBe('very_good');
    expect(classifyHealthBand(85, params)).toBe('very_good');
    expect(classifyHealthBand(84.9, params)).toBe('good');
    expect(classifyHealthBand(70, params)).toBe('good');
    expect(classifyHealthBand(50, params)).toBe('fair');
    expect(classifyHealthBand(30, params)).toBe('poor');
    expect(classifyHealthBand(29.9, params)).toBe('very_poor');
  });
});

describe('health/override caps (spec 6.3 & 9.2)', () => {
  const cfg = buildAssetConfig();
  const params = requireHealthParams(cfg);
  const dgaParams = resolveDgaParams(cfg);

  it('spec 9.2: acetylene at its Table 2 limit (2 ppm) forces HI <= 25', () => {
    const dga = makeHealthyDga({ overallStatus: 2, duval: 'D1' });
    dga.perGas.C2H2 = { ppm: 2, status: 2, ratePerYear: 0 };

    const res = stepHealth(params, createHealthState(), {
      hotSpotC: 70,
      lolPct: 0,
      dga,
      dgaParams,
      c2h2DeltaPpm: 0,
      pdBaselineRatio: 1,
    });
    expect(res.rawWeightedScore).toBeGreaterThan(75);
    expect(res.health.cap?.value).toBe(25);
    expect(res.health.score).toBeLessThanOrEqual(25);
    expect(res.health.band).toBe('very_poor');
  });

  it('caps at 25 for Duval D2 with rising C2H2 or hot-spot > 140 C', () => {
    const d2 = makeHealthyDga({ overallStatus: 3, duval: 'D2' });
    d2.perGas.C2H2 = { ppm: 1.5, status: 2, ratePerYear: 10 };
    expect(evaluateHealthCap({ hotSpotC: 90, dga: d2, c2h2DeltaPpm: 0.5 }, params)?.value).toBe(25);
    expect(
      evaluateHealthCap({ hotSpotC: 141, dga: makeHealthyDga(), c2h2DeltaPpm: null }, params)
        ?.value,
    ).toBe(25);
  });

  it('caps at 45 for hot-spot > 120 C or Duval T3/D1 at Status 3', () => {
    expect(
      evaluateHealthCap({ hotSpotC: 121, dga: makeHealthyDga(), c2h2DeltaPpm: null }, params)
        ?.value,
    ).toBe(45);

    const t3Status3 = makeHealthyDga({ overallStatus: 3, duval: 'T3' });
    expect(
      evaluateHealthCap({ hotSpotC: 95, dga: t3Status3, c2h2DeltaPpm: null }, params)?.value,
    ).toBe(45);

    const t3Status2 = makeHealthyDga({ overallStatus: 2, duval: 'T3' });
    expect(
      evaluateHealthCap({ hotSpotC: 95, dga: t3Status2, c2h2DeltaPpm: null }, params),
    ).toBeNull();
  });
});

describe('ADR-8 weight sensitivity check', () => {
  it('keeps normal operation >= 85 and preserves fault caps under weight perturbations', () => {
    const baseCfg = buildAssetConfig();
    const dgaParams = resolveDgaParams(baseCfg);

    const scenarios: Array<{
      name: string;
      hotSpotC: number;
      lolPct: number;
      pdRatio: number;
      dga: TwinOutput['dga'];
      expectMin?: number;
      expectMax?: number;
    }> = [
      {
        name: 'normal',
        hotSpotC: 98.1,
        lolPct: 1,
        pdRatio: 1.1,
        dga: makeHealthyDga(),
        expectMin: 85,
      },
      {
        name: 'heatwave_125C',
        hotSpotC: 125,
        lolPct: 1,
        pdRatio: 1.1,
        dga: makeHealthyDga(),
        expectMax: 45,
      },
      {
        name: 'thermal_fault_T3_status3',
        hotSpotC: 105,
        lolPct: 5,
        pdRatio: 1.2,
        dga: (() => {
          const d = makeHealthyDga({ overallStatus: 3, duval: 'T3' });
          d.perGas.C2H4 = { ppm: 140, status: 3, ratePerYear: 500 };
          return d;
        })(),
        expectMax: 45,
      },
      {
        name: 'arcing_D2',
        hotSpotC: 100,
        lolPct: 5,
        pdRatio: 15,
        dga: (() => {
          const d = makeHealthyDga({ overallStatus: 3, duval: 'D2' });
          d.perGas.C2H2 = { ppm: 25, status: 3, ratePerYear: 1000 };
          return d;
        })(),
        expectMax: 25,
      },
    ];

    for (const gasW of [0.3, 0.4, 0.5] as const) {
      const rest = (1 - gasW) / 3;
      let cfg = withParam(baseCfg, 'health.weight.gas', ours(gasW, 'sensitivity'));
      for (const k of ['thermal', 'life', 'pd'] as const) {
        cfg = withParam(cfg, `health.weight.${k}`, ours(rest, 'sensitivity'));
      }
      const p = requireHealthParams(cfg);
      for (const s of scenarios) {
        const out = stepHealth(p, createHealthState(), {
          hotSpotC: s.hotSpotC,
          lolPct: s.lolPct,
          dga: s.dga,
          dgaParams,
          c2h2DeltaPpm: (s.dga.perGas['C2H2' as GasKey]?.ppm ?? 0) > 0 ? 5 : 0,
          pdBaselineRatio: s.pdRatio,
        });
        if (s.expectMin !== undefined) expect(out.health.score).toBeGreaterThanOrEqual(s.expectMin);
        if (s.expectMax !== undefined) expect(out.health.score).toBeLessThanOrEqual(s.expectMax);
      }
    }
  });
});

import {
  AssetConfigSchema,
  GAS_KEYS,
  isUnavailable,
  UnavailableParameterError,
  ValidationError,
} from '@twin/shared';
import { describe, expect, it } from 'vitest';
import { resolveDgaParams } from '../dga/params';
import { resolveThermalParams } from '../thermal/params';
import {
  AGE_CLASSES,
  buildAssetConfig,
  COOLING_MODES,
  createDemoAssetConfig,
  DGA_ANY_INCREASE,
  DGA_ANY_INCREASING_RATE,
  DGA_RATE_PERIODS,
  dgaTableKey,
  dgaTableParams,
  isAgeClass,
  isCoolingMode,
  isDgaRatePeriod,
  isO2N2Basis,
  O2N2_BASES,
  ours,
  requireResolved,
  resolveNumbers,
  thermalTableParams,
  unavailable,
  verified,
  withBlankParam,
  withParam,
} from './index';

describe('parameter helpers', () => {
  it('tags values as verified or ours and keeps units optional', () => {
    expect(verified(1, 'src', 'K')).toEqual({
      value: 1,
      unit: 'K',
      source: 'src',
      tag: 'verified',
    });
    expect(verified(1, 'src')).toEqual({ value: 1, source: 'src', tag: 'verified' });
    expect(ours(2, 'src', 'min')).toEqual({ value: 2, unit: 'min', source: 'src', tag: 'ours' });
    expect(ours('x', 'src')).toEqual({ value: 'x', source: 'src', tag: 'ours' });
  });

  it('represents a blank as a null value', () => {
    expect(isUnavailable(unavailable('blank in spec'))).toBe(true);
    expect(isUnavailable(verified(0, 'zero is a value, not a blank'))).toBe(false);
  });

  it('does not change the input config when overriding', () => {
    const cfg = createDemoAssetConfig();
    const before = JSON.stringify(cfg);
    const changed = withParam(cfg, 'thermal.x', verified(0.9, 'test'));
    expect(JSON.stringify(cfg)).toBe(before);
    expect(changed.params['thermal.x']?.value).toBe(0.9);
    expect(withBlankParam(cfg, 'thermal.x', 'test').params['thermal.x']?.value).toBeNull();
  });
});

describe('thermal table (spec 2.3)', () => {
  it('has the eight cooling columns', () => {
    expect(COOLING_MODES).toHaveLength(8);
    expect(isCoolingMode('ONAF')).toBe(true);
    expect(isCoolingMode('FANS')).toBe(false);
  });

  it('gives the ONAF column the confirmed demo values', () => {
    const t = thermalTableParams('ONAF');
    const values = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.value]));
    expect(values).toEqual({
      'thermal.x': 0.8,
      'thermal.y': 1.3,
      'thermal.k11': 0.5,
      'thermal.k21': 2.0,
      'thermal.k22': 2.0,
      'thermal.tauOMin': 150,
      'thermal.tauWMin': 7,
    });
  });

  it('keeps k21 blank for every cooling mode except ONAF', () => {
    for (const mode of COOLING_MODES) {
      const k21 = thermalTableParams(mode)['thermal.k21'];
      expect(isUnavailable(k21!), mode).toBe(mode !== 'ONAF');
    }
  });

  it('never fills a blank: every other cell has a value for every mode', () => {
    for (const mode of COOLING_MODES) {
      for (const [key, param] of Object.entries(thermalTableParams(mode))) {
        if (key !== 'thermal.k21') expect(isUnavailable(param), `${mode} ${key}`).toBe(false);
      }
    }
  });

  it('rejects an unknown cooling mode', () => {
    expect(() => thermalTableParams('FANS')).toThrow(ValidationError);
  });
});

describe('demo asset (spec 2.4 and 10)', () => {
  const cfg = createDemoAssetConfig();

  it('is a valid AssetConfig with the spec section 10 defaults', () => {
    expect(AssetConfigSchema.safeParse(cfg).success).toBe(true);
    expect(cfg).toMatchObject({
      assetId: 'TR-01',
      paperType: 'TUP',
      cooling: 'ONAF',
      installation: 'outdoor',
      o2n2Basis: 'le_0.2',
      ageClass: 'unknown',
    });
  });

  it('gives every parameter a source and a tag, with no blanks in the default asset', () => {
    for (const [key, param] of Object.entries(cfg.params)) {
      expect(param.source.length, key).toBeGreaterThan(0);
      expect(['verified', 'ours'], key).toContain(param.tag);
      expect(isUnavailable(param), key).toBe(false);
    }
  });

  it('labels our own choices as ours', () => {
    const oursKeys = Object.entries(cfg.params)
      .filter(([, p]) => p.tag === 'ours')
      .map(([k]) => k)
      .sort();
    expect(oursKeys).toEqual([
      'aging.initialLifeConsumedPct',
      'alerts.c2h2.minPpm',
      'alerts.c2h2.minRatePerYear',
      'alerts.ewma.windowN',
      'alerts.health.criticalBelow',
      'alerts.health.warningBelow',
      'alerts.hysteresis.delta',
      'alerts.kpi.chatterMinRepeats',
      'alerts.kpi.chatterWindowMin',
      'alerts.offDelay.ticks',
      'alerts.onDelay.criticalTicks',
      'alerts.onDelay.warningTicks',
      'alerts.pd.baselineRatioThreshold',
      'alerts.residual.topOilWarningK',
      'dga.ratePeriod',
      'dga.rateWindowSamples',
      'dga.rateZScore',
      'forecast.gasBandSigma',
      'forecast.headroomIterations',
      'forecast.headroomMaxLoadK',
      'forecast.healthTrendMinSamples',
      'forecast.healthTrendWindowSamples',
      'forecast.whatIfStepMin',
      'health.cap.moderateValue',
      'health.cap.severeValue',
      'health.sub.gas.status1Floor',
      'health.sub.gas.status2Ceiling',
      'health.sub.gas.status2Floor',
      'health.sub.gas.status3Ceiling',
      'health.sub.life.at25Pct',
      'health.sub.life.at50Pct',
      'health.sub.life.at75Pct',
      'health.sub.pd.normalRatio',
      'health.sub.pd.ratio10Score',
      'health.sub.pd.ratio2Score',
      'health.sub.pd.ratio5Score',
      'health.sub.pd.zeroRatio',
      'health.sub.thermal.contScore',
      'health.sub.thermal.coolOffsetK',
      'health.sub.thermal.emergencyScore',
      'health.sub.thermal.normalCyclicScore',
      'health.weight.gas',
      'health.weight.life',
      'health.weight.pd',
      'health.weight.thermal',
      'pd.baselineEwmaAlpha',
      'pd.baselineFreezeRatio',
      'pd.baselineWindowSamples',
      'pd.trendMinSamples',
      'pd.trendWindowSamples',
      'thermal.maxSubstepMin',
    ]);
  });

  it('derives R and the hot-spot gradient from the spec 2.4 inputs', () => {
    const p = requireResolved(resolveThermalParams(cfg), 'thermal');
    expect(p.R).toBeCloseTo(160 / 70, 12);
    expect(p.dthetaHrK).toBeCloseTo(1.2 * 23, 12);
    expect(p.dthetaOrK).toBe(50.5);
    expect(p.ambientSurchargeK).toBe(0);
  });

  it('marks L_normal as ours for NORMAL paper but verified for TUP', () => {
    expect(buildAssetConfig({ paperType: 'TUP' }).params['aging.lNormalH']?.tag).toBe('verified');
    expect(buildAssetConfig({ paperType: 'NORMAL' }).params['aging.lNormalH']?.tag).toBe('ours');
  });
});

describe('resolveNumbers', () => {
  const cfg = createDemoAssetConfig();

  it('reports blank and absent parameters with .unavailable flags, never zero', () => {
    const blank = withBlankParam(cfg, 'thermal.x', 'blank');
    const r = resolveNumbers(blank, {
      x: { key: 'thermal.x' },
      nope: { key: 'thermal.doesNotExist' },
      y: { key: 'thermal.y' },
    });
    expect(r).toEqual({
      ok: false,
      missing: ['thermal.x', 'thermal.doesNotExist'],
      flags: ['thermal.x.unavailable', 'thermal.doesNotExist.unavailable'],
    });
  });

  it('throws a ValidationError for a non-numeric or out-of-range value', () => {
    const text = withParam(cfg, 'thermal.x', ours('abc', 'test'));
    expect(() => resolveNumbers(text, { x: { key: 'thermal.x' } })).toThrow(ValidationError);

    const nan = withParam(cfg, 'thermal.x', ours(Number.NaN, 'test'));
    expect(() => resolveNumbers(nan, { x: { key: 'thermal.x' } })).toThrow(ValidationError);

    const zero = withParam(cfg, 'thermal.x', ours(0, 'test'));
    expect(() =>
      resolveNumbers(zero, { x: { key: 'thermal.x', min: 0, exclusiveMin: true } }),
    ).toThrow(/greater than 0/);
    expect(() =>
      resolveNumbers(withParam(cfg, 'thermal.x', ours(-1, 'test')), {
        x: { key: 'thermal.x', min: 0 },
      }),
    ).toThrow(/at least 0/);
    // A zero that is allowed stays a zero.
    expect(resolveNumbers(zero, { x: { key: 'thermal.x', min: 0 } })).toMatchObject({
      ok: true,
      value: { x: 0 },
    });
  });

  it('requireResolved throws UnavailableParameterError naming the blanks', () => {
    const r = resolveNumbers(withBlankParam(cfg, 'thermal.x', 'blank'), {
      x: { key: 'thermal.x' },
    });
    expect(() => requireResolved(r, 'thermal model')).toThrow(UnavailableParameterError);
    expect(() => requireResolved(r, 'thermal model')).toThrow(/thermal\.x/);
  });
});

describe('blank parameters (AT10)', () => {
  it('ONAN has a blank k21, so the thermal model is unavailable, not guessed', () => {
    const r = resolveThermalParams(buildAssetConfig({ cooling: 'ONAN' }));
    expect(r).toEqual({
      ok: false,
      missing: ['thermal.k21'],
      flags: ['thermal.k21.unavailable'],
    });
  });

  it('blanking a demo parameter reports it without crashing', () => {
    const r = resolveThermalParams(
      withBlankParam(createDemoAssetConfig(), 'thermal.tauOMin', 'test blank'),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.flags).toEqual(['thermal.tauOMin.unavailable']);
  });
});

describe('DGA tables (spec 4.1)', () => {
  it('validates o2n2Basis, ageClass, and ratePeriod selectors', () => {
    expect(O2N2_BASES).toEqual(['le_0.2', 'gt_0.2']);
    expect(AGE_CLASSES).toEqual(['unknown', '1_to_9', '10_to_30', 'gt_30']);
    expect(DGA_RATE_PERIODS).toEqual(['4_to_9_mo', '10_to_24_mo']);
    expect(isO2N2Basis('le_0.2')).toBe(true);
    expect(isO2N2Basis('bad')).toBe(false);
    expect(isAgeClass('unknown')).toBe(true);
    expect(isAgeClass('bad')).toBe(false);
    expect(isDgaRatePeriod('4_to_9_mo')).toBe(true);
    expect(isDgaRatePeriod('bad')).toBe(false);

    expect(() => dgaTableParams('bad', 'unknown')).toThrow(ValidationError);
    expect(() => dgaTableParams('le_0.2', 'bad')).toThrow(ValidationError);
    expect(() => dgaTableParams('le_0.2', 'unknown', 'bad')).toThrow(ValidationError);
  });

  it('has all four tables confirmed for default le_0.2 + unknown age', () => {
    const p = dgaTableParams('le_0.2', 'unknown', '4_to_9_mo');
    expect(p[dgaTableKey(1, 'H2')]?.value).toBe(80);
    expect(p[dgaTableKey(2, 'H2')]?.value).toBe(200);
    expect(p[dgaTableKey(3, 'H2')]?.value).toBe(40);
    expect(p[dgaTableKey(4, 'H2')]?.value).toBe(50);
    expect(p[dgaTableKey(3, 'C2H2')]?.value).toBe(DGA_ANY_INCREASE);
    expect(p[dgaTableKey(4, 'C2H2')]?.value).toBe(DGA_ANY_INCREASING_RATE);

    for (const gas of GAS_KEYS) {
      for (const table of [1, 2, 3, 4] as const) {
        expect(isUnavailable(p[dgaTableKey(table, gas)]!)).toBe(false);
      }
    }
  });

  it('preserves blank cells in Table 1, 2, 3, and 4 as unavailable', () => {
    const leOld = dgaTableParams('le_0.2', '10_to_30');
    for (const gas of GAS_KEYS) {
      expect(isUnavailable(leOld[dgaTableKey(2, gas)]!)).toBe(true);
      expect(isUnavailable(leOld[dgaTableKey(1, gas)]!)).toBe(false);
    }

    const gtUnk = dgaTableParams('gt_0.2', 'unknown');
    expect(isUnavailable(gtUnk[dgaTableKey(1, 'C2H4')]!)).toBe(true);
    expect(isUnavailable(gtUnk[dgaTableKey(1, 'CO')]!)).toBe(true);
    expect(isUnavailable(gtUnk[dgaTableKey(1, 'CO2')]!)).toBe(true);
    expect(gtUnk[dgaTableKey(1, 'C2H2')]?.value).toBe(2);
    expect(isUnavailable(gtUnk[dgaTableKey(3, 'H2')]!)).toBe(true);
    expect(isUnavailable(gtUnk[dgaTableKey(4, 'CO')]!)).toBe(true);
    expect(isUnavailable(gtUnk[dgaTableKey(4, 'CO2')]!)).toBe(true);
    expect(gtUnk[dgaTableKey(4, 'H2')]?.value).toBe(25);
  });

  it('supports 10-24 mo Table 4 rate column', () => {
    const p = dgaTableParams('le_0.2', '1_to_9', '10_to_24_mo');
    expect(p[dgaTableKey(4, 'H2')]?.value).toBe(20);
    expect(p[dgaTableKey(4, 'CH4')]?.value).toBe(10);
    expect(p[dgaTableKey(4, 'C2H6')]?.value).toBe(9);
    expect(p[dgaTableKey(4, 'C2H4')]?.value).toBe(7);
    expect(p[dgaTableKey(4, 'CO')]?.value).toBe(100);
    expect(p[dgaTableKey(4, 'CO2')]?.value).toBe(1000);
  });

  it('resolveDgaParams reports column-level unavailable flags without crashing', () => {
    const cfg = buildAssetConfig({ o2n2Basis: 'le_0.2', ageClass: '10_to_30' });
    const resolved = resolveDgaParams(cfg);
    expect(resolved.columnUnavailableFlags).toEqual(['dga.table2.col.unavailable']);
    expect(resolved.thresholds.H2.ok).toBe(false);
  });
});

import { ValidationError } from '@twin/shared';
import { makeArcingReading, makeDropoutReading, makeReading } from '@twin/shared/mocks';
import { describe, expect, it } from 'vitest';
import {
  buildAssetConfig,
  createDemoAssetConfig,
  ours,
  withBlankParam,
  withParam,
} from '../config';
import { createDgaState, stepDga } from './model';
import { resolveDgaParams } from './params';
import { computeTdcg } from './tdcg';

describe('TDCG (spec 4.2)', () => {
  it('sums the six combustible gases and excludes CO2', () => {
    expect(computeTdcg({ H2: 12, CH4: 8, C2H6: 6, C2H4: 3, C2H2: 0, CO: 150, CO2: 1200 })).toBe(
      179,
    );
  });

  it('returns null when any combustible gas is missing or null', () => {
    expect(computeTdcg({ H2: 12, CH4: 8, C2H6: 6, C2H4: 3, C2H2: 0 })).toBeNull();
    expect(computeTdcg({ H2: 12, CH4: 8, C2H6: 6, C2H4: 3, C2H2: 0, CO: null })).toBeNull();
  });
});

describe('resolveDgaParams validation', () => {
  const cfg = createDemoAssetConfig();

  it('rejects unknown selectors or invalid parameter values', () => {
    expect(() => resolveDgaParams({ ...cfg, o2n2Basis: 'bad' })).toThrow(ValidationError);
    expect(() => resolveDgaParams({ ...cfg, ageClass: 'bad' })).toThrow(ValidationError);
    expect(() => resolveDgaParams(withParam(cfg, 'dga.ratePeriod', ours('bad', 'test')))).toThrow(
      ValidationError,
    );
    expect(() => resolveDgaParams(withParam(cfg, 'dga.table1.H2', ours(-5, 'test')))).toThrow(
      ValidationError,
    );
    expect(() =>
      resolveDgaParams(withParam(cfg, 'dga.table3.C2H2', ours('bad_rule', 'test'))),
    ).toThrow(ValidationError);
    expect(() =>
      resolveDgaParams(withParam(cfg, 'dga.rateWindowSamples', ours(2, 'test'))),
    ).toThrow(ValidationError);
    expect(() => resolveDgaParams(withParam(cfg, 'dga.rateMinSamples', ours(50, 'test')))).toThrow(
      ValidationError,
    );
  });
});

describe('stepDga end-to-end (AT1, AT3, AT4, AT10)', () => {
  const params = resolveDgaParams(createDemoAssetConfig());

  it('handles normal reading (Status 1 gates Duval and IEC to normal)', () => {
    const reading = makeReading();
    const res = stepDga(params, createDgaState(), reading.gas, 5);
    expect(res.dga.overallStatus).toBe(1);
    expect(res.dga.tdcg).toBe(179);
    expect(res.dga.duval).toBeNull();
    expect(res.dga.iecCases).toEqual([]);
    expect(res.dga.perGas.H2).toEqual({ ppm: 12, status: 1, ratePerYear: null });
    expect(res.flags).toEqual([]);
  });

  it('handles arcing reading immediately (Status 3, Duval D1, IEC D1/D2)', () => {
    const reading = makeArcingReading(); // CH4=90, C2H4=60 (20%), C2H2=150 (50%) -> Duval D1
    const res = stepDga(params, createDgaState(), reading.gas, 5);
    expect(res.dga.overallStatus).toBe(3);
    expect(res.dga.perGas.C2H2?.status).toBe(3);
    expect(res.dga.perGas.H2?.status).toBe(3);
    expect(res.dga.duval).toBe('D1');
    expect(res.dga.iecCases).toEqual(['D1', 'D2']);

    // And a D2 arcing reading (%C2H4 >= 23, %C2H2 >= 29)
    const d2Res = stepDga(
      params,
      createDgaState(),
      { H2: 400, CH4: 70, C2H6: 20, C2H4: 90, C2H2: 110, CO: 250, CO2: 1400 },
      5,
    );
    expect(d2Res.dga.duval).toBe('D2');
    expect(d2Res.dga.overallStatus).toBe(3);
  });

  it('tracks AT3-style developing thermal fault progression T1 -> T2 -> T3', () => {
    let state = createDgaState();
    const zones: Array<string | null> = [];
    const statuses: Array<number | null> = [];

    // 6 steps increasing CH4 & C2H4 linearly so Duval moves T1 -> T2 -> T3
    const sequence = [
      { H2: 30, CH4: 95, C2H6: 20, C2H4: 10, C2H2: 0, CO: 200, CO2: 1500 }, // Status 2, T1
      { H2: 35, CH4: 100, C2H6: 25, C2H4: 35, C2H2: 0, CO: 210, CO2: 1510 }, // T2
      { H2: 40, CH4: 105, C2H6: 30, C2H4: 60, C2H2: 0, CO: 220, CO2: 1520 }, // T2 (50% boundary -> wait: 60/(105+60)=36.4%)
      { H2: 50, CH4: 105, C2H6: 35, C2H4: 120, C2H2: 0, CO: 230, CO2: 1530 }, // Status 3, T3 (120/225=53.3%)
    ];

    for (const gas of sequence) {
      const step = stepDga(params, state, gas, 60);
      state = step.state;
      zones.push(step.dga.duval);
      statuses.push(step.dga.overallStatus);
    }

    expect(zones).toEqual(['T1', 'T2', 'T2', 'T3']);
    expect(statuses[0]).toBe(2);
    expect(statuses[3]).toBe(3);
    expect(state.history.C2H4?.samples).toHaveLength(4);
  });

  it('stays Status 1 over multi-day noisy baseline (AT1)', () => {
    let state = createDgaState();
    const pattern = [0, 0.3, -0.4, 0.2, -0.3, 0.4, -0.2, 0.1];
    for (let i = 0; i < 60; i += 1) {
      const d = pattern[i % pattern.length]!;
      const step = stepDga(
        params,
        state,
        {
          H2: 12 + d,
          CH4: 8 + d * 0.5,
          C2H6: 6 + d * 0.3,
          C2H4: 3 + d * 0.2,
          C2H2: 0,
          CO: 150 + d * 2,
          CO2: 1200 + d * 10,
        },
        5,
      );
      state = step.state;
      expect(step.dga.overallStatus).toBe(1);
    }
    expect(state.history.H2?.samples.length).toBe(params.rateWindowSamples);
  });

  it('holds last values on unsampled ticks and flags explicit null dropouts', () => {
    const s1 = stepDga(params, createDgaState(), makeReading().gas, 5);
    const s2 = stepDga(params, s1.state, makeDropoutReading().gas, 5); // gas: {}
    expect(s2.dga.overallStatus).toBe(1);
    expect(s2.dga.tdcg).toBe(179);
    expect(s2.state.history.H2?.samples).toHaveLength(1);

    const s3 = stepDga(params, s2.state, { H2: null }, 5);
    expect(s3.flags).toContain('dga.gas.H2.dropout');
    expect(s3.dga.perGas.H2?.ppm).toBe(12);

    // No samples ever seen
    const empty = stepDga(params, createDgaState(), {}, 5);
    expect(empty.dga.overallStatus).toBeNull();
    expect(empty.dga.tdcg).toBeNull();
    expect(empty.dga.duval).toBeNull();
    expect(empty.flags).toContain('dga.sample.missing');
  });

  it('returns null status and flags when spec table cells are blank (AT10)', () => {
    const blankCellCfg = withBlankParam(createDemoAssetConfig(), 'dga.table2.H2', 'test blank');
    const blankParams = resolveDgaParams(blankCellCfg);
    const res = stepDga(blankParams, createDgaState(), makeReading().gas, 5);
    expect(res.dga.perGas.H2?.status).toBeNull();
    expect(res.dga.perGas.CH4?.status).toBe(1);
    expect(res.dga.overallStatus).toBeNull();
    expect(res.flags).toContain('dga.table2.H2.unavailable');

    // Worst gas wins when Status 3 is present even if another gas has a blank cell
    const arcingWithBlankH2 = stepDga(blankParams, createDgaState(), makeArcingReading().gas, 5);
    expect(arcingWithBlankH2.dga.perGas.H2?.status).toBeNull();
    expect(arcingWithBlankH2.dga.perGas.C2H2?.status).toBe(3);
    expect(arcingWithBlankH2.dga.overallStatus).toBe(3);
    expect(arcingWithBlankH2.flags).toContain('dga.table2.H2.unavailable');

    const gtParams = resolveDgaParams(
      buildAssetConfig({ o2n2Basis: 'gt_0.2', ageClass: 'unknown' }),
    );
    const gtRes = stepDga(gtParams, createDgaState(), makeArcingReading().gas, 5);
    expect(gtRes.dga.overallStatus).toBeNull();
    expect(gtRes.flags).toContain('dga.table2.col.unavailable');
    expect(gtRes.flags).toContain('dga.table3.col.unavailable');
    // TDCG, Duval, and IEC still compute when C57.104 tables are blank
    expect(gtRes.dga.tdcg).toBe(1100);
    expect(gtRes.dga.duval).toBe('D1');
    expect(gtRes.dga.iecCases).toEqual(['D1', 'D2']);
  });

  it('is JSON-safe across serialization and rejects invalid dtMin or negative ppm', () => {
    const s1 = stepDga(params, createDgaState(), makeReading().gas, 5);
    const restored = JSON.parse(JSON.stringify(s1.state)) as typeof s1.state;
    const s2 = stepDga(
      params,
      restored,
      makeReading({ gas: { H2: 14, CH4: 8, C2H6: 6, C2H4: 3, C2H2: 0, CO: 150, CO2: 1200 } }).gas,
      5,
    );
    expect(s2.dga.perGas.H2?.ppm).toBe(14);

    expect(() => stepDga(params, s1.state, {}, 0)).toThrow(RangeError);
    expect(() => stepDga(params, s1.state, { H2: -1 }, 5)).toThrow(ValidationError);
  });
});

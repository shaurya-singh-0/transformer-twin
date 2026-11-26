import { MINUTES_PER_YEAR } from '@twin/shared';
import { describe, expect, it } from 'vitest';
import { DGA_ANY_INCREASE, DGA_ANY_INCREASING_RATE } from '../config';
import type { GasThresholdConfig } from './params';
import { regressGasRate } from './rate';
import { evaluateGasStatus } from './status';

const H2_THRESH: GasThresholdConfig = {
  ok: true,
  table1: 80,
  table2: 200,
  table3: 40,
  table4: 50,
};

const C2H2_THRESH: GasThresholdConfig = {
  ok: true,
  table1: 1,
  table2: 2,
  table3: DGA_ANY_INCREASE,
  table4: DGA_ANY_INCREASING_RATE,
};

describe('C57.104-2019 per-gas status logic (spec 4.1)', () => {
  it('returns Status 1 when all tables pass', () => {
    const rate = regressGasRate(
      [
        { elapsedMin: 0, ppm: 10 },
        { elapsedMin: MINUTES_PER_YEAR / 2, ppm: 20 },
        { elapsedMin: MINUTES_PER_YEAR, ppm: 30 }, // 20 ppm/yr <= 50
      ],
      3,
    );
    const res = evaluateGasStatus(30, 20, rate, H2_THRESH, 3.0);
    expect(res.status).toBe(1);
    expect(res.t1Exceeded).toBe(false);
    expect(res.t2Exceeded).toBe(false);
    expect(res.t3Exceeded).toBe(false);
    expect(res.t4Exceeded).toBe(false);
  });

  it('returns Status 2 when Table 1 fails while Tables 2, 3, and 4 pass', () => {
    const res = evaluateGasStatus(85, 80, null, H2_THRESH, 3.0);
    expect(res.status).toBe(2);
    expect(res.t1Exceeded).toBe(true);
    expect(res.t2Exceeded).toBe(false);
  });

  it('returns Status 2 when Table 3 change check fails while concentration and rate pass', () => {
    const res = evaluateGasStatus(60, 15, null, H2_THRESH, 3.0); // delta = 45 > 40
    expect(res.status).toBe(2);
    expect(res.t1Exceeded).toBe(false);
    expect(res.t3Exceeded).toBe(true);
  });

  it('handles C2H2 Table 3 "any increase" rule', () => {
    expect(evaluateGasStatus(0, 0, null, C2H2_THRESH, 3.0).status).toBe(1);
    expect(evaluateGasStatus(0.5, 0, null, C2H2_THRESH, 3.0).status).toBe(2);
    expect(evaluateGasStatus(0.5, 0.6, null, C2H2_THRESH, 3.0).status).toBe(1);
  });

  it('returns Status 3 when Table 2 (95th percentile) fails', () => {
    const res = evaluateGasStatus(201, 195, null, H2_THRESH, 3.0);
    expect(res.status).toBe(3);
    expect(res.t2Exceeded).toBe(true);
  });

  it('returns Status 3 when Table 4 rate exceeds limit (numeric and C2H2)', () => {
    const fastH2 = regressGasRate(
      [
        { elapsedMin: 0, ppm: 10 },
        { elapsedMin: MINUTES_PER_YEAR / 4, ppm: 25 },
        { elapsedMin: MINUTES_PER_YEAR / 2, ppm: 40 }, // 60 ppm/yr > 50
      ],
      3,
    );
    const resH2 = evaluateGasStatus(40, 25, fastH2, H2_THRESH, 3.0);
    expect(resH2.status).toBe(3);
    expect(resH2.t4Exceeded).toBe(true);

    const risingC2H2 = regressGasRate(
      [
        { elapsedMin: 0, ppm: 0.1 },
        { elapsedMin: MINUTES_PER_YEAR / 4, ppm: 0.3 },
        { elapsedMin: MINUTES_PER_YEAR / 2, ppm: 0.5 },
      ],
      3,
    );
    const resC2H2 = evaluateGasStatus(0.5, 0.3, risingC2H2, C2H2_THRESH, 3.0);
    expect(resC2H2.status).toBe(3);
    expect(resC2H2.t4Exceeded).toBe(true);
  });

  it('rejects noisy flat oscillations via ADR-7 lower confidence bound', () => {
    // 5-min ticks oscillating around 12 ppm (high apparent slope over 20 min, high SE)
    const noisy = regressGasRate(
      [
        { elapsedMin: 0, ppm: 12.0 },
        { elapsedMin: 5, ppm: 11.2 },
        { elapsedMin: 10, ppm: 12.9 },
        { elapsedMin: 15, ppm: 11.4 },
        { elapsedMin: 20, ppm: 13.0 },
      ],
      3,
    );
    expect(noisy!.slopePerYear).toBeGreaterThan(50);
    const res = evaluateGasStatus(13.0, 11.4, noisy, H2_THRESH, 3.0);
    expect(res.t4Exceeded).toBe(false);
    expect(res.status).toBe(1);
  });

  it('returns status null and flags when any required table cell is unavailable', () => {
    const missingT2: GasThresholdConfig = {
      ok: false,
      missingKeys: ['dga.table2.H2'],
      missingTables: [2],
      flags: ['dga.table2.H2.unavailable'],
    };
    const res = evaluateGasStatus(250, 100, null, missingT2, 3.0);
    expect(res.status).toBeNull();
    expect(res.unavailableFlags).toEqual(['dga.table2.H2.unavailable']);
  });
});

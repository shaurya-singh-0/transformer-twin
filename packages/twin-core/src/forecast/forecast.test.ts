import { HOURS_PER_YEAR, MINUTES_PER_HOUR, ValidationError } from '@twin/shared';
import { describe, expect, it } from 'vitest';
import { buildAssetConfig, ours, withBlankParam, withParam } from '../config';
import { resolveDgaParams } from '../dga/params';
import { createTwin } from '../twin';
import {
  computeGasTimeToLimit,
  computeHealthTrend,
  createForecastState,
  projectGasPpm,
  projectedRemainingLifeHours,
  requireForecastParams,
  resolveForecastParams,
  stepForecast,
  whatIf,
} from './index';

describe('forecast/params', () => {
  it('resolves forecast parameters and rejects invalid integer bounds', () => {
    const p = requireForecastParams(buildAssetConfig());
    expect(p.whatIfStepMin).toBe(5);
    expect(p.headroomIterations).toBe(40);

    const bad = withParam(buildAssetConfig(), 'forecast.healthTrendMinSamples', ours(50, 'bad'));
    expect(() => resolveForecastParams(bad)).toThrow(ValidationError);

    const blank = withBlankParam(buildAssetConfig(), 'forecast.whatIfStepMin', 'blank');
    expect(resolveForecastParams(blank).ok).toBe(false);
  });
});

describe('forecast/whatIf (spec 9.2 & AT7)', () => {
  it('approaches ~127.5 C hot-spot steady state at K=1.2, 30 C and rises monotonically', () => {
    const twin = createTwin(buildAssetConfig());
    twin.step(
      {
        assetId: 'TR-01',
        ts: '2026-01-15T12:00:00.000Z',
        loadK: 0.7,
        ambientC: 20,
        topOilC: 50,
        gas: {},
        pd: { qPc: 35 },
      },
      5,
    );
    const snap = twin.snapshot();

    const res = whatIf(snap, { loadK: 1.2, ambientC: 30, durationMin: 1200 });
    expect(res.steady.topOilC - 30).toBeCloseTo(62.51, 1);
    expect(res.steady.hotSpotC).toBeCloseTo(127.49, 1);
    expect(res.steady.faa).toBeCloseTo(5.54, 1);

    for (let i = 1; i < res.trace.length; i += 1) {
      expect(res.trace[i]!.hotSpotC).toBeGreaterThanOrEqual(res.trace[i - 1]!.hotSpotC);
      expect(res.trace[i]!.topOilC).toBeGreaterThanOrEqual(res.trace[i - 1]!.topOilC);
    }
    const last = res.trace[res.trace.length - 1]!;
    expect(last.tMin).toBe(1200);
    expect(last.hotSpotC).toBeCloseTo(res.steady.hotSpotC, 0);

    // Headroom at 30 C ambient keeps theta_h <= 120 C: must be below 1.2 since 1.2 gives 127.5 C.
    expect(res.headroomLoadK).not.toBeNull();
    expect(res.headroomLoadK!).toBeGreaterThan(1.0);
    expect(res.headroomLoadK!).toBeLessThan(1.2);
    // 20 h at ~5.54x aging consumes ~100 equivalent hours of 180,000 h before projecting steady rate.
    expect(res.rulHoursAtRate!).toBeLessThan(180000 / res.steady.faa);
    expect(res.rulHoursAtRate!).toBeGreaterThan(179500 / res.steady.faa);
  });

  it('works from a pre-step snapshot and returns null headroom when ambient exceeds 120 C', () => {
    const snap = createTwin(buildAssetConfig()).snapshot();
    const res = whatIf(snap, { loadK: 1.0, ambientC: 125, durationMin: 60 });
    expect(res.headroomLoadK).toBeNull();
    expect(res.trace[0]!.tMin).toBe(0);
  });

  it('rejects malformed snapshots or scenarios', () => {
    const snap = createTwin(buildAssetConfig()).snapshot();
    expect(() => whatIf(snap, { loadK: -1, ambientC: 20, durationMin: 60 })).toThrow(
      ValidationError,
    );
    expect(() =>
      whatIf({ ...snap, state: {} }, { loadK: 1, ambientC: 20, durationMin: 60 }),
    ).toThrow(ValidationError);
    expect(() =>
      whatIf(
        { ...snap, state: { ...snap.state, dynamics: { bad: true } } },
        { loadK: 1, ambientC: 20, durationMin: 60 },
      ),
    ).toThrow(ValidationError);
  });
});

describe('forecast/online models (spec 8)', () => {
  it('computes gas time-to-limit, SE band, and linear gas projection', () => {
    expect(projectGasPpm(20, 8760, 10)).toBeCloseTo(30, 6);

    const ttl = computeGasTimeToLimit(
      40,
      100,
      {
        slopePerYear: 60 * HOURS_PER_YEAR,
        slopeSePerYear: 10 * HOURS_PER_YEAR,
        residualStdError: 1,
        sampleCount: 10,
        spanMinutes: 300,
      },
      1.0,
    );
    expect(ttl).not.toBeNull();
    expect(ttl!.hoursToLimit).toBeCloseTo(1.0, 6);
    expect(ttl!.lowHours).toBeCloseTo(60 / 70, 6);
    expect(ttl!.highHours).toBeCloseTo(60 / 50, 6);

    // When rate - SE <= 0, highHours is null.
    const wideBand = computeGasTimeToLimit(
      40,
      100,
      {
        slopePerYear: 10,
        slopeSePerYear: 15,
        residualStdError: 2,
        sampleCount: 6,
        spanMinutes: 60,
      },
      1.0,
    );
    expect(wideBand?.highHours).toBeNull();

    // Non-positive slope, already above limit, or unavailable limit -> null.
    expect(
      computeGasTimeToLimit(
        40,
        100,
        {
          slopePerYear: 0,
          slopeSePerYear: 0,
          residualStdError: 0,
          sampleCount: 6,
          spanMinutes: 60,
        },
        1.0,
      ),
    ).toBeNull();
    expect(
      computeGasTimeToLimit(
        110,
        100,
        {
          slopePerYear: 50,
          slopeSePerYear: 1,
          residualStdError: 0,
          sampleCount: 6,
          spanMinutes: 60,
        },
        1.0,
      ),
    ).toBeNull();
    expect(
      computeGasTimeToLimit(
        40,
        null,
        {
          slopePerYear: 50,
          slopeSePerYear: 1,
          residualStdError: 0,
          sampleCount: 6,
          spanMinutes: 60,
        },
        1.0,
      ),
    ).toBeNull();
  });

  it('computes projected remaining life and health trend with disclosure label', () => {
    expect(projectedRemainingLifeHours(10, 2, 180000)).toBeCloseTo(81000, 6);
    expect(projectedRemainingLifeHours(10, 0, 180000)).toBeNull();
    expect(projectedRemainingLifeHours(10, null, 180000)).toBeNull();

    const samples = Array.from({ length: 6 }, (_, i) => ({
      elapsedMin: (i + 1) * MINUTES_PER_HOUR,
      value: 90 - i * 1, // -1 pt/hour
    }));
    expect(computeHealthTrend(samples.slice(0, 4), 6)).toBeNull();
    const trend = computeHealthTrend(samples, 6)!;
    expect(trend.slopePerHour).toBeCloseTo(-1, 6);
    expect(trend.slopePerDay).toBeCloseTo(-24, 6);
    expect(trend.projectedIn24h).toBeCloseTo(61, 6);
    expect(trend.projectedIn7d).toBe(0);
    expect(trend.label).toBe('if the trend continues');
  });

  it('steps online forecast state cleanly across ticks', () => {
    const cfg = buildAssetConfig();
    const fp = requireForecastParams(cfg);
    const dp = resolveDgaParams(cfg);
    let state = createForecastState();
    for (let i = 0; i < 6; i += 1) {
      const res = stepForecast(
        fp,
        state,
        {
          lolPct: 0.5,
          lNormalH: 180000,
          projectedFaa: 1,
          perGasPpm: { H2: 20 },
          perGasRegressions: {},
          dgaParams: dp,
          healthScore: 95 - i,
        },
        60,
      );
      state = res.state;
      if (i === 5) {
        expect(res.forecast.healthTrend?.slopePerHour).toBeCloseTo(-1, 6);
        expect(res.forecast.rulHoursProjected).toBeCloseTo(179100, 3);
      }
    }
    expect(() =>
      stepForecast(
        fp,
        state,
        {
          lolPct: 0,
          lNormalH: 180000,
          projectedFaa: 1,
          perGasPpm: {},
          perGasRegressions: {},
          dgaParams: dp,
          healthScore: 90,
        },
        0,
      ),
    ).toThrow(RangeError);
  });
});

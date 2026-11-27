/**
 * Online forecast computations: remaining life, gas time-to-limit with SE band,
 * gas projection, and health trend linear regression (physics-spec.md section 8).
 *
 * All formulas in section 8 carry tag `ours`.
 */
import {
  clamp,
  GAS_KEYS,
  type GasKey,
  type GasTimeToLimitForecast,
  type HealthTrendForecast,
  HOURS_PER_YEAR,
  MINUTES_PER_HOUR,
  type TwinForecast,
} from '@twin/shared';
import type { DgaParams } from '../dga/params';
import type { GasRateRegression } from '../dga/rate';
import { fitLinearTrend, type TimedSample } from '../math/linear';
import type { ForecastParams } from './params';

export interface ForecastState {
  elapsedMin: number;
  healthSamples: TimedSample[];
}

export interface ForecastStepInput {
  lolPct: number;
  lNormalH: number;
  projectedFaa: number | null;
  perGasPpm: Partial<Record<GasKey, number>>;
  perGasRegressions: Partial<Record<GasKey, GasRateRegression | null>>;
  dgaParams: DgaParams;
  healthScore: number;
}

export interface ForecastStepResult {
  state: ForecastState;
  forecast: TwinForecast;
}

export function createForecastState(): ForecastState {
  return { elapsedMin: 0, healthSamples: [] };
}

/**
 * Linear gas projection `C(t + h) = C(t) + rate * h` where `ratePerYear` is in
 * `ppm/year` and `horizonHours` is in hours (physics-spec.md section 8). Tag: ours.
 */
export function projectGasPpm(
  currentPpm: number,
  ratePerYear: number,
  horizonHours: number,
): number {
  return currentPpm + ratePerYear * (horizonHours / HOURS_PER_YEAR);
}

/**
 * Projected remaining life: `L_rem = L_normal * (1 - LOL%/100) / F_EQA_proj` hours,
 * with constant projected aging (physics-spec.md section 8). Returns `null` when
 * `projectedFaa` is not positive. Tag: ours.
 */
export function projectedRemainingLifeHours(
  currentLolPct: number,
  projectedFaa: number | null,
  lNormalH: number,
): number | null {
  if (projectedFaa === null || !(projectedFaa > 0) || !Number.isFinite(projectedFaa)) {
    return null;
  }
  const remainingFraction = Math.max(0, 1 - currentLolPct / 100);
  return (lNormalH * remainingFraction) / projectedFaa;
}

/**
 * Gas time-to-limit: `t = (Limit - C_now) / rate`, only when `rate > 0` and
 * `C_now < Limit`, with an uncertainty band from `rate ± bandSigma * slopeSE`
 * (physics-spec.md section 8). Tag: ours.
 */
export function computeGasTimeToLimit(
  currentPpm: number,
  limitPpm: number | null,
  regression: GasRateRegression | null,
  bandSigma: number,
): GasTimeToLimitForecast | null {
  if (
    limitPpm === null ||
    regression === null ||
    !(regression.slopePerYear > 0) ||
    !(currentPpm < limitPpm)
  ) {
    return null;
  }

  const delta = limitPpm - currentPpm;
  const hoursToLimit = (delta / regression.slopePerYear) * HOURS_PER_YEAR;
  const fastRate = regression.slopePerYear + bandSigma * regression.slopeSePerYear;
  const slowRate = regression.slopePerYear - bandSigma * regression.slopeSePerYear;

  const lowHours = fastRate > 0 ? (delta / fastRate) * HOURS_PER_YEAR : hoursToLimit;
  const highHours = slowRate > 0 ? (delta / slowRate) * HOURS_PER_YEAR : null;

  return {
    limitPpm,
    limitTable: 2,
    hoursToLimit,
    lowHours,
    highHours,
  };
}

/**
 * Linear regression of health score over a recent window, labelled
 * `"if the trend continues"` (physics-spec.md section 8). Tag: ours.
 */
export function computeHealthTrend(
  samples: readonly TimedSample[],
  minSamples: number,
): HealthTrendForecast | null {
  const trend = fitLinearTrend(samples, minSamples, MINUTES_PER_HOUR);
  if (trend === null || samples.length === 0) {
    return null;
  }
  const latest = samples[samples.length - 1]!.value;
  const slopePerHour = trend.slopePerUnit;
  const slopePerDay = slopePerHour * 24;

  return {
    slopePerHour,
    slopePerDay,
    sampleCount: trend.sampleCount,
    projectedIn24h: clamp(latest + slopePerHour * 24, 0, 100),
    projectedIn7d: clamp(latest + slopePerDay * 7, 0, 100),
    label: 'if the trend continues',
  };
}

/** Advances online forecast state by `dtMin` minutes and returns `TwinOutput.forecast`. */
export function stepForecast(
  params: ForecastParams,
  state: ForecastState,
  input: ForecastStepInput,
  dtMin: number,
): ForecastStepResult {
  if (!(dtMin > 0) || !Number.isFinite(dtMin)) {
    throw new RangeError(`dtMin must be a finite number > 0, got ${dtMin}`);
  }

  const nextElapsedMin = state.elapsedMin + dtMin;
  const appended = [
    ...state.healthSamples,
    { elapsedMin: nextElapsedMin, value: input.healthScore },
  ];
  const healthSamples =
    appended.length > params.healthTrendWindowSamples
      ? appended.slice(appended.length - params.healthTrendWindowSamples)
      : appended;

  const gasTimeToLimit: TwinForecast['gasTimeToLimit'] = {};
  for (const gas of GAS_KEYS) {
    const ppm = input.perGasPpm[gas];
    const thr = input.dgaParams.thresholds[gas];
    if (ppm === undefined || !thr.ok) {
      gasTimeToLimit[gas] = null;
      continue;
    }
    gasTimeToLimit[gas] = computeGasTimeToLimit(
      ppm,
      thr.table2,
      input.perGasRegressions[gas] ?? null,
      params.gasBandSigma,
    );
  }

  return {
    state: { elapsedMin: nextElapsedMin, healthSamples },
    forecast: {
      rulHoursProjected: projectedRemainingLifeHours(
        input.lolPct,
        input.projectedFaa,
        input.lNormalH,
      ),
      projectedFaa: input.projectedFaa,
      gasTimeToLimit,
      healthTrend: computeHealthTrend(healthSamples, params.healthTrendMinSamples),
    },
  };
}

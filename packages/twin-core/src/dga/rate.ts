/**
 * Online DGA rate-of-change regression (ADR-7, physics-spec.md 4.1, 4.2 and 8).
 *
 * Fits OLS linear regression over a trailing window of up to `W` samples using
 * a 365-day year (`MINUTES_PER_YEAR` from `@twin/shared`), returning the slope
 * (`ppm/year`), its standard error, and the residual standard error for both
 * Table 4 significance testing and W3's time-to-limit uncertainty band.
 */
import { MINUTES_PER_YEAR } from '@twin/shared';

export interface GasSample {
  elapsedMin: number;
  ppm: number;
}

export interface GasRateRegression {
  slopePerYear: number;
  slopeSePerYear: number;
  residualStdError: number;
  sampleCount: number;
  spanMinutes: number;
}

/**
 * Computes OLS linear regression of gas concentration (`ppm`) against elapsed
 * simulated time (`years`) over `samples`. Returns `null` when fewer than
 * `minSamples` (at least 3) are available or all samples share one timestamp.
 *
 * Spec: physics-spec.md 4.2, 8; ADR-7. Tag: ours.
 */
export function regressGasRate(
  samples: readonly GasSample[],
  minSamples: number,
): GasRateRegression | null {
  const n = samples.length;
  if (n < minSamples || n < 3) {
    return null;
  }

  let tSum = 0;
  let ySum = 0;
  let tMin = Number.POSITIVE_INFINITY;
  let tMax = Number.NEGATIVE_INFINITY;

  for (const s of samples) {
    tSum += s.elapsedMin;
    ySum += s.ppm;
    if (s.elapsedMin < tMin) tMin = s.elapsedMin;
    if (s.elapsedMin > tMax) tMax = s.elapsedMin;
  }

  const spanMinutes = tMax - tMin;
  if (!(spanMinutes > 0)) {
    return null;
  }

  const tMean = tSum / n;
  const yMean = ySum / n;

  let sxx = 0;
  let sxy = 0;
  for (const s of samples) {
    const x = (s.elapsedMin - tMean) / MINUTES_PER_YEAR;
    const dy = s.ppm - yMean;
    sxx += x * x;
    sxy += x * dy;
  }

  if (!(sxx > 0)) {
    return null;
  }

  const slopePerYear = sxy / sxx;

  let sse = 0;
  for (const s of samples) {
    const x = (s.elapsedMin - tMean) / MINUTES_PER_YEAR;
    const predicted = yMean + slopePerYear * x;
    const residual = s.ppm - predicted;
    sse += residual * residual;
  }

  // Clamp tiny floating-point negative values on collinear points.
  const residualStdError = Math.sqrt(Math.max(0, sse) / (n - 2));
  const slopeSePerYear = residualStdError / Math.sqrt(sxx);

  return {
    slopePerYear,
    slopeSePerYear,
    residualStdError,
    sampleCount: n,
    spanMinutes,
  };
}

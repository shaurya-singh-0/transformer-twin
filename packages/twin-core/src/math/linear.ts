/**
 * Shared pure math helpers (piecewise-linear interpolation and OLS trend fitting).
 * Keeps interpolation and regression logic out of duplicate module copies.
 */

export interface TimedSample {
  elapsedMin: number;
  value: number;
}

export interface LinearTrend {
  slopePerUnit: number;
  slopeSePerUnit: number;
  residualStdError: number;
  sampleCount: number;
  spanMinutes: number;
}

/**
 * Evaluates a continuous piecewise-linear curve defined by `(x, y)` knots sorted
 * by ascending `x`. Values outside the knot range clamp to the endpoint `y`.
 */
export function piecewiseLinear(
  x: number,
  knots: ReadonlyArray<readonly [number, number]>,
): number {
  if (knots.length === 0) {
    throw new RangeError('piecewiseLinear requires at least one knot');
  }
  const first = knots[0]!;
  if (x <= first[0]) return first[1];
  for (let i = 1; i < knots.length; i += 1) {
    const prev = knots[i - 1]!;
    const curr = knots[i]!;
    if (x <= curr[0]) {
      const dx = curr[0] - prev[0];
      if (!(dx > 0)) return curr[1];
      const t = (x - prev[0]) / dx;
      return prev[1] + t * (curr[1] - prev[1]);
    }
  }
  return knots[knots.length - 1]![1];
}

/**
 * Fits OLS linear regression of `value` against elapsed time (`elapsedMin / unitMinutes`).
 * Returns `null` when fewer than `minSamples` (at least 3) are present or span <= 0.
 */
export function fitLinearTrend(
  samples: readonly TimedSample[],
  minSamples: number,
  unitMinutes: number,
): LinearTrend | null {
  const n = samples.length;
  if (n < minSamples || n < 3 || !(unitMinutes > 0)) {
    return null;
  }

  let tSum = 0;
  let ySum = 0;
  let tMin = Number.POSITIVE_INFINITY;
  let tMax = Number.NEGATIVE_INFINITY;
  for (const s of samples) {
    tSum += s.elapsedMin;
    ySum += s.value;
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
    const x = (s.elapsedMin - tMean) / unitMinutes;
    const dy = s.value - yMean;
    sxx += x * x;
    sxy += x * dy;
  }
  if (!(sxx > 0)) {
    return null;
  }

  const slopePerUnit = sxy / sxx;
  let sse = 0;
  for (const s of samples) {
    const x = (s.elapsedMin - tMean) / unitMinutes;
    const residual = s.value - (yMean + slopePerUnit * x);
    sse += residual * residual;
  }

  const residualStdError = Math.sqrt(Math.max(0, sse) / (n - 2));
  const slopeSePerUnit = residualStdError / Math.sqrt(sxx);

  return {
    slopePerUnit,
    slopeSePerUnit,
    residualStdError,
    sampleCount: n,
    spanMinutes,
  };
}

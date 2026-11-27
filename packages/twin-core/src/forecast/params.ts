/**
 * Forecast and what-if parameter resolution from `AssetConfig` (physics-spec.md section 8).
 */
import { type AssetConfig, ValidationError } from '@twin/shared';
import { FORECAST_CONFIG_KEYS, requireResolved, type Resolved, resolveNumbers } from '../config';

export interface ForecastParams {
  whatIfStepMin: number;
  headroomMaxLoadK: number;
  headroomIterations: number;
  healthTrendWindowSamples: number;
  healthTrendMinSamples: number;
  gasBandSigma: number;
}

/** Resolves forecast and what-if configuration parameters from `AssetConfig`. */
export function resolveForecastParams(cfg: AssetConfig): Resolved<ForecastParams> {
  const r = resolveNumbers(cfg, {
    whatIfStepMin: { key: FORECAST_CONFIG_KEYS.whatIfStepMin, min: 0, exclusiveMin: true },
    headroomMaxLoadK: { key: FORECAST_CONFIG_KEYS.headroomMaxLoadK, min: 0, exclusiveMin: true },
    headroomIterations: { key: FORECAST_CONFIG_KEYS.headroomIterations, min: 1 },
    healthTrendWindowSamples: { key: FORECAST_CONFIG_KEYS.healthTrendWindowSamples, min: 3 },
    healthTrendMinSamples: { key: FORECAST_CONFIG_KEYS.healthTrendMinSamples, min: 3 },
    gasBandSigma: { key: FORECAST_CONFIG_KEYS.gasBandSigma, min: 0 },
  });
  if (!r.ok) return r;

  const v = r.value;
  if (
    !Number.isInteger(v.headroomIterations) ||
    !Number.isInteger(v.healthTrendWindowSamples) ||
    !Number.isInteger(v.healthTrendMinSamples) ||
    v.healthTrendMinSamples > v.healthTrendWindowSamples
  ) {
    throw new ValidationError(
      'Forecast iteration/window parameters must be integers with minSamples <= windowSamples',
      v,
    );
  }

  return { ok: true, flags: [], value: v };
}

/** Unwraps forecast params or throws `UnavailableParameterError`. */
export function requireForecastParams(cfg: AssetConfig): ForecastParams {
  return requireResolved(resolveForecastParams(cfg), 'forecast model');
}

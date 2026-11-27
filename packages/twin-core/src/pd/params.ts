/**
 * Partial discharge parameter resolution from `AssetConfig` (physics-spec.md 5.2).
 *
 * Spec 5.2 leaves fixed pC ceilings and site baseline multipliers blank (`unavailable`).
 * Tracking parameters carry the `ours` tag.
 */
import { type AssetConfig, isUnavailable, ValidationError } from '@twin/shared';
import { PD_CONFIG_KEYS, requireResolved, type Resolved, resolveNumbers } from '../config';

export interface PdParams {
  /** Site-specific ceiling (pC); `null` = unavailable per spec 5.2. */
  siteCeilingPc: number | null;
  /** Site-specific baseline multiplier; `null` = unavailable per spec 5.2. */
  siteBaselineMultiplier: number | null;
  baselineWindowSamples: number;
  baselineEwmaAlpha: number;
  baselineFreezeRatio: number;
  trendWindowSamples: number;
  trendMinSamples: number;
}

function readOptionalPositive(cfg: AssetConfig, key: string): number | null {
  const param = cfg.params[key];
  if (param === undefined || isUnavailable(param)) return null;
  if (typeof param.value !== 'number' || !Number.isFinite(param.value) || param.value <= 0) {
    throw new ValidationError(`Parameter ${key} must be a finite number > 0`, { key });
  }
  return param.value;
}

/** Resolves PD baseline and trend parameters from `AssetConfig`. */
export function resolvePdParams(cfg: AssetConfig): Resolved<PdParams> {
  const r = resolveNumbers(cfg, {
    baselineWindowSamples: { key: PD_CONFIG_KEYS.baselineWindowSamples, min: 1 },
    baselineEwmaAlpha: { key: PD_CONFIG_KEYS.baselineEwmaAlpha, min: 0, exclusiveMin: true },
    baselineFreezeRatio: { key: PD_CONFIG_KEYS.baselineFreezeRatio, min: 1, exclusiveMin: true },
    trendWindowSamples: { key: PD_CONFIG_KEYS.trendWindowSamples, min: 3 },
    trendMinSamples: { key: PD_CONFIG_KEYS.trendMinSamples, min: 3 },
  });
  if (!r.ok) return r;

  const v = r.value;
  if (
    !Number.isInteger(v.baselineWindowSamples) ||
    !Number.isInteger(v.trendWindowSamples) ||
    !Number.isInteger(v.trendMinSamples) ||
    v.trendMinSamples > v.trendWindowSamples
  ) {
    throw new ValidationError(
      'PD window and min-sample parameters must be integers with trendMinSamples <= trendWindowSamples',
      v,
    );
  }
  if (v.baselineEwmaAlpha > 1) {
    throw new ValidationError('pd.baselineEwmaAlpha must be <= 1', {
      value: v.baselineEwmaAlpha,
    });
  }

  return {
    ok: true,
    flags: [],
    value: {
      siteCeilingPc: readOptionalPositive(cfg, PD_CONFIG_KEYS.siteCeilingPc),
      siteBaselineMultiplier: readOptionalPositive(cfg, PD_CONFIG_KEYS.siteBaselineMultiplier),
      ...v,
    },
  };
}

/** Unwraps PD params, throwing `UnavailableParameterError` if required tracking params are missing. */
export function requirePdParams(cfg: AssetConfig): PdParams {
  return requireResolved(resolvePdParams(cfg), 'PD model');
}

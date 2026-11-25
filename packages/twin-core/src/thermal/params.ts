import type { AssetConfig } from '@twin/shared';
import { type Resolved, resolveNumbers } from '../config/params';

/** Resolved thermal parameters. Units: K for temperature differences, minutes for time. */
export interface ThermalParams {
  /** R: load loss divided by no-load loss. Derived from the two loss parameters. */
  R: number;
  /** dtheta_or: top-oil rise over ambient at rated load. */
  dthetaOrK: number;
  /** dtheta_hr: hot-spot to top-oil gradient at rated load, H * g_r. */
  dthetaHrK: number;
  /** x: oil exponent. */
  x: number;
  /** y: winding exponent. */
  y: number;
  k11: number;
  k21: number;
  k22: number;
  /** tau_o: oil time constant. */
  tauOMin: number;
  /** tau_w: winding time constant. */
  tauWMin: number;
  /** Added to the ambient temperature before it enters the model (spec 2.4). */
  ambientSurchargeK: number;
  /** Largest internal step, so aging is integrated finely (spec 2.2, ADR-2). */
  maxSubstepMin: number;
}

/**
 * Reads the thermal parameters from an asset config (physics-spec.md 2.3 and 2.4).
 *
 * If any needed parameter is blank, returns `ok: false` with the missing keys and the
 * flags `<key>.unavailable` (build plan section 6). Nothing is guessed. Callers that
 * cannot continue without the thermal model use `requireResolved`.
 */
export function resolveThermalParams(cfg: AssetConfig): Resolved<ThermalParams> {
  const r = resolveNumbers(cfg, {
    loadLossKw: { key: 'thermal.loadLossKw', min: 0, exclusiveMin: true },
    noLoadLossKw: { key: 'thermal.noLoadLossKw', min: 0, exclusiveMin: true },
    dthetaOrK: { key: 'thermal.dthetaOrK', min: 0, exclusiveMin: true },
    gradientRatedK: { key: 'thermal.gradientRatedK', min: 0 },
    hotSpotFactorH: { key: 'thermal.hotSpotFactorH', min: 0 },
    x: { key: 'thermal.x', min: 0, exclusiveMin: true },
    y: { key: 'thermal.y', min: 0, exclusiveMin: true },
    k11: { key: 'thermal.k11', min: 0, exclusiveMin: true },
    k21: { key: 'thermal.k21', min: 0, exclusiveMin: true },
    k22: { key: 'thermal.k22', min: 0, exclusiveMin: true },
    tauOMin: { key: 'thermal.tauOMin', min: 0, exclusiveMin: true },
    tauWMin: { key: 'thermal.tauWMin', min: 0, exclusiveMin: true },
    ambientSurchargeK: { key: 'thermal.ambientSurchargeK' },
    maxSubstepMin: { key: 'thermal.maxSubstepMin', min: 0, exclusiveMin: true },
  });
  if (!r.ok) return r;

  const v = r.value;
  return {
    ok: true,
    flags: [],
    value: {
      R: v.loadLossKw / v.noLoadLossKw,
      dthetaOrK: v.dthetaOrK,
      dthetaHrK: v.hotSpotFactorH * v.gradientRatedK,
      x: v.x,
      y: v.y,
      k11: v.k11,
      k21: v.k21,
      k22: v.k22,
      tauOMin: v.tauOMin,
      tauWMin: v.tauWMin,
      ambientSurchargeK: v.ambientSurchargeK,
      maxSubstepMin: v.maxSubstepMin,
    },
  };
}

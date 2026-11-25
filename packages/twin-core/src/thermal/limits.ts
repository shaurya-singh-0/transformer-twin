import type { AssetConfig } from '@twin/shared';
import { type Resolved, resolveNumbers } from '../config/params';

/** One loading regime from spec 2.6. */
export interface RegimeLimits {
  /** Top-oil temperature limit (C). */
  topOilC: number;
  /** Hot-spot temperature limit (C). */
  hotSpotC: number;
  /** Load limit as a percentage of rated (10 to 100 MVA units). */
  loadPct: number;
}

export interface LoadingLimits {
  continuous: {
    /** Top-oil rise limit at rated load (K). */
    topOilRiseK: number;
    /** Hot-spot limit (C) for the asset's paper type (98 normal, 110 TUP). */
    hotSpotC: number;
  };
  normalCyclic: RegimeLimits;
  longTermEmergency: RegimeLimits;
  shortTermEmergency: RegimeLimits;
}

/**
 * Loading limits from IEC 60076-7 as summarised in physics-spec.md 2.6.
 * Tag: verified, single source [S8]; verify in the standard before citing.
 *
 * The continuous hot-spot limit follows the asset's paper type. A blank parameter
 * gives `ok: false` with the missing keys and `<key>.unavailable` flags.
 */
export function resolveLoadingLimits(cfg: AssetConfig): Resolved<LoadingLimits> {
  const paperKey = cfg.paperType === 'TUP' ? 'tup' : 'normal';
  const r = resolveNumbers(cfg, {
    contRise: { key: 'limits.continuous.topOilRiseK', min: 0, exclusiveMin: true },
    contHot: { key: `limits.continuous.hotSpotC.${paperKey}`, min: 0, exclusiveMin: true },
    ncTop: { key: 'limits.normalCyclic.topOilC', min: 0, exclusiveMin: true },
    ncHot: { key: 'limits.normalCyclic.hotSpotC', min: 0, exclusiveMin: true },
    ncLoad: { key: 'limits.normalCyclic.loadPct', min: 0, exclusiveMin: true },
    ltTop: { key: 'limits.longTermEmergency.topOilC', min: 0, exclusiveMin: true },
    ltHot: { key: 'limits.longTermEmergency.hotSpotC', min: 0, exclusiveMin: true },
    ltLoad: { key: 'limits.longTermEmergency.loadPct', min: 0, exclusiveMin: true },
    stTop: { key: 'limits.shortTermEmergency.topOilC', min: 0, exclusiveMin: true },
    stHot: { key: 'limits.shortTermEmergency.hotSpotC', min: 0, exclusiveMin: true },
    stLoad: { key: 'limits.shortTermEmergency.loadPct', min: 0, exclusiveMin: true },
  });
  if (!r.ok) return r;

  const v = r.value;
  return {
    ok: true,
    flags: [],
    value: {
      continuous: { topOilRiseK: v.contRise, hotSpotC: v.contHot },
      normalCyclic: { topOilC: v.ncTop, hotSpotC: v.ncHot, loadPct: v.ncLoad },
      longTermEmergency: { topOilC: v.ltTop, hotSpotC: v.ltHot, loadPct: v.ltLoad },
      shortTermEmergency: { topOilC: v.stTop, hotSpotC: v.stHot, loadPct: v.stLoad },
    },
  };
}

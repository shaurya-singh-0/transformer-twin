/**
 * Health index parameter resolution from `AssetConfig` (physics-spec.md 6.1, 6.3, ADR-8).
 */
import { type AssetConfig, isUnavailable, ValidationError } from '@twin/shared';
import {
  dgaTableKey,
  HEALTH_CONFIG_KEYS,
  requireResolved,
  type Resolved,
  resolveNumbers,
} from '../config';

export interface HealthParams {
  weightGas: number;
  weightThermal: number;
  weightLife: number;
  weightPd: number;
  bandVeryGoodMin: number;
  bandGoodMin: number;
  bandFairMin: number;
  bandPoorMin: number;
  capSevereValue: number;
  capSevereHotSpotC: number;
  capModerateValue: number;
  capModerateHotSpotC: number;
  continuousHotSpotC: number;
  normalCyclicHotSpotC: number;
  longTermEmergencyHotSpotC: number;
  shortTermEmergencyHotSpotC: number;
  thermalCoolOffsetK: number;
  thermalContScore: number;
  thermalNormalCyclicScore: number;
  thermalEmergencyScore: number;
  gasStatus1Floor: number;
  gasStatus2Ceiling: number;
  gasStatus2Floor: number;
  gasStatus3Ceiling: number;
  lifeAt25Pct: number;
  lifeAt50Pct: number;
  lifeAt75Pct: number;
  pdNormalRatio: number;
  pdRatio2Score: number;
  pdRatio5Score: number;
  pdRatio10Score: number;
  pdRatioZeroThreshold: number;
  /** C57.104-2019 Table 2 limit for C2H2 (ppm), or `null` when unavailable. */
  c2h2LimitPpm: number | null;
}

/** Resolves health index weights, bands, caps, and ADR-8 sub-score anchors. */
export function resolveHealthParams(cfg: AssetConfig): Resolved<HealthParams> {
  const paperKey = cfg.paperType === 'TUP' ? 'tup' : 'normal';
  const r = resolveNumbers(cfg, {
    weightGas: { key: HEALTH_CONFIG_KEYS.weightGas, min: 0 },
    weightThermal: { key: HEALTH_CONFIG_KEYS.weightThermal, min: 0 },
    weightLife: { key: HEALTH_CONFIG_KEYS.weightLife, min: 0 },
    weightPd: { key: HEALTH_CONFIG_KEYS.weightPd, min: 0 },
    bandVeryGoodMin: { key: HEALTH_CONFIG_KEYS.bandVeryGoodMin, min: 0 },
    bandGoodMin: { key: HEALTH_CONFIG_KEYS.bandGoodMin, min: 0 },
    bandFairMin: { key: HEALTH_CONFIG_KEYS.bandFairMin, min: 0 },
    bandPoorMin: { key: HEALTH_CONFIG_KEYS.bandPoorMin, min: 0 },
    capSevereValue: { key: HEALTH_CONFIG_KEYS.capSevereValue, min: 0 },
    capSevereHotSpotC: { key: HEALTH_CONFIG_KEYS.capSevereHotSpotC, min: 0 },
    capModerateValue: { key: HEALTH_CONFIG_KEYS.capModerateValue, min: 0 },
    capModerateHotSpotC: { key: HEALTH_CONFIG_KEYS.capModerateHotSpotC, min: 0 },
    continuousHotSpotC: { key: `limits.continuous.hotSpotC.${paperKey}`, min: 0 },
    normalCyclicHotSpotC: { key: 'limits.normalCyclic.hotSpotC', min: 0 },
    longTermEmergencyHotSpotC: { key: 'limits.longTermEmergency.hotSpotC', min: 0 },
    shortTermEmergencyHotSpotC: { key: 'limits.shortTermEmergency.hotSpotC', min: 0 },
    thermalCoolOffsetK: { key: HEALTH_CONFIG_KEYS.thermalCoolOffsetK, min: 1 },
    thermalContScore: { key: HEALTH_CONFIG_KEYS.thermalContScore, min: 0 },
    thermalNormalCyclicScore: { key: HEALTH_CONFIG_KEYS.thermalNormalCyclicScore, min: 0 },
    thermalEmergencyScore: { key: HEALTH_CONFIG_KEYS.thermalEmergencyScore, min: 0 },
    gasStatus1Floor: { key: HEALTH_CONFIG_KEYS.gasStatus1Floor, min: 0 },
    gasStatus2Ceiling: { key: HEALTH_CONFIG_KEYS.gasStatus2Ceiling, min: 0 },
    gasStatus2Floor: { key: HEALTH_CONFIG_KEYS.gasStatus2Floor, min: 0 },
    gasStatus3Ceiling: { key: HEALTH_CONFIG_KEYS.gasStatus3Ceiling, min: 0 },
    lifeAt25Pct: { key: HEALTH_CONFIG_KEYS.lifeAt25Pct, min: 0 },
    lifeAt50Pct: { key: HEALTH_CONFIG_KEYS.lifeAt50Pct, min: 0 },
    lifeAt75Pct: { key: HEALTH_CONFIG_KEYS.lifeAt75Pct, min: 0 },
    pdNormalRatio: { key: HEALTH_CONFIG_KEYS.pdNormalRatio, min: 1 },
    pdRatio2Score: { key: HEALTH_CONFIG_KEYS.pdRatio2Score, min: 0 },
    pdRatio5Score: { key: HEALTH_CONFIG_KEYS.pdRatio5Score, min: 0 },
    pdRatio10Score: { key: HEALTH_CONFIG_KEYS.pdRatio10Score, min: 0 },
    pdRatioZeroThreshold: {
      key: HEALTH_CONFIG_KEYS.pdRatioZeroThreshold,
      min: 10,
      exclusiveMin: true,
    },
  });
  if (!r.ok) return r;

  const v = r.value;
  const weightSum = v.weightGas + v.weightThermal + v.weightLife + v.weightPd;
  if (!(weightSum > 0)) {
    throw new ValidationError('Health weights must sum to a positive number', { weightSum });
  }

  const c2h2Param = cfg.params[dgaTableKey(2, 'C2H2')];
  let c2h2LimitPpm: number | null = null;
  if (c2h2Param !== undefined && !isUnavailable(c2h2Param)) {
    if (
      typeof c2h2Param.value !== 'number' ||
      !Number.isFinite(c2h2Param.value) ||
      c2h2Param.value <= 0
    ) {
      throw new ValidationError('dga.table2.C2H2 must be a positive finite number when available');
    }
    c2h2LimitPpm = c2h2Param.value;
  }

  return {
    ok: true,
    flags: [],
    value: { ...v, c2h2LimitPpm },
  };
}

/** Unwraps health params or throws `UnavailableParameterError`. */
export function requireHealthParams(cfg: AssetConfig): HealthParams {
  return requireResolved(resolveHealthParams(cfg), 'health model');
}

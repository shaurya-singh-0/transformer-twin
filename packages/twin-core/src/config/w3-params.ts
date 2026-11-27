/**
 * Configuration parameters for PD, Health Index (ADR-8), and Forecasts (spec 5.2, 6, 8).
 *
 * Every parameter carries `{ value, unit?, source, tag }` per build plan principle 5.
 * Spec blanks (such as fixed in-service PD limits in spec 5.2) are stored as
 * `unavailable` (`value: null`) rather than guessed.
 */
import type { ConfigParam } from '@twin/shared';
import { ours, verified } from './params';

const S52 = 'physics-spec.md 5.2';
const S61 = 'physics-spec.md 6.1 [S32]';
const S63 = 'physics-spec.md 6.3';
const S26 = 'physics-spec.md 2.6 [S8]';
const S8 = 'physics-spec.md 8';

export const PD_CONFIG_KEYS = {
  siteCeilingPc: 'pd.siteCeilingPc',
  siteBaselineMultiplier: 'pd.siteBaselineMultiplier',
  baselineWindowSamples: 'pd.baselineWindowSamples',
  baselineEwmaAlpha: 'pd.baselineEwmaAlpha',
  baselineFreezeRatio: 'pd.baselineFreezeRatio',
  trendWindowSamples: 'pd.trendWindowSamples',
  trendMinSamples: 'pd.trendMinSamples',
} as const;

export const HEALTH_CONFIG_KEYS = {
  weightGas: 'health.weight.gas',
  weightThermal: 'health.weight.thermal',
  weightLife: 'health.weight.life',
  weightPd: 'health.weight.pd',
  bandVeryGoodMin: 'health.band.veryGoodMin',
  bandGoodMin: 'health.band.goodMin',
  bandFairMin: 'health.band.fairMin',
  bandPoorMin: 'health.band.poorMin',
  capSevereValue: 'health.cap.severeValue',
  capSevereHotSpotC: 'health.cap.severeHotSpotC',
  capModerateValue: 'health.cap.moderateValue',
  capModerateHotSpotC: 'health.cap.moderateHotSpotC',
  thermalCoolOffsetK: 'health.sub.thermal.coolOffsetK',
  thermalContScore: 'health.sub.thermal.contScore',
  thermalNormalCyclicScore: 'health.sub.thermal.normalCyclicScore',
  thermalEmergencyScore: 'health.sub.thermal.emergencyScore',
  gasStatus1Floor: 'health.sub.gas.status1Floor',
  gasStatus2Ceiling: 'health.sub.gas.status2Ceiling',
  gasStatus2Floor: 'health.sub.gas.status2Floor',
  gasStatus3Ceiling: 'health.sub.gas.status3Ceiling',
  lifeAt25Pct: 'health.sub.life.at25Pct',
  lifeAt50Pct: 'health.sub.life.at50Pct',
  lifeAt75Pct: 'health.sub.life.at75Pct',
  pdNormalRatio: 'health.sub.pd.normalRatio',
  pdRatio2Score: 'health.sub.pd.ratio2Score',
  pdRatio5Score: 'health.sub.pd.ratio5Score',
  pdRatio10Score: 'health.sub.pd.ratio10Score',
  pdRatioZeroThreshold: 'health.sub.pd.zeroRatio',
} as const;

export const FORECAST_CONFIG_KEYS = {
  whatIfStepMin: 'forecast.whatIfStepMin',
  headroomMaxLoadK: 'forecast.headroomMaxLoadK',
  headroomIterations: 'forecast.headroomIterations',
  healthTrendWindowSamples: 'forecast.healthTrendWindowSamples',
  healthTrendMinSamples: 'forecast.healthTrendMinSamples',
  gasBandSigma: 'forecast.gasBandSigma',
} as const;

/** Partial discharge, health index (ADR-8), and forecast parameters with provenance. */
export function w3ConfigParams(): Record<string, ConfigParam> {
  return {
    // --- PD (spec 5.2; fixed pC limits omitted/site-specific) ---
    [PD_CONFIG_KEYS.baselineWindowSamples]: ours(
      12,
      `${S52}: initial baseline window (12 samples = 1 h at 5-min ticks) for unit-relative PD baseline`,
    ),
    [PD_CONFIG_KEYS.baselineEwmaAlpha]: ours(
      0.05,
      `${S52}: slow EWMA rate for quiet-period PD baseline tracking`,
    ),
    [PD_CONFIG_KEYS.baselineFreezeRatio]: ours(
      2.0,
      `${S52}: freeze baseline updates when qPc >= 2x baseline so bursts do not pull up the baseline`,
    ),
    [PD_CONFIG_KEYS.trendWindowSamples]: ours(
      36,
      `${S52}: trailing sample window for PD activity trend OLS regression`,
    ),
    [PD_CONFIG_KEYS.trendMinSamples]: ours(
      6,
      `${S52}: minimum PD samples before reporting activity slope`,
    ),

    // --- Health weights, bands, caps (spec 6.1, 6.3, ADR-8) ---
    [HEALTH_CONFIG_KEYS.weightGas]: ours(0.4, `${S63}: candidate weight for gas analysis`),
    [HEALTH_CONFIG_KEYS.weightThermal]: ours(
      0.2,
      `${S63}: candidate weight for hot-spot temperature`,
    ),
    [HEALTH_CONFIG_KEYS.weightLife]: ours(
      0.2,
      `${S63}: candidate weight for insulation life consumed`,
    ),
    [HEALTH_CONFIG_KEYS.weightPd]: ours(0.2, `${S63}: candidate weight for partial discharge`),

    [HEALTH_CONFIG_KEYS.bandVeryGoodMin]: verified(85, `${S61}: 85 to 100 very good`),
    [HEALTH_CONFIG_KEYS.bandGoodMin]: verified(70, `${S61}: 70 to 85 good`),
    [HEALTH_CONFIG_KEYS.bandFairMin]: verified(50, `${S61}: 50 to 70 fair`),
    [HEALTH_CONFIG_KEYS.bandPoorMin]: verified(30, `${S61}: 30 to 50 poor; 0 to 30 very poor`),

    [HEALTH_CONFIG_KEYS.capSevereValue]: ours(
      25,
      `${S63}: hard cap for Duval D2 + rising C2H2, hot-spot > 140 C, or C2H2 at/above limit`,
    ),
    [HEALTH_CONFIG_KEYS.capSevereHotSpotC]: verified(
      140,
      `${S26}, ${S63}: long-term emergency hot-spot limit`,
      'C',
    ),
    [HEALTH_CONFIG_KEYS.capModerateValue]: ours(
      45,
      `${S63}: hard cap for Duval T3/D1 above Status 2 or hot-spot > 120 C`,
    ),
    [HEALTH_CONFIG_KEYS.capModerateHotSpotC]: verified(
      120,
      `${S26}, ${S63}: normal cyclic hot-spot limit`,
      'C',
    ),

    // --- Health sub-score anchors (ADR-8, all ours) ---
    [HEALTH_CONFIG_KEYS.thermalCoolOffsetK]: ours(
      40,
      'ADR-8: hot-spot at (continuous limit - 40 K) scores 100',
      'K',
    ),
    [HEALTH_CONFIG_KEYS.thermalContScore]: ours(
      85,
      'ADR-8: hot-spot at continuous limit (110 C TUP / 98 C NORMAL) maps to 85 (very_good boundary)',
    ),
    [HEALTH_CONFIG_KEYS.thermalNormalCyclicScore]: ours(
      55,
      'ADR-8: hot-spot at normal cyclic limit (120 C) maps to 55 (fair)',
    ),
    [HEALTH_CONFIG_KEYS.thermalEmergencyScore]: ours(
      25,
      'ADR-8: hot-spot at long-term emergency limit (140 C) maps to 25 (very_poor)',
    ),

    [HEALTH_CONFIG_KEYS.gasStatus1Floor]: ours(
      80,
      'ADR-8: DGA Status 1 maps linearly from 100 (0 ppm) to 80 (at Table 1 boundary)',
    ),
    [HEALTH_CONFIG_KEYS.gasStatus2Ceiling]: ours(65, 'ADR-8: DGA Status 2 ceiling (fair)'),
    [HEALTH_CONFIG_KEYS.gasStatus2Floor]: ours(
      45,
      'ADR-8: DGA Status 2 floor at Table 2 boundary (poor boundary)',
    ),
    [HEALTH_CONFIG_KEYS.gasStatus3Ceiling]: ours(
      35,
      'ADR-8: DGA Status 3 ceiling, falling to 0 at 2x Table 2',
    ),

    [HEALTH_CONFIG_KEYS.lifeAt25Pct]: ours(85, 'ADR-8: life sub-score at 25% LOL'),
    [HEALTH_CONFIG_KEYS.lifeAt50Pct]: ours(65, 'ADR-8: life sub-score at 50% LOL'),
    [HEALTH_CONFIG_KEYS.lifeAt75Pct]: ours(40, 'ADR-8: life sub-score at 75% LOL'),

    [HEALTH_CONFIG_KEYS.pdNormalRatio]: ours(
      1.2,
      'ADR-8: PD baselineRatio <= 1.2 scores 100 (normal measurement scatter)',
    ),
    [HEALTH_CONFIG_KEYS.pdRatio2Score]: ours(80, 'ADR-8: PD sub-score at 2x baseline'),
    [HEALTH_CONFIG_KEYS.pdRatio5Score]: ours(50, 'ADR-8: PD sub-score at 5x baseline'),
    [HEALTH_CONFIG_KEYS.pdRatio10Score]: ours(20, 'ADR-8: PD sub-score at 10x baseline'),
    [HEALTH_CONFIG_KEYS.pdRatioZeroThreshold]: ours(20, 'ADR-8: PD baselineRatio >= 20x scores 0'),

    // --- Forecasts (spec 8) ---
    [FORECAST_CONFIG_KEYS.whatIfStepMin]: ours(
      5,
      `${S8}: trace sampling step for what-if thermal roll-forward`,
      'min',
    ),
    [FORECAST_CONFIG_KEYS.headroomMaxLoadK]: ours(
      3.0,
      `${S8}: upper bound for loading headroom bisection`,
    ),
    [FORECAST_CONFIG_KEYS.headroomIterations]: ours(
      40,
      `${S8}: bisection iterations for loading headroom`,
    ),
    [FORECAST_CONFIG_KEYS.healthTrendWindowSamples]: ours(
      36,
      `${S8}: trailing sample window for health index linear regression`,
    ),
    [FORECAST_CONFIG_KEYS.healthTrendMinSamples]: ours(
      6,
      `${S8}: minimum health samples before reporting health trend`,
    ),
    [FORECAST_CONFIG_KEYS.gasBandSigma]: ours(
      1.0,
      `${S8}: regression slope standard-error multiplier for gas time-to-limit band`,
    ),
  };
}

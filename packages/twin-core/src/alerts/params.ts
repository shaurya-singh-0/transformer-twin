/**
 * Alert engine parameter resolution from `AssetConfig` (physics-spec.md section 7, ADR-9).
 */
import { type AssetConfig, ValidationError } from '@twin/shared';
import { ALERT_CONFIG_KEYS, requireResolved, type Resolved, resolveNumbers } from '../config';
import { resolveLoadingLimits } from '../thermal/limits';

export interface AlertParams {
  ewmaWindowN: number;
  ewmaAlpha: number;
  hysteresisDelta: number;
  warningOnDelayTicks: number;
  criticalOnDelayTicks: number;
  offDelayTicks: number;
  hotSpotContinuousC: number;
  hotSpotNormalCyclicC: number;
  hotSpotEmergencyC: number;
  residualTopOilWarningK: number;
  c2h2MinPpm: number;
  c2h2MinRatePerYear: number;
  pdBaselineRatioThreshold: number;
  healthWarningBelow: number;
  healthCriticalBelow: number;
  kpiFloodPer10Min: number;
  kpiChatterWindowMin: number;
  kpiChatterMinRepeats: number;
  kpiStaleHours: number;
}

/**
 * Resolves alert thresholds, EWMA/hysteresis/on-delay parameters, and KPI targets
 * from `AssetConfig`. Reuses `limits.*` from `resolveLoadingLimits`.
 */
export function resolveAlertParams(cfg: AssetConfig): Resolved<AlertParams> {
  const limitsRes = resolveLoadingLimits(cfg);
  if (!limitsRes.ok) return limitsRes;

  const numRes = resolveNumbers(cfg, {
    ewmaWindowN: { key: ALERT_CONFIG_KEYS.ewmaWindowN, min: 1 },
    hysteresisDelta: { key: ALERT_CONFIG_KEYS.hysteresisDelta, min: 0, exclusiveMin: true },
    warningOnDelayTicks: { key: ALERT_CONFIG_KEYS.warningOnDelayTicks, min: 1 },
    criticalOnDelayTicks: { key: ALERT_CONFIG_KEYS.criticalOnDelayTicks, min: 1 },
    offDelayTicks: { key: ALERT_CONFIG_KEYS.offDelayTicks, min: 1 },
    residualTopOilWarningK: {
      key: ALERT_CONFIG_KEYS.residualTopOilWarningK,
      min: 0,
      exclusiveMin: true,
    },
    c2h2MinPpm: { key: ALERT_CONFIG_KEYS.c2h2MinPpm, min: 0 },
    c2h2MinRatePerYear: { key: ALERT_CONFIG_KEYS.c2h2MinRatePerYear, min: 0, exclusiveMin: true },
    pdBaselineRatioThreshold: {
      key: ALERT_CONFIG_KEYS.pdBaselineRatioThreshold,
      min: 1,
      exclusiveMin: true,
    },
    healthWarningBelow: { key: ALERT_CONFIG_KEYS.healthWarningBelow, min: 0, exclusiveMin: true },
    healthCriticalBelow: { key: ALERT_CONFIG_KEYS.healthCriticalBelow, min: 0, exclusiveMin: true },
    kpiFloodPer10Min: { key: ALERT_CONFIG_KEYS.kpiFloodPer10Min, min: 1 },
    kpiChatterWindowMin: { key: ALERT_CONFIG_KEYS.kpiChatterWindowMin, min: 1 },
    kpiChatterMinRepeats: { key: ALERT_CONFIG_KEYS.kpiChatterMinRepeats, min: 2 },
    kpiStaleHours: { key: ALERT_CONFIG_KEYS.kpiStaleHours, min: 1 },
  });
  if (!numRes.ok) return numRes;

  const v = numRes.value;
  if (
    !Number.isInteger(v.ewmaWindowN) ||
    !Number.isInteger(v.warningOnDelayTicks) ||
    !Number.isInteger(v.criticalOnDelayTicks) ||
    !Number.isInteger(v.offDelayTicks) ||
    !Number.isInteger(v.kpiFloodPer10Min) ||
    !Number.isInteger(v.kpiChatterMinRepeats)
  ) {
    throw new ValidationError('Alert window, delay, flood, and repeat counts must be integers', v);
  }
  if (v.hysteresisDelta >= 1) {
    throw new ValidationError('alerts.hysteresis.delta must be in (0, 1)', {
      hysteresisDelta: v.hysteresisDelta,
    });
  }
  if (v.healthCriticalBelow >= v.healthWarningBelow || v.healthWarningBelow > 100) {
    throw new ValidationError(
      'Alert health thresholds must satisfy 0 < criticalBelow < warningBelow <= 100',
      {
        healthCriticalBelow: v.healthCriticalBelow,
        healthWarningBelow: v.healthWarningBelow,
      },
    );
  }

  return {
    ok: true,
    flags: [],
    value: {
      ...v,
      ewmaAlpha: 2 / (v.ewmaWindowN + 1),
      hotSpotContinuousC: limitsRes.value.continuous.hotSpotC,
      hotSpotNormalCyclicC: limitsRes.value.normalCyclic.hotSpotC,
      hotSpotEmergencyC: limitsRes.value.longTermEmergency.hotSpotC,
    },
  };
}

/** Unwraps alert parameters, throwing `UnavailableParameterError` if required parameters are missing. */
export function requireAlertParams(cfg: AssetConfig): AlertParams {
  return requireResolved(resolveAlertParams(cfg), 'alert engine');
}

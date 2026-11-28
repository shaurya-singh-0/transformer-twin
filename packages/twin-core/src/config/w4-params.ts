/**
 * Configuration parameters for the alert engine (physics-spec.md section 7, ADR-9).
 *
 * Every parameter carries `{ value, unit?, source, tag }` per build plan principle 5.
 * Thermal hot-spot limits reuse `limits.*` from `demo-asset.ts`.
 */
import type { ConfigParam } from '@twin/shared';
import { ours, verified } from './params';

const S71 = 'physics-spec.md 7.1';
const S72 = 'physics-spec.md 7.2 [S33, S34]';
const S73 = 'physics-spec.md 7.3';
const S52 = 'physics-spec.md 5.2';
const ADR9 = 'docs/adr/0009-residual-alert-threshold.md';

export const ALERT_CONFIG_KEYS = {
  ewmaWindowN: 'alerts.ewma.windowN',
  hysteresisDelta: 'alerts.hysteresis.delta',
  warningOnDelayTicks: 'alerts.onDelay.warningTicks',
  criticalOnDelayTicks: 'alerts.onDelay.criticalTicks',
  offDelayTicks: 'alerts.offDelay.ticks',
  residualTopOilWarningK: 'alerts.residual.topOilWarningK',
  c2h2MinPpm: 'alerts.c2h2.minPpm',
  c2h2MinRatePerYear: 'alerts.c2h2.minRatePerYear',
  pdBaselineRatioThreshold: 'alerts.pd.baselineRatioThreshold',
  healthWarningBelow: 'alerts.health.warningBelow',
  healthCriticalBelow: 'alerts.health.criticalBelow',
  kpiFloodPer10Min: 'alerts.kpi.floodPer10Min',
  kpiChatterWindowMin: 'alerts.kpi.chatterWindowMin',
  kpiChatterMinRepeats: 'alerts.kpi.chatterMinRepeats',
  kpiStaleHours: 'alerts.kpi.staleHours',
} as const;

/** Alert engine smoothing, hysteresis, rule thresholds, ADR-9 residual, and KPI parameters. */
export function w4ConfigParams(): Record<string, ConfigParam> {
  return {
    [ALERT_CONFIG_KEYS.ewmaWindowN]: ours(
      3,
      `${S71}: EWMA smoothing window N=3 (alpha = 2/(N+1) = 0.50) to damp single-tick noise while preserving rapid response`,
    ),
    [ALERT_CONFIG_KEYS.hysteresisDelta]: ours(
      0.05,
      `${S71}: hysteresis deadband fraction delta=0.05 (spec range 0.05 to 0.10) to prevent threshold chatter`,
    ),
    [ALERT_CONFIG_KEYS.warningOnDelayTicks]: ours(
      3,
      `${S71}: N_on=3 consecutive samples in violation before latching info/warning rules (15 min at 5-min ticks)`,
    ),
    [ALERT_CONFIG_KEYS.criticalOnDelayTicks]: ours(
      2,
      `${S71}, ADR-7: N_on=2 consecutive samples for critical rules (suppresses 0.010% single-tick DGA noise while reacting within 2 ticks)`,
    ),
    [ALERT_CONFIG_KEYS.offDelayTicks]: ours(
      2,
      `${S71}: N_off=2 consecutive samples inside hysteresis recovery zone before clearing`,
    ),
    [ALERT_CONFIG_KEYS.residualTopOilWarningK]: ours(
      8.0,
      `${ADR9}: measured minus modelled top-oil residual >= 8.0 K triggers cooling-degradation warning (above normal <= 5 K plant-model mismatch)`,
      'K',
    ),
    [ALERT_CONFIG_KEYS.c2h2MinPpm]: ours(
      1.5,
      `${S73}: minimum smoothed C2H2 concentration before rising-acetylene alert triggers (above 1.0 ppm quantization floor and Table 1 = 1 ppm)`,
      'ppm',
    ),
    [ALERT_CONFIG_KEYS.c2h2MinRatePerYear]: ours(
      50,
      `${S73}: minimum EWMA/OLS C2H2 rise rate for rising-acetylene critical alert`,
      'ppm/year',
    ),
    [ALERT_CONFIG_KEYS.pdBaselineRatioThreshold]: ours(
      2.0,
      `${S52}, ${S73}: PD baselineRatio >= 2.0x and rising (aligned with pd.baselineFreezeRatio)`,
      'x',
    ),
    [ALERT_CONFIG_KEYS.healthWarningBelow]: ours(
      60,
      `${S73}: Health Index below 60 triggers warning alert`,
    ),
    [ALERT_CONFIG_KEYS.healthCriticalBelow]: ours(
      40,
      `${S73}: Health Index below 40 triggers critical alert`,
    ),
    [ALERT_CONFIG_KEYS.kpiFloodPer10Min]: verified(
      10,
      `${S72}: alarm flood defined as more than 10 alarms in 10 minutes`,
    ),
    [ALERT_CONFIG_KEYS.kpiChatterWindowMin]: ours(
      60,
      `${S72}: trailing 60-min (12-tick) window adapting ISA-18.2's 1-min chattering check to 5-min online ticks`,
      'min',
    ),
    [ALERT_CONFIG_KEYS.kpiChatterMinRepeats]: ours(
      3,
      `${S72}: >= 3 raises of the same rule within chatterWindowMin (60 min) counts as chattering, adapted from ISA-18.2's >= 3 alarms/min convention for 5-min ticks`,
    ),
    [ALERT_CONFIG_KEYS.kpiStaleHours]: verified(
      24,
      `${S72}: stale alarms defined as open longer than 24 h (target fewer than 5)`,
      'h',
    ),
  };
}

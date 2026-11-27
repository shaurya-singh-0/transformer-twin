/**
 * Simulator plant perturbation and sensor-effect configuration.
 *
 * Build plan principle 5 & 6:
 * - Plant is not the twin: plant thermal parameters are slightly perturbed from
 *   the twin's `AssetConfig` so the twin observes a realistic model-vs-measured
 *   top-oil residual.
 * - Every sensor noise, resolution, dropout, and stale-value assumption here is
 *   explicitly tagged `ours` with rationale (physics-spec.md 4.2, 5.2, W5).
 */
import type { GasKey, SourceTag } from '@twin/shared';

export interface SimAssumption<T> {
  value: T;
  unit?: string;
  source: string;
  tag: SourceTag;
}

function oursAssumption<T>(value: T, source: string, unit?: string): SimAssumption<T> {
  return unit === undefined ? { value, source, tag: 'ours' } : { value, unit, source, tag: 'ours' };
}

export interface PlantPerturbationConfig {
  /** Max fractional perturbation (+/-) applied per seed to plant `dthetaOrK`. */
  dthetaOrSpreadFrac: SimAssumption<number>;
  /** Max fractional perturbation (+/-) applied per seed to plant `tauOMin`. */
  tauOSpreadFrac: SimAssumption<number>;
  /** Max fractional perturbation (+/-) applied per seed to plant `dthetaHrK`. */
  dthetaHrSpreadFrac: SimAssumption<number>;
  /** Cooling-failure multiplier on `dthetaOrK` (ONAF degraded cooling). */
  coolingFailureDthetaOrMult: SimAssumption<number>;
  /** Cooling-failure multiplier on `tauOMin` (slower oil cooling time constant). */
  coolingFailureTauOMult: SimAssumption<number>;
}

export interface SensorEffectsConfig {
  /** Top-oil RTD measurement Gaussian noise standard deviation (C). */
  topOilNoiseStdC: SimAssumption<number>;
  /** Top-oil sensor resolution (C). */
  topOilResolutionC: SimAssumption<number>;
  /** Ambient thermometer Gaussian noise std (C). */
  ambientNoiseStdC: SimAssumption<number>;
  /** Ambient thermometer resolution (C). */
  ambientResolutionC: SimAssumption<number>;
  /** Load CT/transducer noise std (per unit). */
  loadNoiseStdK: SimAssumption<number>;
  /** Load transducer resolution (per unit). */
  loadResolutionK: SimAssumption<number>;
  /**
   * Relative DGA monitor Gaussian uncertainty (fraction of true ppm).
   * Spec 4.2 notes IEC 60599 ~15% uncertainty well above detection limit;
   * 10% represents a modern online DGA monitor (ours).
   */
  dgaRelNoiseStd: SimAssumption<number>;
  /** DGA minimum additive floor noise (ppm) near detection limit. */
  dgaFloorNoisePpm: SimAssumption<number>;
  /** DGA readout resolution (ppm). */
  dgaResolutionPpm: SimAssumption<number>;
  /** C2H2 quantization floor (ppm) to prevent sub-ppm "any increase" noise. */
  c2h2MinResolutionPpm: SimAssumption<number>;
  /** PD apparent-charge relative noise std (fraction). */
  pdRelNoiseStd: SimAssumption<number>;
  /** PD readout resolution (pC and Hz). */
  pdResolution: SimAssumption<number>;
  /** Initial warmup ticks before sensor dropouts/stale faults are injected. */
  dropoutWarmupTicks: SimAssumption<number>;
  /** Per-tick probability of top-oil sensor dropout (`null`). */
  topOilDropoutProb: SimAssumption<number>;
  /** Per-tick probability of stale (held) top-oil sample. */
  topOilStaleProb: SimAssumption<number>;
  /** Per-tick probability of PD sensor dropout (`null`). */
  pdDropoutProb: SimAssumption<number>;
  /** Per-tick probability of stale (held) PD sample. */
  pdStaleProb: SimAssumption<number>;
  /** Per-tick probability that a non-critical background gas is unsampled (`undefined`). */
  backgroundGasOmitProb: SimAssumption<number>;
}

export const PLANT_PERTURBATION_CONFIG: PlantPerturbationConfig = {
  dthetaOrSpreadFrac: oursAssumption(
    0.05,
    'Build plan principle 6 / ADR-9: +/-5% plant top-oil rise mismatch vs twin',
  ),
  tauOSpreadFrac: oursAssumption(
    0.08,
    'Build plan principle 6 / ADR-9: +/-8% plant oil time-constant mismatch vs twin',
  ),
  dthetaHrSpreadFrac: oursAssumption(
    0.03,
    'Build plan principle 6: +/-3% plant winding gradient mismatch vs twin',
  ),
  coolingFailureDthetaOrMult: oursAssumption(
    1.45,
    'ADR-9 / AT5: +45% top-oil rise under degraded ONAF fan/pump cooling',
    'x',
  ),
  coolingFailureTauOMult: oursAssumption(
    1.45,
    'ADR-9 / AT5: +45% oil thermal time constant under degraded cooling',
    'x',
  ),
};

export const SENSOR_EFFECTS_CONFIG: SensorEffectsConfig = {
  topOilNoiseStdC: oursAssumption(0.8, 'ADR-9 sweep: top-oil RTD Gaussian noise std', 'C'),
  topOilResolutionC: oursAssumption(0.1, 'Online RTD quantization step', 'C'),
  ambientNoiseStdC: oursAssumption(0.3, 'Outdoor ambient sensor Gaussian noise std', 'C'),
  ambientResolutionC: oursAssumption(0.1, 'Outdoor ambient sensor resolution', 'C'),
  loadNoiseStdK: oursAssumption(0.01, 'CT load per-unit measurement noise std', 'pu'),
  loadResolutionK: oursAssumption(0.001, 'CT load per-unit quantization step', 'pu'),
  dgaRelNoiseStd: oursAssumption(
    0.1,
    'physics-spec.md 4.2 (~15% IEC 60599 uncertainty); 10% online monitor noise',
  ),
  dgaFloorNoisePpm: oursAssumption(0.15, 'Online DGA detection-limit additive noise std', 'ppm'),
  dgaResolutionPpm: oursAssumption(0.1, 'Online DGA readout resolution', 'ppm'),
  c2h2MinResolutionPpm: oursAssumption(
    1.0,
    'C2H2 quantization floor to prevent "any increase" noise',
    'ppm',
  ),
  pdRelNoiseStd: oursAssumption(
    0.08,
    'physics-spec.md 5.2 / W4 AT1: 8% PD scatter around baseline',
  ),
  pdResolution: oursAssumption(0.1, 'PD readout quantization step', 'pC'),
  dropoutWarmupTicks: oursAssumption(
    12,
    'Keep first 12 ticks (1 h) free of dropouts/stale samples for clean baseline init',
    'ticks',
  ),
  topOilDropoutProb: oursAssumption(0.005, 'Occasional top-oil telemetry dropout (0.5% of ticks)'),
  topOilStaleProb: oursAssumption(0.005, 'Occasional stale top-oil sample (0.5% of ticks)'),
  pdDropoutProb: oursAssumption(0.005, 'Occasional PD telemetry dropout (0.5% of ticks)'),
  pdStaleProb: oursAssumption(0.005, 'Occasional stale PD sample (0.5% of ticks)'),
  backgroundGasOmitProb: oursAssumption(
    0.005,
    'Occasional unsampled background gas key (CO/CO2/C2H6) mimicking async monitor channels',
  ),
};

/** Healthy baseline gas concentrations (ppm), well inside C57.104-2019 Status 1. */
export const BASELINE_GAS_PPM: Record<GasKey, number> = {
  H2: 12,
  CH4: 8,
  C2H6: 6,
  C2H4: 3,
  C2H2: 0,
  CO: 150,
  CO2: 1200,
};

/** Normal baseline PD activity (ours; unit-relative baseline per physics-spec.md 5.2). */
export const BASELINE_PD = {
  qPc: 35,
  rateHz: 12,
} as const;

/**
 * Partial discharge baseline tracking and activity trend (physics-spec.md section 5).
 *
 * Spec 5.2: no standardised in-service pC alarm limit; alert on rise above the unit's
 * own baseline, sustained activity, and rate of increase.
 */
import { MINUTES_PER_HOUR, type Reading, type TwinOutput, ValidationError } from '@twin/shared';
import { fitLinearTrend } from '../math/linear';
import type { PdParams } from './params';

export interface PdSample {
  elapsedMin: number;
  qPc: number;
  rateHz?: number;
}

/** JSON-safe PD state carried between ticks in `TwinSnapshot`. */
export interface PdState {
  elapsedMin: number;
  baselineQPc: number | null;
  initialSamples: number[];
  samples: PdSample[];
  consecutiveElevated: number;
}

export interface PdDiagnostics {
  baselineQPc: number | null;
  /** OLS activity slope in pC/hour over the trailing window (`null` until enough samples). */
  activitySlopePerHour: number | null;
  pulseRateHz: number | null;
  sustainedElevatedCount: number;
}

export interface PdStepResult {
  state: PdState;
  pd: TwinOutput['pd'];
  flags: string[];
  diagnostics: PdDiagnostics;
}

/** Initial empty PD state before any sample is received. */
export function createPdState(): PdState {
  return {
    elapsedMin: 0,
    baselineQPc: null,
    initialSamples: [],
    samples: [],
    consecutiveElevated: 0,
  };
}

/**
 * Advances partial discharge tracking by `dtMin` minutes.
 *
 * - Establishes the unit's own baseline from the initial quiet samples (mean of up to
 *   `baselineWindowSamples`) and updates it slowly via EWMA when `qPc < freezeRatio * baseline`.
 * - Bursts (`qPc >= freezeRatio * baseline`) freeze baseline adaptation so elevated PD does not
 *   normalize itself.
 * - Missing PD (`null`) returns `qPc: null, baselineRatio: null` with flag `pd.sample.missing`.
 *
 * Spec: physics-spec.md 5.2. Tag: ours (tracking method; spec leaves limits site-specific).
 */
export function stepPd(
  params: PdParams,
  state: PdState,
  readingPd: Reading['pd'],
  dtMin: number,
): PdStepResult {
  if (!(dtMin > 0) || !Number.isFinite(dtMin)) {
    throw new RangeError(`dtMin must be a finite number > 0, got ${dtMin}`);
  }

  const nextElapsedMin = state.elapsedMin + dtMin;

  if (readingPd === null) {
    return {
      state: {
        elapsedMin: nextElapsedMin,
        baselineQPc: state.baselineQPc,
        initialSamples: [...state.initialSamples],
        samples: [...state.samples],
        consecutiveElevated: state.consecutiveElevated,
      },
      pd: { qPc: null, baselineRatio: null },
      flags: ['pd.sample.missing'],
      diagnostics: {
        baselineQPc: state.baselineQPc,
        activitySlopePerHour: null,
        pulseRateHz: null,
        sustainedElevatedCount: state.consecutiveElevated,
      },
    };
  }

  const { qPc, rateHz } = readingPd;
  if (!Number.isFinite(qPc) || qPc < 0) {
    throw new ValidationError(`PD charge qPc must be a finite number >= 0, got ${qPc}`, { qPc });
  }
  if (rateHz !== undefined && (!Number.isFinite(rateHz) || rateHz < 0)) {
    throw new ValidationError(`PD pulse rateHz must be a finite number >= 0, got ${rateHz}`, {
      rateHz,
    });
  }

  const flags: string[] = [];
  let baselineQPc = state.baselineQPc;
  const initialSamples = [...state.initialSamples];

  if (baselineQPc === null) {
    baselineQPc = qPc;
    initialSamples.push(qPc);
  } else if (
    initialSamples.length < params.baselineWindowSamples &&
    (baselineQPc === 0 || qPc < params.baselineFreezeRatio * baselineQPc)
  ) {
    initialSamples.push(qPc);
    const sum = initialSamples.reduce((acc, v) => acc + v, 0);
    baselineQPc = sum / initialSamples.length;
  } else if (baselineQPc > 0 && qPc < params.baselineFreezeRatio * baselineQPc) {
    baselineQPc = params.baselineEwmaAlpha * qPc + (1 - params.baselineEwmaAlpha) * baselineQPc;
  }

  let baselineRatio: number | null;
  if (baselineQPc > 0) {
    baselineRatio = qPc / baselineQPc;
  } else if (qPc === 0) {
    baselineRatio = 1;
  } else {
    baselineRatio = null;
    flags.push('pd.baseline.zero');
  }

  const consecutiveElevated =
    baselineRatio !== null && baselineRatio >= params.baselineFreezeRatio
      ? state.consecutiveElevated + 1
      : 0;

  const entry: PdSample =
    rateHz === undefined
      ? { elapsedMin: nextElapsedMin, qPc }
      : { elapsedMin: nextElapsedMin, qPc, rateHz };
  const appended = [...state.samples, entry];
  const samples =
    appended.length > params.trendWindowSamples
      ? appended.slice(appended.length - params.trendWindowSamples)
      : appended;

  const trend = fitLinearTrend(
    samples.map((s) => ({ elapsedMin: s.elapsedMin, value: s.qPc })),
    params.trendMinSamples,
    MINUTES_PER_HOUR,
  );

  return {
    state: {
      elapsedMin: nextElapsedMin,
      baselineQPc,
      initialSamples,
      samples,
      consecutiveElevated,
    },
    pd: { qPc, baselineRatio },
    flags,
    diagnostics: {
      baselineQPc,
      activitySlopePerHour: trend === null ? null : trend.slopePerUnit,
      pulseRateHz: rateHz ?? null,
      sustainedElevatedCount: consecutiveElevated,
    },
  };
}

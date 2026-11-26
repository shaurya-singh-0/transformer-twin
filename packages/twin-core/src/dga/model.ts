/**
 * Stateful DGA step coordinator combining C57.104-2019 status, TDCG,
 * Duval Triangle 1, IEC 60599 ratios, and online rate regression (ADR-7).
 */
import {
  type DgaStatus,
  GAS_KEYS,
  type GasKey,
  type TwinOutput,
  ValidationError,
} from '@twin/shared';
import { classifyDuvalTriangle1, type DuvalClassification } from './duval';
import { classifyIec60599, type IecCase, type IecRatios } from './iec';
import type { DgaParams } from './params';
import { type GasRateRegression, type GasSample, regressGasRate } from './rate';
import { evaluateGasStatus, type GasStatusResult } from './status';
import { computeTdcg } from './tdcg';

export interface DgaGasHistory {
  lastPpm: number;
  prevPpm: number | null;
  samples: GasSample[];
}

/** JSON-safe DGA state carried between ticks in `TwinSnapshot`. */
export interface DgaState {
  elapsedMin: number;
  history: Partial<Record<GasKey, DgaGasHistory>>;
}

export interface DgaStepDiagnostics {
  /** Un-gated Duval Triangle 1 classification and percentages for plotting / explain. */
  duvalClassification: DuvalClassification | null;
  iecRatios: IecRatios;
  /** Un-gated IEC 60599 matches for explain / diagnostics. */
  rawIecCases: IecCase[];
  perGasRegressions: Partial<Record<GasKey, GasRateRegression | null>>;
  perGasStatusDetails: Partial<Record<GasKey, GasStatusResult>>;
}

export interface DgaStepResult {
  state: DgaState;
  dga: TwinOutput['dga'];
  flags: string[];
  diagnostics: DgaStepDiagnostics;
}

/** Initial empty DGA state (no samples seen yet). */
export function createDgaState(): DgaState {
  return { elapsedMin: 0, history: {} };
}

/**
 * Advances the DGA subsystem by `dtMin` simulated minutes using `readingGas`.
 *
 * - Numeric gas keys record a new sample at the new simulated timestamp and
 *   update the trailing window of length `params.rateWindowSamples`.
 * - Missing (`undefined`) keys are not sampled this tick; the last known value
 *   is held without adding a duplicate regression sample.
 * - Explicit `null` keys flag `<gas>.dropout` while holding any prior value.
 * - When `overallStatus === 1` (gases normal), `dga.duval` is `null` and
 *   `dga.iecCases` is `[]` (physics-spec.md 4.3: fault classifiers are only
 *   meaningful when gases are above normal levels); raw diagnostics stay available
 *   in `diagnostics`.
 */
export function stepDga(
  params: DgaParams,
  state: DgaState,
  readingGas: Partial<Record<GasKey, number | null>>,
  dtMin: number,
): DgaStepResult {
  if (!(dtMin > 0) || !Number.isFinite(dtMin)) {
    throw new RangeError(`dtMin must be a finite number > 0, got ${dtMin}`);
  }

  const nextElapsedMin = state.elapsedMin + dtMin;
  const nextHistory: Partial<Record<GasKey, DgaGasHistory>> = {};
  const flags: string[] = [];
  const flagSet = new Set<string>();
  const addFlag = (flag: string): void => {
    if (!flagSet.has(flag)) {
      flagSet.add(flag);
      flags.push(flag);
    }
  };

  for (const colFlag of params.columnUnavailableFlags) {
    addFlag(colFlag);
  }

  const latestPpm: Partial<Record<GasKey, number>> = {};
  const perGas: TwinOutput['dga']['perGas'] = {};
  const perGasRegressions: Partial<Record<GasKey, GasRateRegression | null>> = {};
  const perGasStatusDetails: Partial<Record<GasKey, GasStatusResult>> = {};

  let anySampled = false;
  let anyStatusNull = false;
  let worstStatus: DgaStatus = 1;

  for (const gas of GAS_KEYS) {
    const incoming = readingGas[gas];
    const prior = state.history[gas];

    let updated: DgaGasHistory | undefined;
    if (incoming === undefined) {
      if (prior !== undefined) {
        updated = {
          lastPpm: prior.lastPpm,
          prevPpm: prior.prevPpm,
          samples: [...prior.samples],
        };
      }
    } else if (incoming === null) {
      addFlag(`dga.gas.${gas}.dropout`);
      if (prior !== undefined) {
        updated = {
          lastPpm: prior.lastPpm,
          prevPpm: prior.prevPpm,
          samples: [...prior.samples],
        };
      }
    } else {
      if (typeof incoming !== 'number' || !Number.isFinite(incoming) || incoming < 0) {
        throw new ValidationError(`Gas ${gas} concentration must be a finite number >= 0`, {
          gas,
          value: incoming,
        });
      }
      const prevSamples = prior?.samples ?? [];
      const appended = [...prevSamples, { elapsedMin: nextElapsedMin, ppm: incoming }];
      const trimmed =
        appended.length > params.rateWindowSamples
          ? appended.slice(appended.length - params.rateWindowSamples)
          : appended;

      updated = {
        lastPpm: incoming,
        prevPpm: prior === undefined ? null : prior.lastPpm,
        samples: trimmed,
      };
    }

    if (updated === undefined) {
      continue;
    }

    anySampled = true;
    nextHistory[gas] = updated;
    latestPpm[gas] = updated.lastPpm;

    const rate = regressGasRate(updated.samples, params.rateMinSamples);
    perGasRegressions[gas] = rate;

    const statusDetail = evaluateGasStatus(
      updated.lastPpm,
      updated.prevPpm,
      rate,
      params.thresholds[gas],
      params.rateZScore,
    );
    perGasStatusDetails[gas] = statusDetail;

    for (const uFlag of statusDetail.unavailableFlags) {
      addFlag(uFlag);
    }

    if (statusDetail.status === null) {
      anyStatusNull = true;
    } else if (statusDetail.status > worstStatus) {
      worstStatus = statusDetail.status;
    }

    perGas[gas] = {
      ppm: updated.lastPpm,
      status: statusDetail.status,
      ratePerYear: rate === null ? null : rate.slopePerYear,
    };
  }

  if (!anySampled) {
    addFlag('dga.sample.missing');
  }

  const overallStatus: DgaStatus | null = !anySampled
    ? null
    : worstStatus === 3
      ? 3 // Worst gas wins even when another gas has a blank/unavailable cell.
      : anyStatusNull
        ? null
        : worstStatus;
  const tdcg = computeTdcg(latestPpm);
  const duvalClassification = classifyDuvalTriangle1(latestPpm.CH4, latestPpm.C2H4, latestPpm.C2H2);
  const { ratios: iecRatios, cases: rawIecCases } = classifyIec60599(latestPpm);

  // Spec 4.3: Duval and ratio fault diagnosis are only meaningful when gases are above normal levels.
  const aboveNormal = overallStatus !== 1;

  return {
    state: { elapsedMin: nextElapsedMin, history: nextHistory },
    dga: {
      overallStatus,
      perGas,
      tdcg,
      duval: aboveNormal && duvalClassification !== null ? duvalClassification.zone : null,
      iecCases: aboveNormal ? rawIecCases : [],
    },
    flags,
    diagnostics: {
      duvalClassification,
      iecRatios,
      rawIecCases,
      perGasRegressions,
      perGasStatusDetails,
    },
  };
}

/**
 * Health index calculation, sub-scores, bands, and override caps
 * (physics-spec.md section 6, ADR-8).
 */
import { clamp, GAS_KEYS, type HealthBand, type TwinOutput } from '@twin/shared';
import type { DgaParams } from '../dga/params';
import { piecewiseLinear } from '../math/linear';
import type { HealthParams } from './params';

/** JSON-safe health state for holding last valid gas/PD sub-scores across dropouts. */
export interface HealthState {
  lastGasSubScore: number | null;
  lastPdSubScore: number | null;
}

export interface HealthStepInput {
  hotSpotC: number;
  lolPct: number;
  dga: TwinOutput['dga'];
  dgaParams: DgaParams;
  c2h2DeltaPpm: number | null;
  pdBaselineRatio: number | null;
}

export interface HealthStepResult {
  state: HealthState;
  health: TwinOutput['health'];
  rawWeightedScore: number;
  flags: string[];
}

export function createHealthState(): HealthState {
  return { lastGasSubScore: null, lastPdSubScore: null };
}

/**
 * Thermal sub-score (0..100), piecewise-linear across IEC 60076-7 limits.
 * Spec: physics-spec.md 2.6, 6.3; ADR-8. Tag: ours (anchored to verified limits).
 */
export function scoreThermalSub(hotSpotC: number, p: HealthParams): number {
  const score = piecewiseLinear(hotSpotC, [
    [p.continuousHotSpotC - p.thermalCoolOffsetK, 100],
    [p.continuousHotSpotC, p.thermalContScore],
    [p.normalCyclicHotSpotC, p.thermalNormalCyclicScore],
    [p.longTermEmergencyHotSpotC, p.thermalEmergencyScore],
    [p.shortTermEmergencyHotSpotC, 0],
  ]);
  return clamp(score, 0, 100);
}

/**
 * Insulation life sub-score (0..100), piecewise-linear in `LOL%`.
 * Spec: physics-spec.md 3.3, 6.3; ADR-8. Tag: ours.
 */
export function scoreLifeSub(lolPct: number, p: HealthParams): number {
  const score = piecewiseLinear(lolPct, [
    [0, 100],
    [25, p.lifeAt25Pct],
    [50, p.lifeAt50Pct],
    [75, p.lifeAt75Pct],
    [100, 0],
  ]);
  return clamp(score, 0, 100);
}

/**
 * Partial discharge sub-score (0..100), piecewise-linear in `baselineRatio`.
 * When PD is missing (`null`), holds `fallbackScore` (or 100 before first sample).
 * Spec: physics-spec.md 5.2, 6.3; ADR-8. Tag: ours.
 */
export function scorePdSub(
  baselineRatio: number | null,
  fallbackScore: number | null,
  p: HealthParams,
): { score: number; usedFallback: boolean } {
  if (baselineRatio === null) {
    return { score: fallbackScore ?? 100, usedFallback: true };
  }
  const score = piecewiseLinear(baselineRatio, [
    [p.pdNormalRatio, 100],
    [2, p.pdRatio2Score],
    [5, p.pdRatio5Score],
    [10, p.pdRatio10Score],
    [p.pdRatioZeroThreshold, 0],
  ]);
  return { score: clamp(score, 0, 100), usedFallback: false };
}

function normalizedGasRatio(ppm: number, table1: number, table2: number): number {
  if (ppm <= 0) return 0;
  if (ppm <= table1 && table1 > 0) {
    return 0.5 * (ppm / table1);
  }
  if (ppm <= table2 && table2 > table1) {
    return 0.5 + (0.5 * (ppm - table1)) / (table2 - table1);
  }
  if (table2 > 0) {
    return 1 + (0.5 * (ppm - table2)) / table2;
  }
  return 1.5;
}

/**
 * Dissolved gas sub-score (0..100), anchored to C57.104-2019 Status 1/2/3 and
 * concentration ratios relative to Tables 1 and 2.
 * Spec: physics-spec.md 4.1, 6.3; ADR-8. Tag: ours (anchored to verified tables).
 */
export function scoreGasSub(
  dga: TwinOutput['dga'],
  dgaParams: DgaParams,
  fallbackScore: number | null,
  p: HealthParams,
): { score: number; usedFallback: boolean } {
  let maxU = 0;
  let maxResolvedStatus: 1 | 2 | 3 | null = null;
  let anyGasPresent = false;

  for (const gas of GAS_KEYS) {
    const entry = dga.perGas[gas];
    if (entry === undefined) continue;
    anyGasPresent = true;
    const thr = dgaParams.thresholds[gas];
    if (thr.ok) {
      const u = normalizedGasRatio(entry.ppm, thr.table1, thr.table2);
      if (u > maxU) maxU = u;
    }
    if (entry.status !== null && (maxResolvedStatus === null || entry.status > maxResolvedStatus)) {
      maxResolvedStatus = entry.status;
    }
  }

  const effectiveStatus = dga.overallStatus ?? maxResolvedStatus;
  if (!anyGasPresent || effectiveStatus === null) {
    return { score: fallbackScore ?? 100, usedFallback: true };
  }

  let score: number;
  if (effectiveStatus === 1) {
    score = piecewiseLinear(maxU, [
      [0, 100],
      [0.5, p.gasStatus1Floor],
    ]);
  } else if (effectiveStatus === 2) {
    score = piecewiseLinear(maxU, [
      [0, p.gasStatus2Ceiling],
      [1.0, p.gasStatus2Floor],
    ]);
  } else {
    score = piecewiseLinear(maxU, [
      [0, p.gasStatus3Ceiling],
      [2.0, 0],
    ]);
  }

  return { score: clamp(score, 0, 100), usedFallback: false };
}

/**
 * Hard override cap (physics-spec.md 6.3).
 *
 * - Cap 25: Duval `D2` with rising `C2H2`, OR `hotSpotC > 140 C`, OR `C2H2 >= Table 2 limit`.
 * - Cap 45: Duval `T3` or `D1` with `overallStatus === 3` ("above Status 2"), OR `hotSpotC > 120 C`.
 *
 * Spec: physics-spec.md 6.3, 9.2. Tag: ours (aligned to verified limits).
 */
export function evaluateHealthCap(
  input: Pick<HealthStepInput, 'hotSpotC' | 'dga' | 'c2h2DeltaPpm'>,
  p: HealthParams,
): { value: number; reason: string } | null {
  const c2h2 = input.dga.perGas.C2H2;
  const c2h2Ppm = c2h2?.ppm ?? null;
  const c2h2Rising =
    (input.c2h2DeltaPpm !== null && input.c2h2DeltaPpm > 0) ||
    (c2h2?.ratePerYear !== null && c2h2?.ratePerYear !== undefined && c2h2.ratePerYear > 0);

  if (input.hotSpotC > p.capSevereHotSpotC) {
    return {
      value: p.capSevereValue,
      reason: `Hot-spot above ${p.capSevereHotSpotC} C emergency limit caps health at ${p.capSevereValue}`,
    };
  }
  if (c2h2Ppm !== null && p.c2h2LimitPpm !== null && c2h2Ppm >= p.c2h2LimitPpm) {
    return {
      value: p.capSevereValue,
      reason: `Acetylene (C2H2 ${c2h2Ppm} ppm >= ${p.c2h2LimitPpm} ppm limit) caps health at ${p.capSevereValue}`,
    };
  }
  if (input.dga.duval === 'D2' && c2h2Rising) {
    return {
      value: p.capSevereValue,
      reason: `Duval D2 with rising C2H2 caps health at ${p.capSevereValue}`,
    };
  }

  if (input.hotSpotC > p.capModerateHotSpotC) {
    return {
      value: p.capModerateValue,
      reason: `Hot-spot above ${p.capModerateHotSpotC} C normal cyclic limit caps health at ${p.capModerateValue}`,
    };
  }
  if ((input.dga.duval === 'T3' || input.dga.duval === 'D1') && input.dga.overallStatus === 3) {
    return {
      value: p.capModerateValue,
      reason: `Duval ${input.dga.duval} at DGA Status 3 caps health at ${p.capModerateValue}`,
    };
  }

  return null;
}

/** Maps a 0..100 health score to the five bands of physics-spec.md 6.1 [S32]. Tag: verified. */
export function classifyHealthBand(score: number, p: HealthParams): HealthBand {
  if (score >= p.bandVeryGoodMin) return 'very_good';
  if (score >= p.bandGoodMin) return 'good';
  if (score >= p.bandFairMin) return 'fair';
  if (score >= p.bandPoorMin) return 'poor';
  return 'very_poor';
}

/**
 * Evaluates the weighted Health Index (spec 6.1, 6.3, ADR-8) and applies override caps.
 *
 * `HI = (w_gas * gas + w_thermal * thermal + w_life * life + w_pd * pd) / sum(w)`
 * which equals `sum(K_j * HIF_j) / sum(4 * K_j) * 100` for `HIF_j = 4 * sub_j / 100`.
 */
export function stepHealth(
  p: HealthParams,
  state: HealthState,
  input: HealthStepInput,
): HealthStepResult {
  const gasRes = scoreGasSub(input.dga, input.dgaParams, state.lastGasSubScore, p);
  const thermal = scoreThermalSub(input.hotSpotC, p);
  const life = scoreLifeSub(input.lolPct, p);
  const pdRes = scorePdSub(input.pdBaselineRatio, state.lastPdSubScore, p);

  const flags: string[] = [];
  if (gasRes.usedFallback) flags.push('health.sub.gas.fallback');
  if (pdRes.usedFallback) flags.push('health.sub.pd.fallback');

  const weightSum = p.weightGas + p.weightThermal + p.weightLife + p.weightPd;
  const rawWeightedScore = clamp(
    (p.weightGas * gasRes.score +
      p.weightThermal * thermal +
      p.weightLife * life +
      p.weightPd * pdRes.score) /
      weightSum,
    0,
    100,
  );

  const cap = evaluateHealthCap(input, p);
  const score = clamp(
    cap === null ? rawWeightedScore : Math.min(rawWeightedScore, cap.value),
    0,
    100,
  );

  return {
    state: {
      lastGasSubScore: gasRes.usedFallback ? state.lastGasSubScore : gasRes.score,
      lastPdSubScore: pdRes.usedFallback ? state.lastPdSubScore : pdRes.score,
    },
    health: {
      score,
      band: classifyHealthBand(score, p),
      sub: { gas: gasRes.score, thermal, life, pd: pdRes.score },
      cap,
    },
    rawWeightedScore,
    flags,
  };
}

/**
 * Insulation aging and remaining life (physics-spec.md section 3).
 *
 * Thermal-only estimate: moisture is not modelled (spec 3.3, optional multiplier).
 * Pure functions on JSON-safe state.
 */
import type { PaperType } from '@twin/shared';
import { MINUTES_PER_HOUR } from '@twin/shared';
import type { AgingParams } from './params';

/**
 * Aging acceleration factor for thermally upgraded paper:
 * `F_AA = exp(15000/383 - 15000/(theta_h + 273))`, equal to 1 at 110 C.
 * Spec 3.2. Tag: verified, two or more sources [S11, S12, S13].
 */
export function agingFactorTup(hotSpotC: number, p: AgingParams): number {
  const kelvin = hotSpotC + p.tupOffsetK;
  if (!(kelvin > 0)) {
    throw new RangeError(`hot-spot ${hotSpotC} C is not above absolute zero for this offset`);
  }
  return Math.exp(p.tupExpConstK / p.tupRefTempK - p.tupExpConstK / kelvin);
}

/**
 * Relative aging rate for normal paper: `V = 2^((theta_h - 98) / 6)`, equal to 1 at
 * 98 C. Spec 3.2. Tag: verified, one source [S10]; the standard's own equation
 * excerpt was not opened.
 */
export function agingFactorNormal(hotSpotC: number, p: AgingParams): number {
  return 2 ** ((hotSpotC - p.normalReferenceC) / p.normalDoublingK);
}

/** Aging factor for the asset's paper type (spec 3.1: the paper type is a configuration flag). */
export function agingFactor(paperType: PaperType, hotSpotC: number, p: AgingParams): number {
  if (!Number.isFinite(hotSpotC)) {
    throw new RangeError(`hotSpotC must be finite, got ${hotSpotC}`);
  }
  return paperType === 'TUP' ? agingFactorTup(hotSpotC, p) : agingFactorNormal(hotSpotC, p);
}

/**
 * Accumulated aging. All values are in hours.
 * `elapsedHours` is the simulated time since the run started; `runEquivalentHours` is
 * `sum(F_AA * dt)` over that time; `initialEquivalentHours` is life already consumed.
 */
export interface AgingState {
  elapsedHours: number;
  runEquivalentHours: number;
  initialEquivalentHours: number;
}

/** A new aging state, with `aging.initialLifeConsumedPct` of L_normal already consumed. */
export function createAgingState(p: AgingParams): AgingState {
  return {
    elapsedHours: 0,
    runEquivalentHours: 0,
    initialEquivalentHours: (p.initialLifeConsumedPct / 100) * p.lNormalH,
  };
}

/**
 * Adds one step of aging: `sum(F_AA * dt)` (spec 3.3). The aging factor `faa` is held
 * constant over the step.
 */
export function stepAging(state: AgingState, faa: number, dtMin: number): AgingState {
  if (!(dtMin > 0) || !Number.isFinite(dtMin)) {
    throw new RangeError(`dtMin must be a finite number > 0, got ${dtMin}`);
  }
  if (!(faa >= 0) || !Number.isFinite(faa)) {
    throw new RangeError(`faa must be a finite number >= 0, got ${faa}`);
  }
  const dtHours = dtMin / MINUTES_PER_HOUR;
  return {
    elapsedHours: state.elapsedHours + dtHours,
    runEquivalentHours: state.runEquivalentHours + faa * dtHours,
    initialEquivalentHours: state.initialEquivalentHours,
  };
}

/**
 * Loss of life in percent: `(initial + sum(F_AA * dt)) / L_normal * 100`.
 * Spec 3.3 writes the run part as `F_EQA * sum(dt) / L_normal * 100`, which is the same
 * thing. Can exceed 100 once the insulation is past its normal life.
 */
export function lolPct(state: AgingState, p: AgingParams): number {
  return ((state.initialEquivalentHours + state.runEquivalentHours) / p.lNormalH) * 100;
}

/**
 * Remaining useful life in hours: `L_normal` minus the equivalent hours consumed,
 * which is the spec's `RUL[n] = RUL[n-1] - F_AA[n] * dt[n]` starting from
 * `L_normal * (1 - initial/100)`. Never below zero. Spec 3.3.
 */
export function rulHours(state: AgingState, p: AgingParams): number {
  return Math.max(0, p.lNormalH - state.initialEquivalentHours - state.runEquivalentHours);
}

/**
 * Equivalent aging factor over the run, `F_EQA = sum(F_AA * dt) / sum(dt)` (spec 3.3).
 * `null` before any time has elapsed. Used by the forecast (spec section 8).
 */
export function equivalentAgingFactor(state: AgingState): number | null {
  return state.elapsedHours > 0 ? state.runEquivalentHours / state.elapsedHours : null;
}

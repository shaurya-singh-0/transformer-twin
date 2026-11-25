/**
 * Thermal and aging advanced together (ADR-2, physics-spec.md 2.1, 2.2 and 3.3).
 *
 * The thermal update is exact for any step, so sub-stepping does not change the
 * temperatures at the end of the step (inputs are held constant, see `advance`). It
 * matters for aging: `F_AA` is a steep, nonlinear function of the hot-spot, and the
 * hot-spot moves during a 5 or 15 minute tick, so `sum(F_AA * dt)` is accumulated on
 * sub-steps of at most `maxSubstepMin` (1 minute by default, config key
 * `thermal.maxSubstepMin`). Tag: ours (spec 2.2 asks for sub-stepping on coarse input).
 */
import type { PaperType } from '@twin/shared';
import {
  type AgingState,
  agingFactor,
  createAgingState,
  lolPct,
  rulHours,
  stepAging,
} from './aging/model';
import type { AgingParams } from './aging/params';
import {
  hotSpotC,
  steadyThermalState,
  stepThermal,
  type ThermalInput,
  type ThermalState,
} from './thermal/model';
import type { ThermalParams } from './thermal/params';

export interface DynamicsParams {
  paperType: PaperType;
  thermal: ThermalParams;
  aging: AgingParams;
}

/** Everything W1 keeps between ticks. JSON-safe. */
export interface DynamicsState {
  thermal: ThermalState;
  aging: AgingState;
}

/** What one step produces, in the units of the `TwinOutput` contract. */
export interface DynamicsStep {
  state: DynamicsState;
  topOilModelC: number;
  hotSpotC: number;
  /** Aging acceleration factor at the end of the step (the latest value, F_AA). */
  faa: number;
  lolPct: number;
  rulHours: number;
  /** Number of internal sub-steps used. */
  substeps: number;
}

/**
 * The first state of a run: thermal state at steady state for the initial load and
 * ambient (spec 2.5, ours), and aging with the configured initial life consumed.
 */
export function initialDynamicsState(p: DynamicsParams, input: ThermalInput): DynamicsState {
  return { thermal: steadyThermalState(p.thermal, input), aging: createAgingState(p.aging) };
}

/** Number of sub-steps and their length for a step of `dtMin`. */
export function substepPlan(
  dtMin: number,
  maxSubstepMin: number,
): { count: number; lengthMin: number } {
  if (!(dtMin > 0) || !Number.isFinite(dtMin)) {
    throw new RangeError(`dtMin must be a finite number > 0, got ${dtMin}`);
  }
  // The small tolerance stops 5 / (5 / 5) style rounding from adding a sub-step.
  const count = Math.max(1, Math.ceil(dtMin / maxSubstepMin - 1e-9));
  return { count, lengthMin: dtMin / count };
}

/**
 * Advances thermal state and aging by `dtMin` minutes. Load and ambient are held
 * constant over the step (zero-order hold), which is how the golden test (spec 9.1)
 * is defined. `F_AA` is evaluated at the hot-spot at the end of each sub-step.
 */
export function advance(
  p: DynamicsParams,
  state: DynamicsState,
  input: ThermalInput,
  dtMin: number,
): DynamicsStep {
  const { count, lengthMin } = substepPlan(dtMin, p.thermal.maxSubstepMin);

  let thermal = state.thermal;
  let aging = state.aging;
  let faa = 0;
  for (let i = 0; i < count; i += 1) {
    thermal = stepThermal(p.thermal, thermal, input, lengthMin);
    faa = agingFactor(p.paperType, hotSpotC(thermal), p.aging);
    aging = stepAging(aging, faa, lengthMin);
  }

  return {
    state: { thermal, aging },
    topOilModelC: thermal.topOilC,
    hotSpotC: hotSpotC(thermal),
    faa,
    lolPct: lolPct(aging, p.aging),
    rulHours: rulHours(aging, p.aging),
    substeps: count,
  };
}

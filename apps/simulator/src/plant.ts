/**
 * Perturbed "plant" thermal model and dev-only ground-truth channel.
 *
 * Build plan principle 6 & 7:
 * - The plant uses the same IEC 60076-7 thermal physics from `twin-core` but
 *   with perturbed parameters so the twin observes a realistic model-vs-measured
 *   residual.
 * - Ground-truth hot-spot (`trueHotSpotC`) is recorded ONLY in `PlantTruth` (dev-only
 *   validation channel) and is NEVER emitted in sensor `Reading` objects.
 */
import { type AssetConfig, type GasKey, type ScenarioId } from '@twin/shared';
import {
  hotSpotC,
  requireResolved,
  resolveThermalParams,
  steadyThermalState,
  stepThermal,
  type ThermalParams,
  type ThermalState,
} from '@twin/twin-core';
import { PLANT_PERTURBATION_CONFIG } from './config';
import type { SeededRng } from './rng';

export interface PlantTruth {
  ts: string;
  scenario: ScenarioId;
  tickIndex: number;
  scenarioTick: number;
  trueLoadK: number;
  trueAmbientC: number;
  trueTopOilC: number;
  /** Virtual in `Reading`, exposed ONLY on this dev-only channel for validation. */
  trueHotSpotC: number;
  trueGasPpm: Record<GasKey, number>;
  truePdQPc: number;
  truePdRateHz: number;
}

export interface PlantModel {
  readonly nominalParams: ThermalParams;
  readonly healthyParams: ThermalParams;
  readonly coolingFailureParams: ThermalParams;
  stepThermal(
    input: { loadK: number; ambientC: number },
    dtMin: number,
    coolingFailed: boolean,
  ): { trueTopOilC: number; trueHotSpotC: number };
  resetThermal(initialInput: { loadK: number; ambientC: number }): void;
  getState(): ThermalState | null;
}

/**
 * Builds a perturbed plant thermal model derived from `cfg` and deterministic `rng`.
 * Perturbations stay within `PLANT_PERTURBATION_CONFIG` bounds so normal operation
 * yields realistic ~1–3 K residuals without tripping ADR-9's 8.0 K alert.
 */
export function createPlantModel(cfg: AssetConfig, rng: SeededRng): PlantModel {
  const nominalParams = requireResolved(resolveThermalParams(cfg), 'plant thermal base');

  const dthetaOrFactor =
    1 + (rng.next() * 2 - 1) * PLANT_PERTURBATION_CONFIG.dthetaOrSpreadFrac.value;
  const tauOFactor = 1 + (rng.next() * 2 - 1) * PLANT_PERTURBATION_CONFIG.tauOSpreadFrac.value;
  const dthetaHrFactor =
    1 + (rng.next() * 2 - 1) * PLANT_PERTURBATION_CONFIG.dthetaHrSpreadFrac.value;

  const healthyParams: ThermalParams = {
    ...nominalParams,
    dthetaOrK: nominalParams.dthetaOrK * dthetaOrFactor,
    tauOMin: nominalParams.tauOMin * tauOFactor,
    dthetaHrK: nominalParams.dthetaHrK * dthetaHrFactor,
  };

  const coolingFailureParams: ThermalParams = {
    ...healthyParams,
    dthetaOrK: healthyParams.dthetaOrK * PLANT_PERTURBATION_CONFIG.coolingFailureDthetaOrMult.value,
    tauOMin: healthyParams.tauOMin * PLANT_PERTURBATION_CONFIG.coolingFailureTauOMult.value,
  };

  let state: ThermalState | null = null;

  return {
    nominalParams,
    healthyParams,
    coolingFailureParams,

    stepThermal(
      input: { loadK: number; ambientC: number },
      dtMin: number,
      coolingFailed: boolean,
    ): { trueTopOilC: number; trueHotSpotC: number } {
      const activeParams = coolingFailed ? coolingFailureParams : healthyParams;
      const baseState = state ?? steadyThermalState(healthyParams, input);
      const nextState = stepThermal(activeParams, baseState, input, dtMin);
      state = nextState;
      return {
        trueTopOilC: nextState.topOilC,
        trueHotSpotC: hotSpotC(nextState),
      };
    },

    resetThermal(initialInput: { loadK: number; ambientC: number }): void {
      state = steadyThermalState(healthyParams, initialInput);
    },

    getState(): ThermalState | null {
      return state === null ? null : { ...state };
    },
  };
}

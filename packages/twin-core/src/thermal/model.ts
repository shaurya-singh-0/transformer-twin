/**
 * Thermal model, IEC 60076-7:2018 form (physics-spec.md section 2).
 *
 * Implemented from the equations in the spec, not ported from any library.
 * Pure functions on JSON-safe state: no I/O, no clock, no randomness.
 */
import type { ThermalParams } from './params';

/** Dynamic state: top-oil temperature and the two hot-spot gradient terms. */
export interface ThermalState {
  /** theta_o: top-oil temperature (C). */
  topOilC: number;
  /** dtheta_h1 (K). */
  dthetaH1K: number;
  /** dtheta_h2 (K). */
  dthetaH2K: number;
}

export interface ThermalInput {
  /** K: load as a per-unit ratio of rated. */
  loadK: number;
  /** Ambient temperature (C), before the installation surcharge. */
  ambientC: number;
}

export interface ThermalTemps {
  topOilC: number;
  hotSpotC: number;
}

function assertInput(input: ThermalInput): void {
  if (!(input.loadK >= 0) || !Number.isFinite(input.loadK)) {
    throw new RangeError(`loadK must be a finite number >= 0, got ${input.loadK}`);
  }
  if (!Number.isFinite(input.ambientC)) {
    throw new RangeError(`ambientC must be finite, got ${input.ambientC}`);
  }
}

/**
 * Ultimate top-oil rise over ambient at load K:
 * `dtheta_or * ((1 + R*K^2) / (1 + R))^x`. Spec 2.1. Tag: verified [S1].
 */
export function topOilRiseUltimateK(p: ThermalParams, loadK: number): number {
  return p.dthetaOrK * ((1 + p.R * loadK ** 2) / (1 + p.R)) ** p.x;
}

/**
 * Ultimate hot-spot-to-top-oil gradient at load K: `dtheta_hr * K^y`.
 * This is `dtheta_h1_inf - dtheta_h2_inf` in spec 2.1. Tag: verified [S1].
 */
export function hotSpotGradientUltimateK(p: ThermalParams, loadK: number): number {
  return p.dthetaHrK * loadK ** p.y;
}

/**
 * Steady-state temperatures at constant load and ambient (spec 2.1, `theta_h_ult`).
 * The ambient surcharge is added to the ambient temperature. Tag: verified [S1].
 */
export function steadyState(p: ThermalParams, input: ThermalInput): ThermalTemps {
  assertInput(input);
  const ambient = input.ambientC + p.ambientSurchargeK;
  const topOilC = ambient + topOilRiseUltimateK(p, input.loadK);
  return { topOilC, hotSpotC: topOilC + hotSpotGradientUltimateK(p, input.loadK) };
}

/**
 * The thermal state at steady state for a given load and ambient. The twin starts
 * here for its first reading (spec 2.5). Tag: ours (the open-source model starts at
 * ambient and discards five time constants instead).
 */
export function steadyThermalState(p: ThermalParams, input: ThermalInput): ThermalState {
  assertInput(input);
  const ambient = input.ambientC + p.ambientSurchargeK;
  const gradient = hotSpotGradientUltimateK(p, input.loadK);
  return {
    topOilC: ambient + topOilRiseUltimateK(p, input.loadK),
    dthetaH1K: p.k21 * gradient,
    dthetaH2K: (p.k21 - 1) * gradient,
  };
}

/** Virtual hot-spot temperature: `theta_o + dtheta_h1 - dtheta_h2` (spec 2.1). */
export function hotSpotC(state: ThermalState): number {
  return state.topOilC + state.dthetaH1K - state.dthetaH2K;
}

/**
 * Advances the thermal state by `dtMin` minutes with the load and ambient held
 * constant over the step (spec 2.1, exact exponential update, valid for any step).
 *
 * Each of the three states moves toward its ultimate value `inf` by the fraction
 * `1 - exp(-dt / tau)`, with tau = k11*tau_o, k22*tau_w and tau_o / k22
 * respectively. Tag: verified [S1]; reproduces spec 9.1 to three decimals.
 */
export function stepThermal(
  p: ThermalParams,
  state: ThermalState,
  input: ThermalInput,
  dtMin: number,
): ThermalState {
  assertInput(input);
  if (!(dtMin > 0) || !Number.isFinite(dtMin)) {
    throw new RangeError(`dtMin must be a finite number > 0, got ${dtMin}`);
  }

  const ambient = input.ambientC + p.ambientSurchargeK;
  const gradient = hotSpotGradientUltimateK(p, input.loadK);

  const topOilInf = ambient + topOilRiseUltimateK(p, input.loadK);
  const h1Inf = p.k21 * gradient;
  const h2Inf = (p.k21 - 1) * gradient;

  const fracOil = 1 - Math.exp(-dtMin / (p.k11 * p.tauOMin));
  const fracH1 = 1 - Math.exp(-dtMin / (p.k22 * p.tauWMin));
  const fracH2 = 1 - Math.exp(-(p.k22 * dtMin) / p.tauOMin);

  return {
    topOilC: state.topOilC + (topOilInf - state.topOilC) * fracOil,
    dthetaH1K: state.dthetaH1K + (h1Inf - state.dthetaH1K) * fracH1,
    dthetaH2K: state.dthetaH2K + (h2Inf - state.dthetaH2K) * fracH2,
  };
}

/**
 * Measured minus modelled top-oil temperature. `null` when the measurement is
 * missing (sensor dropout): a missing value is never treated as zero. Tag: ours.
 */
export function topOilResidualC(measuredC: number | null, modelledC: number): number | null {
  return measuredC === null ? null : measuredC - modelledC;
}

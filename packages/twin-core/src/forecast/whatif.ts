/**
 * What-if thermal simulation, loading headroom bisection, and scenario remaining life
 * (physics-spec.md section 8, build plan section 3).
 *
 * All forecast formulas carry tag `ours`.
 */
import {
  AssetConfigSchema,
  fromZodError,
  ValidationError,
  type WhatIfResult,
  type WhatIfScenario,
  WhatIfScenarioSchema,
  type TwinSnapshot,
  TwinSnapshotSchema,
} from '@twin/shared';
import { agingFactor, lolPct } from '../aging/model';
import { resolveAgingParams } from '../aging/params';
import { requireResolved } from '../config';
import { resolveLoadingLimits } from '../thermal/limits';
import { hotSpotC, steadyState, stepThermal, type ThermalState } from '../thermal/model';
import { resolveThermalParams } from '../thermal/params';
import {
  advance,
  type DynamicsParams,
  type DynamicsState,
  initialDynamicsState,
} from '../thermal-aging';
import { projectedRemainingLifeHours } from './model';
import { requireForecastParams } from './params';

interface SnapshotPayload {
  config: ReturnType<typeof AssetConfigSchema.parse>;
  dynamics: DynamicsState | null;
}

function extractSnapshotPayload(snapshot: TwinSnapshot): SnapshotPayload {
  const parsedSnap = TwinSnapshotSchema.safeParse(snapshot);
  if (!parsedSnap.success) {
    throw fromZodError(parsedSnap.error, 'Invalid TwinSnapshot');
  }
  const rawState = parsedSnap.data.state;
  const parsedCfg = AssetConfigSchema.safeParse(rawState['config']);
  if (!parsedCfg.success) {
    throw fromZodError(parsedCfg.error, 'TwinSnapshot.state.config is missing or invalid');
  }

  const rawDyn = rawState['dynamics'];
  if (rawDyn === undefined || rawDyn === null) {
    return { config: parsedCfg.data, dynamics: null };
  }
  const dyn = rawDyn as Partial<DynamicsState>;
  if (
    typeof dyn !== 'object' ||
    dyn.thermal === undefined ||
    dyn.aging === undefined ||
    !Number.isFinite(dyn.thermal.topOilC) ||
    !Number.isFinite(dyn.thermal.dthetaH1K) ||
    !Number.isFinite(dyn.thermal.dthetaH2K) ||
    !Number.isFinite(dyn.aging.elapsedHours) ||
    !Number.isFinite(dyn.aging.runEquivalentHours) ||
    !Number.isFinite(dyn.aging.initialEquivalentHours)
  ) {
    throw new ValidationError('TwinSnapshot.state.dynamics is malformed');
  }
  return { config: parsedCfg.data, dynamics: dyn as DynamicsState };
}

/**
 * Largest load `K` such that `theta_h_ult <= limitC` (bisection), confirmed
 * dynamically over `durationMin` from `initialThermal` (physics-spec.md section 8).
 * Returns `null` when even `K = 0` cannot satisfy the limit. Tag: ours.
 */
export function computeHeadroomLoadK(
  thermalParams: DynamicsParams['thermal'],
  initialThermal: ThermalState,
  ambientC: number,
  durationMin: number,
  hotSpotLimitC: number,
  maxLoadK: number,
  iterations: number,
): number | null {
  const isSafe = (loadK: number): boolean => {
    const ult = steadyState(thermalParams, { loadK, ambientC }).hotSpotC;
    if (ult > hotSpotLimitC) return false;
    const endThermal = stepThermal(thermalParams, initialThermal, { loadK, ambientC }, durationMin);
    return hotSpotC(endThermal) <= hotSpotLimitC;
  };

  if (!isSafe(0)) {
    return null;
  }
  if (isSafe(maxLoadK)) {
    return maxLoadK;
  }

  let lo = 0;
  let hi = maxLoadK;
  for (let i = 0; i < iterations; i += 1) {
    const mid = (lo + hi) / 2;
    if (isSafe(mid)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Rolls the section 2.1 thermal + section 3 aging model forward under an assumed
 * constant `(loadK, ambientC)` over `durationMin`, computes steady state, loading
 * headroom (theta_h <= 120 C), and projected remaining life (physics-spec.md 8).
 *
 * Spec: physics-spec.md 2.1, 3.3, 8, 9.2. Tag: ours (forecast wrapper over verified physics).
 */
export function whatIf(snapshot: TwinSnapshot, scenario: WhatIfScenario): WhatIfResult {
  const parsedScenario = WhatIfScenarioSchema.safeParse(scenario);
  if (!parsedScenario.success) {
    throw fromZodError(parsedScenario.error, 'Invalid WhatIfScenario');
  }

  const { config, dynamics } = extractSnapshotPayload(snapshot);
  const thermalParams = requireResolved(resolveThermalParams(config), 'thermal model');
  const agingParams = requireResolved(resolveAgingParams(config), 'aging model');
  const limits = requireResolved(resolveLoadingLimits(config), 'loading limits');
  const forecastParams = requireForecastParams(config);
  const dynParams: DynamicsParams = {
    paperType: config.paperType,
    thermal: thermalParams,
    aging: agingParams,
  };

  const { loadK, ambientC, durationMin } = parsedScenario.data;
  const startState = dynamics ?? initialDynamicsState(dynParams, { loadK: 0, ambientC });

  const startHotSpotC = hotSpotC(startState.thermal);
  const startFaa = agingFactor(config.paperType, startHotSpotC, agingParams);

  const trace: WhatIfResult['trace'] = [
    {
      tMin: 0,
      topOilC: startState.thermal.topOilC,
      hotSpotC: startHotSpotC,
      faa: startFaa,
    },
  ];

  const stepCount = Math.max(1, Math.ceil(durationMin / forecastParams.whatIfStepMin - 1e-9));
  const stepDt = durationMin / stepCount;

  let current = startState;
  for (let i = 1; i <= stepCount; i += 1) {
    const step = advance(dynParams, current, { loadK, ambientC }, stepDt);
    current = step.state;
    trace.push({
      tMin: i === stepCount ? durationMin : i * stepDt,
      topOilC: step.topOilModelC,
      hotSpotC: step.hotSpotC,
      faa: step.faa,
    });
  }

  const steadyTemps = steadyState(thermalParams, { loadK, ambientC });
  const steadyFaa = agingFactor(config.paperType, steadyTemps.hotSpotC, agingParams);

  const headroomLoadK = computeHeadroomLoadK(
    thermalParams,
    startState.thermal,
    ambientC,
    durationMin,
    limits.normalCyclic.hotSpotC,
    forecastParams.headroomMaxLoadK,
    forecastParams.headroomIterations,
  );

  const endLolPct = lolPct(current.aging, agingParams);
  const rulHoursAtRate = projectedRemainingLifeHours(endLolPct, steadyFaa, agingParams.lNormalH);

  return {
    trace,
    steady: {
      topOilC: steadyTemps.topOilC,
      hotSpotC: steadyTemps.hotSpotC,
      faa: steadyFaa,
    },
    headroomLoadK,
    rulHoursAtRate,
  };
}

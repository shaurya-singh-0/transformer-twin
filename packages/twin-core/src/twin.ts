/**
 * Top-level `TwinCoreApi` implementation (`createTwin` and `restoreTwin`).
 *
 * Combines thermal, aging, DGA, partial discharge, health index, and online
 * forecasts into a deterministic, JSON-serialisable digital twin (ADR-1, ADR-5).
 */
import {
  type AssetConfig,
  AssetConfigSchema,
  fromZodError,
  GAS_KEYS,
  type GasKey,
  type Reading,
  ReadingSchema,
  type Twin,
  type TwinOutput,
  type TwinSnapshot,
  TwinSnapshotSchema,
  ValidationError,
} from '@twin/shared';
import { equivalentAgingFactor } from './aging/model';
import { resolveAgingParams } from './aging/params';
import { requireResolved } from './config';
import { createDgaState, type DgaState, stepDga } from './dga/model';
import { resolveDgaParams } from './dga/params';
import { createForecastState, type ForecastState, stepForecast } from './forecast/model';
import { requireForecastParams } from './forecast/params';
import { createHealthState, type HealthState, stepHealth } from './health/model';
import { requireHealthParams } from './health/params';
import { createPdState, type PdState, stepPd } from './pd/model';
import { requirePdParams } from './pd/params';
import { resolveLoadingLimits } from './thermal/limits';
import { topOilResidualC } from './thermal/model';
import { resolveThermalParams } from './thermal/params';
import {
  advance,
  type DynamicsParams,
  type DynamicsState,
  initialDynamicsState,
} from './thermal-aging';

interface InternalTwinState {
  config: AssetConfig;
  dynamics: DynamicsState | null;
  dga: DgaState;
  pd: PdState;
  health: HealthState;
  forecast: ForecastState;
}

function buildTwinInstance(initialTs: string | null, state: InternalTwinState): Twin {
  const cfg = state.config;
  const thermalParams = requireResolved(resolveThermalParams(cfg), 'thermal model');
  const agingResolved = resolveAgingParams(cfg);
  const agingParams = requireResolved(agingResolved, 'aging model');
  requireResolved(resolveLoadingLimits(cfg), 'loading limits');
  const dgaParams = resolveDgaParams(cfg);
  const pdParams = requirePdParams(cfg);
  const healthParams = requireHealthParams(cfg);
  const forecastParams = requireForecastParams(cfg);

  const dynParams: DynamicsParams = {
    paperType: cfg.paperType,
    thermal: thermalParams,
    aging: agingParams,
  };

  let lastTs: string | null = initialTs;
  let dynamics: DynamicsState | null = state.dynamics ? structuredClone(state.dynamics) : null;
  let dga: DgaState = structuredClone(state.dga);
  let pd: PdState = structuredClone(state.pd);
  let health: HealthState = structuredClone(state.health);
  let forecast: ForecastState = structuredClone(state.forecast);

  return {
    step(reading: Reading, dtMin: number): TwinOutput {
      const parsedReading = ReadingSchema.safeParse(reading);
      if (!parsedReading.success) {
        throw fromZodError(parsedReading.error, 'Invalid Reading');
      }
      if (!(dtMin > 0) || !Number.isFinite(dtMin)) {
        throw new RangeError(`dtMin must be a finite number > 0, got ${dtMin}`);
      }
      const r = parsedReading.data;
      if (r.assetId !== cfg.assetId) {
        throw new ValidationError(
          `Reading assetId "${r.assetId}" does not match twin assetId "${cfg.assetId}"`,
          { expected: cfg.assetId, received: r.assetId },
        );
      }

      const startDynamics =
        dynamics ?? initialDynamicsState(dynParams, { loadK: r.loadK, ambientC: r.ambientC });
      const dynStep = advance(
        dynParams,
        startDynamics,
        { loadK: r.loadK, ambientC: r.ambientC },
        dtMin,
      );

      const residualC = topOilResidualC(r.topOilC, dynStep.topOilModelC);
      const dgaStep = stepDga(dgaParams, dga, r.gas, dtMin);
      const pdStep = stepPd(pdParams, pd, r.pd, dtMin);

      const c2h2Hist = dgaStep.state.history.C2H2;
      const c2h2DeltaPpm =
        c2h2Hist !== undefined && c2h2Hist.prevPpm !== null
          ? c2h2Hist.lastPpm - c2h2Hist.prevPpm
          : null;

      const healthStep = stepHealth(healthParams, health, {
        hotSpotC: dynStep.hotSpotC,
        lolPct: dynStep.lolPct,
        dga: dgaStep.dga,
        dgaParams,
        c2h2DeltaPpm,
        pdBaselineRatio: pdStep.pd.baselineRatio,
      });

      const perGasPpm: Partial<Record<GasKey, number>> = {};
      for (const gas of GAS_KEYS) {
        const entry = dgaStep.dga.perGas[gas];
        if (entry !== undefined) perGasPpm[gas] = entry.ppm;
      }

      const projectedFaa = equivalentAgingFactor(dynStep.state.aging) ?? dynStep.faa;
      const forecastStep = stepForecast(
        forecastParams,
        forecast,
        {
          lolPct: dynStep.lolPct,
          lNormalH: agingParams.lNormalH,
          projectedFaa,
          perGasPpm,
          perGasRegressions: dgaStep.diagnostics.perGasRegressions,
          dgaParams,
          healthScore: healthStep.health.score,
        },
        dtMin,
      );

      const flags: string[] = [];
      const flagSet = new Set<string>();
      const pushFlag = (flag: string): void => {
        if (!flagSet.has(flag)) {
          flagSet.add(flag);
          flags.push(flag);
        }
      };

      for (const f of agingResolved.flags) pushFlag(f);
      if (r.topOilC === null) pushFlag('reading.topOilC.dropout');
      for (const f of dgaStep.flags) pushFlag(f);
      for (const f of pdStep.flags) pushFlag(f);
      for (const f of healthStep.flags) pushFlag(f);

      lastTs = r.ts;
      dynamics = dynStep.state;
      dga = dgaStep.state;
      pd = pdStep.state;
      health = healthStep.state;
      forecast = forecastStep.state;

      return {
        assetId: cfg.assetId,
        ts: r.ts,
        thermal: {
          topOilModelC: dynStep.topOilModelC,
          hotSpotC: dynStep.hotSpotC,
          topOilResidualC: residualC,
        },
        aging: {
          faa: dynStep.faa,
          lolPct: dynStep.lolPct,
          rulHours: dynStep.rulHours,
        },
        dga: dgaStep.dga,
        pd: pdStep.pd,
        health: healthStep.health,
        forecast: forecastStep.forecast,
        flags,
      };
    },

    snapshot(): TwinSnapshot {
      return {
        version: 1,
        assetId: cfg.assetId,
        ts: lastTs,
        state: structuredClone({
          config: cfg,
          dynamics,
          dga,
          pd,
          health,
          forecast,
        }) as unknown as Record<string, unknown>,
      };
    },
  };
}

/**
 * Creates a new deterministic digital twin for `cfg`.
 * Throws `UnavailableParameterError` (HTTP 422) if required thermal/aging/limit
 * parameters are blank (CC-002), or `ValidationError` on invalid configuration.
 */
export function createTwin(cfg: AssetConfig): Twin {
  const parsed = AssetConfigSchema.safeParse(cfg);
  if (!parsed.success) {
    throw fromZodError(parsed.error, 'Invalid AssetConfig');
  }
  return buildTwinInstance(null, {
    config: structuredClone(parsed.data),
    dynamics: null,
    dga: createDgaState(),
    pd: createPdState(),
    health: createHealthState(),
    forecast: createForecastState(),
  });
}

/**
 * Restores a `Twin` from a JSON-safe `TwinSnapshot`. Subsequent `step()` calls
 * reproduce the exact same outputs as the twin that created the snapshot.
 */
export function restoreTwin(snapshot: TwinSnapshot): Twin {
  const parsed = TwinSnapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    throw fromZodError(parsed.error, 'Invalid TwinSnapshot');
  }

  const raw = parsed.data.state;
  const parsedCfg = AssetConfigSchema.safeParse(raw['config']);
  if (!parsedCfg.success) {
    throw fromZodError(parsedCfg.error, 'TwinSnapshot.state.config is missing or invalid');
  }
  if (parsedCfg.data.assetId !== parsed.data.assetId) {
    throw new ValidationError('TwinSnapshot assetId does not match config.assetId', {
      snapshotAssetId: parsed.data.assetId,
      configAssetId: parsedCfg.data.assetId,
    });
  }

  const dga = (raw['dga'] ?? createDgaState()) as DgaState;
  const pd = (raw['pd'] ?? createPdState()) as PdState;
  const health = (raw['health'] ?? createHealthState()) as HealthState;
  const forecast = (raw['forecast'] ?? createForecastState()) as ForecastState;
  const dynamics = (raw['dynamics'] ?? null) as DynamicsState | null;

  return buildTwinInstance(parsed.data.ts, {
    config: structuredClone(parsedCfg.data),
    dynamics,
    dga,
    pd,
    health,
    forecast,
  });
}

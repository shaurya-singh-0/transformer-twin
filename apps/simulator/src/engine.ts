/**
 * Core deterministic simulator engine combining simulated clock, seeded RNG,
 * perturbed plant physics, scenario recipes, and realistic sensor effects.
 */
import {
  type AssetConfig,
  GAS_KEYS,
  type GasKey,
  type Reading,
  ReadingSchema,
  roundTo,
  type ScenarioId,
  ScenarioIdSchema,
  type SimStatus,
  ValidationError,
} from '@twin/shared';
import { createDemoAssetConfig } from '@twin/twin-core';
import {
  DEFAULT_START_TIME,
  DEFAULT_TICK_MINUTES,
  DEFAULT_TICKS_PER_SECOND,
  SimClock,
} from './clock';
import { BASELINE_PD, SENSOR_EFFECTS_CONFIG } from './config';
import { createPlantModel, type PlantTruth } from './plant';
import { createSeededRng, normalizeSeed, type SeededRng } from './rng';
import { cloneBaselineGas, evaluateScenario } from './scenarios';

export interface SimulatorOptions {
  assetConfig?: AssetConfig;
  scenario?: ScenarioId;
  seed?: number;
  startTime?: string;
  tickMinutes?: number;
  ticksPerSecond?: number;
  /** Maximum dev-only `PlantTruth` entries retained in memory. */
  truthHistoryLimit?: number;
  /** Optional dev-only callback receiving each tick's ground-truth state. */
  onTruth?: (truth: PlantTruth) => void;
}

export interface StepOutput {
  reading: Reading;
  truth: PlantTruth;
}

export interface Simulator {
  step(): StepOutput;
  stepBatch(count: number): { readings: Reading[]; truths: PlantTruth[] };
  setScenario(scenario: ScenarioId, seed?: number): SimStatus;
  reset(seed?: number): SimStatus;
  setSpeed(ticksPerSecond: number): SimStatus;
  setRunning(running: boolean): SimStatus;
  status(): SimStatus;
  latestTruth(): PlantTruth | null;
  truthHistory(limit?: number): PlantTruth[];
}

function decimalsForResolution(resolution: number): number {
  if (resolution >= 1) return 0;
  return Math.max(0, Math.round(-Math.log10(resolution)));
}

const TOP_OIL_DECIMALS = decimalsForResolution(SENSOR_EFFECTS_CONFIG.topOilResolutionC.value);
const AMBIENT_DECIMALS = decimalsForResolution(SENSOR_EFFECTS_CONFIG.ambientResolutionC.value);
const LOAD_DECIMALS = decimalsForResolution(SENSOR_EFFECTS_CONFIG.loadResolutionK.value);
const DGA_DECIMALS = decimalsForResolution(SENSOR_EFFECTS_CONFIG.dgaResolutionPpm.value);
const C2H2_DECIMALS = decimalsForResolution(SENSOR_EFFECTS_CONFIG.c2h2MinResolutionPpm.value);
const PD_DECIMALS = decimalsForResolution(SENSOR_EFFECTS_CONFIG.pdResolution.value);

const BACKGROUND_OMIT_CANDIDATES: readonly GasKey[] = ['CO', 'CO2', 'C2H6'];

/**
 * Creates a deterministic, stateful transformer simulator.
 * Same `(scenario, seed, options)` produces byte-identical `Reading` sequences.
 */
export function createSimulator(options: SimulatorOptions = {}): Simulator {
  const cfg = options.assetConfig ?? createDemoAssetConfig();
  let scenario: ScenarioId = ScenarioIdSchema.parse(options.scenario ?? 'normal');
  let seed = normalizeSeed(options.seed ?? 1);
  let rng: SeededRng = createSeededRng(seed);

  const clock = new SimClock({
    startTime: options.startTime ?? DEFAULT_START_TIME,
    tickMinutes: options.tickMinutes ?? DEFAULT_TICK_MINUTES,
    ticksPerSecond: options.ticksPerSecond ?? DEFAULT_TICKS_PER_SECOND,
  });

  let plant = createPlantModel(cfg, rng);
  let trueGasPpm: Record<GasKey, number> = cloneBaselineGas();
  let scenarioTick = 0;
  let running = false;

  let lastMeasuredTopOilC: number | null = null;
  let lastMeasuredPd: Reading['pd'] = null;
  const truthBuffer: PlantTruth[] = [];
  const truthLimit = Math.max(1, options.truthHistoryLimit ?? 1000);

  const initPlantThermal = (): void => {
    const initial = evaluateScenario(scenario, 0, 0, clock.getTickMinutes());
    plant.resetThermal({ loadK: initial.loadK, ambientC: initial.ambientC });
  };
  initPlantThermal();

  const status = (): SimStatus => ({
    scenario,
    seed,
    ticksPerSecond: clock.getTicksPerSecond(),
    tickMinutes: clock.getTickMinutes(),
    simTime: clock.currentSimTime(),
    running,
  });

  const step = (): StepOutput => {
    const { ts, tickIndex, dtMin } = clock.advance();
    const curScenarioTick = scenarioTick;
    scenarioTick += 1;

    const driver = evaluateScenario(scenario, curScenarioTick, tickIndex, dtMin);

    if (driver.gasFloorPpm !== undefined) {
      for (const gas of GAS_KEYS) {
        const floor = driver.gasFloorPpm[gas];
        if (floor !== undefined && floor > trueGasPpm[gas]) {
          trueGasPpm[gas] = floor;
        }
      }
    }

    for (const gas of GAS_KEYS) {
      const inc = driver.gasDeltaPpm[gas];
      if (inc > 0) {
        trueGasPpm[gas] += inc;
      }
    }

    const thermal = plant.stepThermal(
      { loadK: driver.loadK, ambientC: driver.ambientC },
      dtMin,
      driver.coolingFailed,
    );

    const truthGasCopy = { ...trueGasPpm };
    const truth: PlantTruth = {
      ts,
      scenario,
      tickIndex,
      scenarioTick: curScenarioTick,
      trueLoadK: driver.loadK,
      trueAmbientC: driver.ambientC,
      trueTopOilC: thermal.trueTopOilC,
      trueHotSpotC: thermal.trueHotSpotC,
      trueGasPpm: truthGasCopy,
      truePdQPc: driver.pdQPc,
      truePdRateHz: driver.pdRateHz,
    };

    truthBuffer.push(truth);
    if (truthBuffer.length > truthLimit) {
      truthBuffer.shift();
    }
    options.onTruth?.(truth);

    // --- Sensor effects (noise, quantization, dropouts, stale values) ---
    const warmupDone = curScenarioTick >= SENSOR_EFFECTS_CONFIG.dropoutWarmupTicks.value;

    const measuredLoadK = roundTo(
      Math.max(0, driver.loadK + rng.nextNormal() * SENSOR_EFFECTS_CONFIG.loadNoiseStdK.value),
      LOAD_DECIMALS,
    );
    const measuredAmbientC = roundTo(
      driver.ambientC + rng.nextNormal() * SENSOR_EFFECTS_CONFIG.ambientNoiseStdC.value,
      AMBIENT_DECIMALS,
    );

    let measuredTopOilC: number | null;
    if (warmupDone && rng.chance(SENSOR_EFFECTS_CONFIG.topOilDropoutProb.value)) {
      measuredTopOilC = null;
    } else if (
      warmupDone &&
      lastMeasuredTopOilC !== null &&
      rng.chance(SENSOR_EFFECTS_CONFIG.topOilStaleProb.value)
    ) {
      measuredTopOilC = lastMeasuredTopOilC;
    } else {
      measuredTopOilC = roundTo(
        thermal.trueTopOilC + rng.nextNormal() * SENSOR_EFFECTS_CONFIG.topOilNoiseStdC.value,
        TOP_OIL_DECIMALS,
      );
      lastMeasuredTopOilC = measuredTopOilC;
    }

    const omitGas =
      warmupDone && rng.chance(SENSOR_EFFECTS_CONFIG.backgroundGasOmitProb.value)
        ? BACKGROUND_OMIT_CANDIDATES[Math.floor(rng.next() * BACKGROUND_OMIT_CANDIDATES.length)]
        : undefined;

    const gasReading: Reading['gas'] = {};
    for (const gas of GAS_KEYS) {
      if (gas === omitGas) continue;
      const base = truthGasCopy[gas];
      const noisy =
        base === 0
          ? 0
          : Math.max(
              0,
              base * (1 + rng.nextNormal() * SENSOR_EFFECTS_CONFIG.dgaRelNoiseStd.value) +
                rng.nextNormal() * SENSOR_EFFECTS_CONFIG.dgaFloorNoisePpm.value,
            );
      const decimals = gas === 'C2H2' ? C2H2_DECIMALS : DGA_DECIMALS;
      gasReading[gas] = roundTo(noisy, decimals);
    }

    let measuredPd: Reading['pd'];
    if (warmupDone && rng.chance(SENSOR_EFFECTS_CONFIG.pdDropoutProb.value)) {
      measuredPd = null;
    } else if (
      warmupDone &&
      lastMeasuredPd !== null &&
      rng.chance(SENSOR_EFFECTS_CONFIG.pdStaleProb.value)
    ) {
      measuredPd = { ...lastMeasuredPd };
    } else {
      const qPc = roundTo(
        Math.max(
          0,
          driver.pdQPc * (1 + rng.nextNormal() * SENSOR_EFFECTS_CONFIG.pdRelNoiseStd.value),
        ),
        PD_DECIMALS,
      );
      const rateHz = roundTo(
        Math.max(
          0,
          driver.pdRateHz * (1 + rng.nextNormal() * SENSOR_EFFECTS_CONFIG.pdRelNoiseStd.value),
        ),
        PD_DECIMALS,
      );
      measuredPd = { qPc, rateHz };
      lastMeasuredPd = measuredPd;
    }

    const reading = ReadingSchema.parse({
      assetId: cfg.assetId,
      ts,
      loadK: measuredLoadK,
      ambientC: measuredAmbientC,
      topOilC: measuredTopOilC,
      gas: gasReading,
      pd: measuredPd,
    });

    return { reading, truth };
  };

  const stepBatch = (count: number): { readings: Reading[]; truths: PlantTruth[] } => {
    if (!Number.isInteger(count) || count < 1) {
      throw new ValidationError(`Batch count must be an integer >= 1, got ${count}`, { count });
    }
    const readings: Reading[] = [];
    const truths: PlantTruth[] = [];
    for (let i = 0; i < count; i += 1) {
      const res = step();
      readings.push(res.reading);
      truths.push(res.truth);
    }
    return { readings, truths };
  };

  const setScenario = (nextScenario: ScenarioId, nextSeed?: number): SimStatus => {
    scenario = ScenarioIdSchema.parse(nextScenario);
    if (nextSeed !== undefined) {
      seed = normalizeSeed(nextSeed);
      rng = createSeededRng(seed);
    }
    scenarioTick = 0;
    return status();
  };

  const reset = (nextSeed?: number): SimStatus => {
    if (nextSeed !== undefined) {
      seed = normalizeSeed(nextSeed);
    }
    rng = createSeededRng(seed);
    clock.reset();
    plant = createPlantModel(cfg, rng);
    trueGasPpm = cloneBaselineGas();
    scenarioTick = 0;
    lastMeasuredTopOilC = null;
    lastMeasuredPd = null;
    truthBuffer.length = 0;
    initPlantThermal();
    return status();
  };

  const setSpeed = (ticksPerSecond: number): SimStatus => {
    clock.setSpeed(ticksPerSecond);
    return status();
  };

  const setRunning = (nextRunning: boolean): SimStatus => {
    running = nextRunning;
    return status();
  };

  const latestTruth = (): PlantTruth | null => {
    const last = truthBuffer[truthBuffer.length - 1];
    return last === undefined ? null : structuredClone(last);
  };

  const truthHistory = (limit = 100): PlantTruth[] => {
    if (limit <= 0) return [];
    const slice = truthBuffer.slice(Math.max(0, truthBuffer.length - limit));
    return structuredClone(slice);
  };

  // Expose baseline PD constant usage to avoid unused import lint warnings if tree-shaken
  void BASELINE_PD;

  return {
    step,
    stepBatch,
    setScenario,
    reset,
    setSpeed,
    setRunning,
    status,
    latestTruth,
    truthHistory,
  };
}

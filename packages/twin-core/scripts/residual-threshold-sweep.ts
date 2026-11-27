/**
 * Reproducible residual-threshold sensitivity sweep for ADR-9 (measured vs modelled top-oil).
 *
 * Evaluates false-alarm counts on a 3-day perturbed-plant AT1 baseline (200 seeds) and
 * detection latency on an AT5 cooling-failure scenario across candidate thresholds
 * {6.0, 8.0, 10.0, 12.0} K.
 *
 * Run: pnpm --filter @twin/shared exec tsx ../../packages/twin-core/scripts/residual-threshold-sweep.ts
 */
import { createAlertEngine } from '../src/alerts';
import { ALERT_CONFIG_KEYS, buildAssetConfig, ours, withParam } from '../src/config';
import { resolveThermalParams, steadyThermalState, stepThermal } from '../src/thermal';
import { createTwin } from '../src/twin';

const SEEDS = 200;
const AT1_TICKS = 864; // 3 days at 5-min ticks
const AT5_TICKS = 72; // 6 hours at 5-min ticks
const DT_MIN = 5;
const THRESHOLDS_K = [6.0, 8.0, 10.0, 12.0];

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNormal(rand: () => number): () => number {
  return () => {
    const u1 = Math.max(1e-12, rand());
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rand());
  };
}

function tsAt(tick: number): string {
  return new Date(Date.parse('2026-01-15T00:00:00.000Z') + tick * DT_MIN * 60_000).toISOString();
}

function runForThreshold(thresholdK: number): void {
  const baseCfg = withParam(
    buildAssetConfig(),
    ALERT_CONFIG_KEYS.residualTopOilWarningK,
    ours(thresholdK, 'sweep'),
  );
  const twinThermal = resolveThermalParams(baseCfg);
  if (!twinThermal.ok) throw new Error('Expected resolved thermal params');

  let at1FalseRuns = 0;
  let at1FalseAlarms = 0;

  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const rand = makeRng(seed);
    const normal = makeNormal(rand);
    // Perturb plant thermal parameters slightly (+/-5% dthetaOrK, +/-8% tauOMin) per build-plan principle 6.
    const plantThermal = {
      ...twinThermal.value,
      dthetaOrK: twinThermal.value.dthetaOrK * (1 + (rand() - 0.5) * 0.1),
      tauOMin: twinThermal.value.tauOMin * (1 + (rand() - 0.5) * 0.16),
    };
    let plantState = steadyThermalState(plantThermal, { loadK: 0.72, ambientC: 20 });
    const twin = createTwin(baseCfg);
    const alerts = createAlertEngine(baseCfg);
    let runFalseAlarms = 0;

    for (let tick = 0; tick < AT1_TICKS; tick += 1) {
      const hour = (tick * DT_MIN) / 60;
      const dailySin = Math.sin((2 * Math.PI * hour) / 24);
      const loadK = 0.72 + 0.16 * dailySin;
      const ambientC = 20 + 4 * dailySin;
      plantState = stepThermal(plantThermal, plantState, { loadK, ambientC }, DT_MIN);
      const measuredTopOilC = plantState.topOilC + normal() * 0.8;

      const out = twin.step(
        {
          assetId: 'TR-01',
          ts: tsAt(tick),
          loadK,
          ambientC,
          topOilC: measuredTopOilC,
          gas: { H2: 12, CH4: 8, C2H6: 6, C2H4: 3, C2H2: 0, CO: 150, CO2: 1200 },
          pd: { qPc: 35, rateHz: 12 },
        },
        DT_MIN,
      );
      const step = alerts.step(out, DT_MIN);
      for (const raised of step.raised) {
        if (raised.ruleId === 'thermal.top_oil_residual.high') {
          runFalseAlarms += 1;
        }
      }
    }
    if (runFalseAlarms > 0) at1FalseRuns += 1;
    at1FalseAlarms += runFalseAlarms;
  }

  // AT5 cooling failure: partial fan loss increases plant dtheta_or by +35% (+17.7 K rated rise)
  // and oil time constant by +40% (ONAF -> degraded ONAN-like cooling) starting at tick 6.
  const latencies: number[] = [];
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const normal = makeNormal(makeRng(20_000 + seed));
    const healthyPlant = { ...twinThermal.value, dthetaOrK: twinThermal.value.dthetaOrK * 1.03 };
    const failedPlant = {
      ...twinThermal.value,
      dthetaOrK: twinThermal.value.dthetaOrK * 1.35,
      tauOMin: twinThermal.value.tauOMin * 1.4,
    };
    let plantState = steadyThermalState(healthyPlant, { loadK: 0.9, ambientC: 25 });
    const twin = createTwin(baseCfg);
    const alerts = createAlertEngine(baseCfg);
    let detectedTick: number | null = null;

    for (let tick = 0; tick < AT5_TICKS; tick += 1) {
      const activeParams = tick >= 6 ? failedPlant : healthyPlant;
      plantState = stepThermal(activeParams, plantState, { loadK: 0.9, ambientC: 25 }, DT_MIN);
      const measuredTopOilC = plantState.topOilC + normal() * 0.8;

      const out = twin.step(
        {
          assetId: 'TR-01',
          ts: tsAt(tick),
          loadK: 0.9,
          ambientC: 25,
          topOilC: measuredTopOilC,
          gas: { H2: 12, CH4: 8, C2H6: 6, C2H4: 3, C2H2: 0, CO: 150, CO2: 1200 },
          pd: { qPc: 35, rateHz: 12 },
        },
        DT_MIN,
      );
      const step = alerts.step(out, DT_MIN);
      if (
        detectedTick === null &&
        step.raised.some((a) => a.ruleId === 'thermal.top_oil_residual.high')
      ) {
        detectedTick = tick - 6; // ticks after cooling failure onset
      }
    }
    if (detectedTick !== null) latencies.push(detectedTick);
  }

  latencies.sort((a, b) => a - b);
  const medianTicks = latencies.length > 0 ? latencies[Math.floor(latencies.length / 2)]! : null;
  const medianMin = medianTicks === null ? 'n/a' : `${medianTicks * DT_MIN} min`;
  console.log(
    `threshold=${thresholdK.toFixed(1)}K | AT1_false_runs=${at1FalseRuns}/${SEEDS} (${at1FalseAlarms} alarms) | AT5_detected=${latencies.length}/${SEEDS} | AT5_median_latency=${medianTicks} ticks (${medianMin})`,
  );
}

for (const thresholdK of THRESHOLDS_K) {
  runForThreshold(thresholdK);
}

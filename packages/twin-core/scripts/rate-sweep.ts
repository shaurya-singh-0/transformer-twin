/**
 * Reproducible z-threshold sweep for ADR-7 (DGA online rate adaptation).
 *
 * Evaluates false Status 3 rates on a 3-day noisy normal baseline (AT1-like)
 * and detection latency on a developing thermal ramp (AT3-like) across
 * z in {1, 2, 3, 4, 5} over 200 deterministic seeds.
 *
 * Run: pnpm --filter @twin/shared exec tsx ../../packages/twin-core/scripts/rate-sweep.ts
 */
import type { GasKey } from '@twin/shared';
import { createDemoAssetConfig, ours, withParam } from '../src/config';
import { createDgaState, resolveDgaParams, stepDga } from '../src/dga';

const SEEDS = 200;
const AT1_TICKS = 864; // 3 days at 5-min ticks
const AT3_TICKS = 144; // 12 hours at 5-min ticks
const DT_MIN = 5;
const Z_VALUES = [1, 2, 3, 4, 5];

const BASELINE: Record<GasKey, number> = {
  H2: 12,
  CH4: 8,
  C2H6: 6,
  C2H4: 3,
  C2H2: 0,
  CO: 150,
  CO2: 1200,
};

// Mulberry32 deterministic PRNG + Box-Muller normal generator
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
    const u2 = rand();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
}

function runSweepForConfig(z: number, minSamples: number): void {
  let cfg = withParam(createDemoAssetConfig(), 'dga.rateZScore', ours(z, 'sweep'));
  cfg = withParam(cfg, 'dga.rateMinSamples', ours(minSamples, 'sweep'));
  const params = resolveDgaParams(cfg);

  let falseRuns = 0;
  let falseTicks = 0;
  let fullWindowFalseRuns = 0;
  let fullWindowFalseTicks = 0;
  const totalAt1Ticks = SEEDS * AT1_TICKS;

  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const normal = makeNormal(makeRng(seed));
    let state = createDgaState();
    let runHadFalse3 = false;
    let runHadFullFalse3 = false;

    for (let tick = 0; tick < AT1_TICKS; tick += 1) {
      // 15% relative measurement uncertainty (spec 4.2)
      const gas: Partial<Record<GasKey, number>> = {
        H2: Math.max(0, BASELINE.H2 * (1 + 0.15 * normal())),
        CH4: Math.max(0, BASELINE.CH4 * (1 + 0.15 * normal())),
        C2H6: Math.max(0, BASELINE.C2H6 * (1 + 0.15 * normal())),
        C2H4: Math.max(0, BASELINE.C2H4 * (1 + 0.15 * normal())),
        C2H2: 0,
        CO: Math.max(0, BASELINE.CO * (1 + 0.15 * normal())),
        CO2: Math.max(0, BASELINE.CO2 * (1 + 0.15 * normal())),
      };
      const step = stepDga(params, state, gas, DT_MIN);
      state = step.state;
      if (step.dga.overallStatus === 3) {
        falseTicks += 1;
        runHadFalse3 = true;
        if (tick + 1 >= params.rateWindowSamples) {
          fullWindowFalseTicks += 1;
          runHadFullFalse3 = true;
        }
      }
    }
    if (runHadFalse3) falseRuns += 1;
    if (runHadFullFalse3) fullWindowFalseRuns += 1;
  }

  // AT3-like developing thermal ramp: C2H4 +5 ppm/hr, CH4 +2 ppm/hr with 15% noise
  const latencies: number[] = [];
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const normal = makeNormal(makeRng(10_000 + seed));
    let state = createDgaState();
    let detectedAt: number | null = null;

    for (let tick = 0; tick < AT3_TICKS; tick += 1) {
      const hours = ((tick + 1) * DT_MIN) / 60;
      const c2h4True = BASELINE.C2H4 + 5 * hours;
      const ch4True = BASELINE.CH4 + 2 * hours;
      const gas: Partial<Record<GasKey, number>> = {
        H2: Math.max(0, BASELINE.H2 * (1 + 0.15 * normal())),
        CH4: Math.max(0, ch4True * (1 + 0.15 * normal())),
        C2H6: Math.max(0, BASELINE.C2H6 * (1 + 0.15 * normal())),
        C2H4: Math.max(0, c2h4True * (1 + 0.15 * normal())),
        C2H2: 0,
        CO: Math.max(0, BASELINE.CO * (1 + 0.15 * normal())),
        CO2: Math.max(0, BASELINE.CO2 * (1 + 0.15 * normal())),
      };
      const step = stepDga(params, state, gas, DT_MIN);
      state = step.state;
      if (detectedAt === null && step.diagnostics.perGasStatusDetails.C2H4?.t4Exceeded) {
        detectedAt = tick + 1;
      }
    }
    if (detectedAt !== null) latencies.push(detectedAt);
  }

  latencies.sort((a, b) => a - b);
  const medianLatency =
    latencies.length === 0 ? null : latencies[Math.floor(latencies.length / 2)]!;

  const falseRunPct = ((100 * falseRuns) / SEEDS).toFixed(1);
  const falseTickPct = ((100 * falseTicks) / totalAt1Ticks).toFixed(3);
  const fullTickPct = ((100 * fullWindowFalseTicks) / totalAt1Ticks).toFixed(3);
  const detectedPct = ((100 * latencies.length) / SEEDS).toFixed(1);

  console.log(
    `min=${minSamples} z=${z.toFixed(1)} | false runs: ${falseRuns}/${SEEDS} (${falseRunPct}%) [full-win: ${fullWindowFalseRuns}] | false ticks: ${falseTicks} (${falseTickPct}%) [full-win: ${fullWindowFalseTicks} (${fullTickPct}%)] | AT3 det: ${detectedPct}% (${medianLatency ?? 'n/a'} ticks)`,
  );
}

for (const minSamples of [3, 6]) {
  for (const z of Z_VALUES) {
    runSweepForConfig(z, minSamples);
  }
}

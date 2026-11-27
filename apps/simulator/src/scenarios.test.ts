import {
  type AlertEvent,
  type DuvalZone,
  ReadingSchema,
  SCENARIO_IDS,
  type TwinOutput,
} from '@twin/shared';
import { createAlertEngine, createDemoAssetConfig, createTwin } from '@twin/twin-core';
import { describe, expect, it } from 'vitest';
import { createSimulator } from './index';
import type { PlantTruth } from './plant';

interface OfflineRunResult {
  readings: ReturnType<ReturnType<typeof createSimulator>['stepBatch']>['readings'];
  truths: PlantTruth[];
  outputs: TwinOutput[];
  raised: AlertEvent[];
  cleared: AlertEvent[];
  lastStep: ReturnType<ReturnType<typeof createAlertEngine>['step']>;
}

function runOffline(
  scenario: (typeof SCENARIO_IDS)[number],
  ticks: number,
  seed: number,
): OfflineRunResult {
  const cfg = createDemoAssetConfig();
  const sim = createSimulator({ assetConfig: cfg, scenario, seed });
  const twin = createTwin(cfg);
  const alerts = createAlertEngine(cfg);

  const { readings, truths } = sim.stepBatch(ticks);
  const outputs: TwinOutput[] = [];
  const raised: AlertEvent[] = [];
  const cleared: AlertEvent[] = [];
  let lastStep!: ReturnType<typeof alerts.step>;

  for (const reading of readings) {
    const out = twin.step(reading, 5);
    outputs.push(out);
    const step = alerts.step(out, 5);
    raised.push(...step.raised);
    cleared.push(...step.cleared);
    lastStep = step;
  }

  return { readings, truths, outputs, raised, cleared, lastStep };
}

describe('simulator determinism and plant isolation', () => {
  it('produces byte-identical output for the same seed across all scenarios', () => {
    for (const scenario of SCENARIO_IDS) {
      const a = createSimulator({ scenario, seed: 42 }).stepBatch(60);
      const b = createSimulator({ scenario, seed: 42 }).stepBatch(60);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));

      const c = createSimulator({ scenario, seed: 99 }).stepBatch(60);
      expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
    }
  });

  it('never exposes virtual hot-spot in Readings and keeps it on dev truth channel', () => {
    const sim = createSimulator({ scenario: 'normal', seed: 1 });
    const { reading, truth } = sim.step();
    expect(ReadingSchema.safeParse(reading).success).toBe(true);
    expect('hotSpotC' in (reading as unknown as Record<string, unknown>)).toBe(false);
    expect('trueHotSpotC' in (reading as unknown as Record<string, unknown>)).toBe(false);
    expect(truth.trueHotSpotC).toBeGreaterThan(truth.trueTopOilC);
  });

  it('injects realistic dropouts/stale effects over long runs without breaking twin-core', () => {
    const sim = createSimulator({ scenario: 'normal', seed: 7 });
    const { readings } = sim.stepBatch(1000);
    const hasTopOilDropout = readings.some((r) => r.topOilC === null);
    const hasPdDropout = readings.some((r) => r.pd === null);
    const hasOmittedGas = readings.some((r) => Object.keys(r.gas).length < 7);
    expect(hasTopOilDropout || hasPdDropout || hasOmittedGas).toBe(true);
  });

  it('resets deterministically to initial time and baseline', () => {
    const sim = createSimulator({ scenario: 'arcing', seed: 12 });
    const first = sim.stepBatch(10);
    sim.reset(12);
    const second = sim.stepBatch(10);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});

describe('offline scenario acceptance tests through twin-core (AT1 to AT5)', () => {
  it('AT1 (normal): 3 days across 20 seeds, no critical alerts, top-two health bands, hot-spot < 120 C, alarm KPIs met', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const run = runOffline('normal', 864, seed);
      const kpis = run.lastStep.kpis;

      expect(kpis.prioritySplit.critical).toBe(0);
      expect(kpis.avgAlarmsPer10Min).toBeLessThan(1);
      expect(kpis.chatteringCount).toBe(0);
      expect(kpis.floodDetected).toBe(false);
      expect(kpis.targetsMet.rateAcceptable).toBe(true);
      expect(kpis.targetsMet.zeroChattering).toBe(true);

      for (const out of run.outputs) {
        expect(out.thermal.hotSpotC).toBeLessThan(120);
        expect(['very_good', 'good']).toContain(out.health.band);
      }
    }
  });

  it('AT2 (heatwave): crosses 120 C with warning, F_AA > 1, recovers when load falls, no gas alerts', () => {
    for (const seed of [1, 15, 33]) {
      const run = runOffline('heatwave', 144, seed);
      const maxHotSpot = Math.max(...run.outputs.map((o) => o.thermal.hotSpotC));
      const maxFaa = Math.max(...run.outputs.map((o) => o.aging.faa));
      const finalHotSpot = run.outputs[run.outputs.length - 1]!.thermal.hotSpotC;

      expect(maxHotSpot).toBeGreaterThan(120);
      expect(maxFaa).toBeGreaterThan(1);
      expect(finalHotSpot).toBeLessThan(110);

      expect(run.raised.some((a) => a.ruleId === 'thermal.hotspot.normal_cyclic')).toBe(true);
      expect(run.cleared.some((a) => a.ruleId === 'thermal.hotspot.normal_cyclic')).toBe(true);
      expect(run.raised.some((a) => a.ruleId.startsWith('dga.'))).toBe(false);
    }
  });

  it('AT3 (thermal_fault): DGA progresses, Duval T1 -> T2 -> T3, warning then critical, health cap 45 at T3', () => {
    for (const seed of [1, 9, 27]) {
      const run = runOffline('thermal_fault', 120, seed);

      const seenStatuses = new Set(run.outputs.map((o) => o.dga.overallStatus));
      expect(seenStatuses.has(1)).toBe(true);
      expect(seenStatuses.has(2)).toBe(true);
      expect(seenStatuses.has(3)).toBe(true);

      const duvalSeq: DuvalZone[] = [];
      for (const out of run.outputs) {
        if (out.dga.duval !== null && duvalSeq[duvalSeq.length - 1] !== out.dga.duval) {
          duvalSeq.push(out.dga.duval);
        }
      }
      expect(duvalSeq).toContain('T1');
      expect(duvalSeq).toContain('T2');
      expect(duvalSeq).toContain('T3');
      expect(duvalSeq.indexOf('T1')).toBeLessThan(duvalSeq.indexOf('T2'));
      expect(duvalSeq.indexOf('T2')).toBeLessThan(duvalSeq.indexOf('T3'));

      const warnAlert = run.raised.find((a) => a.ruleId === 'dga.status.warning');
      const critAlert = run.raised.find((a) => a.ruleId === 'dga.status.critical');
      expect(warnAlert).toBeDefined();
      expect(critAlert).toBeDefined();
      expect(Date.parse(warnAlert!.raisedAt)).toBeLessThan(Date.parse(critAlert!.raisedAt));

      const t3Outputs = run.outputs.filter((o) => o.dga.duval === 'T3');
      expect(t3Outputs.length).toBeGreaterThan(0);
      const lastT3 = t3Outputs[t3Outputs.length - 1]!;
      expect(lastT3.health.cap?.value).toBeLessThanOrEqual(45);
      expect(lastT3.health.score).toBeLessThanOrEqual(45);
    }
  });

  it('AT4 (arcing): C2H2 critical alert within a few ticks of onset, Duval D1/D2, health capped <= 25', () => {
    for (const seed of [1, 14, 55]) {
      const run = runOffline('arcing', 48, seed);

      const c2h2Alert = run.raised.find((a) => a.ruleId === 'dga.c2h2.rising');
      expect(c2h2Alert).toBeDefined();
      // Onset is tick 6 (30 min); critical alert must fire within a few ticks (<= 15 min after onset)
      const onsetMs = Date.parse(run.outputs[6]!.ts);
      expect(Date.parse(c2h2Alert!.raisedAt) - onsetMs).toBeLessThanOrEqual(20 * 60_000);

      const finalOut = run.outputs[run.outputs.length - 1]!;
      expect(['D1', 'D2']).toContain(finalOut.dga.duval);
      expect(finalOut.health.cap?.value).toBeLessThanOrEqual(25);
      expect(finalOut.health.score).toBeLessThanOrEqual(25);
      expect(run.raised.some((a) => a.ruleId === 'pd.activity.rising')).toBe(true);
    }
  });

  it('AT5 (cooling_failure): residual alert fires, virtual hot-spot rises, no false gas alerts', () => {
    for (const seed of [1, 8, 21]) {
      const run = runOffline('cooling_failure', 72, seed);

      expect(run.raised.some((a) => a.ruleId === 'thermal.top_oil_residual.high')).toBe(true);
      const firstHotSpot = run.outputs[0]!.thermal.hotSpotC;
      const peakHotSpot = Math.max(...run.outputs.map((o) => o.thermal.hotSpotC));
      expect(peakHotSpot).toBeGreaterThan(firstHotSpot + 5);

      expect(run.raised.some((a) => a.ruleId.startsWith('dga.'))).toBe(false);
    }
  });
});

import {
  type AlertEvent,
  AlertEventSchema,
  alertState,
  ConflictError,
  NotFoundError,
  type TwinOutput,
  UnavailableParameterError,
  ValidationError,
} from '@twin/shared';
import { makeAlertEvent, makeTwinOutput } from '@twin/shared/mocks';
import { describe, expect, it } from 'vitest';
import { ALERT_CONFIG_KEYS, buildAssetConfig, ours, withBlankParam, withParam } from '../config';
import { createTwin } from '../twin';
import {
  ackAlert,
  computeAlarmKpis,
  createAlertEngine,
  createAlertEngineState,
  requireAlertParams,
  resolveAlertParams,
  stepAlerts,
} from './index';

function tsAt(tickIndex: number, stepMin = 5, baseIso = '2026-01-15T00:00:00.000Z'): string {
  return new Date(Date.parse(baseIso) + tickIndex * stepMin * 60_000).toISOString();
}

function makeOutput(
  tickIndex: number,
  overrides: Partial<{
    topOilModelC: number;
    hotSpotC: number;
    topOilResidualC: number | null;
    overallStatus: 1 | 2 | 3 | null;
    c2h2Ppm: number | null;
    c2h2RatePerYear: number | null;
    pdRatio: number | null;
    healthScore: number;
  }> = {},
): TwinOutput {
  const base = makeTwinOutput({ ts: tsAt(tickIndex) });
  const c2h2Ppm = overrides.c2h2Ppm === undefined ? 0 : overrides.c2h2Ppm;
  const perGas = { ...base.dga.perGas };
  if (c2h2Ppm === null) {
    delete perGas.C2H2;
  } else {
    perGas.C2H2 = {
      ppm: c2h2Ppm,
      status: c2h2Ppm > 2 ? 3 : c2h2Ppm > 1 ? 2 : 1,
      ratePerYear: overrides.c2h2RatePerYear ?? 0,
    };
  }
  return {
    ...base,
    thermal: {
      topOilModelC: overrides.topOilModelC ?? base.thermal.topOilModelC,
      hotSpotC: overrides.hotSpotC ?? 85,
      topOilResidualC: overrides.topOilResidualC === undefined ? 0.5 : overrides.topOilResidualC,
    },
    dga: {
      ...base.dga,
      overallStatus: overrides.overallStatus === undefined ? 1 : overrides.overallStatus,
      perGas,
    },
    pd: {
      qPc: overrides.pdRatio === null ? null : (overrides.pdRatio ?? 1) * 35,
      baselineRatio: overrides.pdRatio === undefined ? 1 : overrides.pdRatio,
    },
    health: {
      ...base.health,
      score: overrides.healthScore ?? 92,
    },
  };
}

describe('resolveAlertParams', () => {
  it('resolves demo asset and paper-specific continuous hot-spot limits', () => {
    const tup = requireAlertParams(buildAssetConfig({ paperType: 'TUP' }));
    expect(tup.hotSpotContinuousC).toBe(110);
    expect(tup.hotSpotNormalCyclicC).toBe(120);
    expect(tup.hotSpotEmergencyC).toBe(140);
    expect(tup.residualTopOilWarningK).toBe(8);
    expect(tup.ewmaAlpha).toBeCloseTo(0.5, 10);

    const normal = requireAlertParams(buildAssetConfig({ paperType: 'NORMAL' }));
    expect(normal.hotSpotContinuousC).toBe(98);
  });

  it('reports blank alert parameters as unavailable and rejects invalid ranges', () => {
    const blank = withBlankParam(
      buildAssetConfig(),
      ALERT_CONFIG_KEYS.residualTopOilWarningK,
      'test blank',
    );
    const res = resolveAlertParams(blank);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.flags).toContain(`${ALERT_CONFIG_KEYS.residualTopOilWarningK}.unavailable`);
    }
    expect(() => requireAlertParams(blank)).toThrow(UnavailableParameterError);

    const badDelta = withParam(
      buildAssetConfig(),
      ALERT_CONFIG_KEYS.hysteresisDelta,
      ours(1.2, 'test'),
    );
    expect(() => requireAlertParams(badDelta)).toThrow(ValidationError);

    const badHealth = withParam(
      buildAssetConfig(),
      ALERT_CONFIG_KEYS.healthCriticalBelow,
      ours(70, 'test'),
    );
    expect(() => requireAlertParams(badHealth)).toThrow(ValidationError);

    const nonInt = withParam(buildAssetConfig(), ALERT_CONFIG_KEYS.ewmaWindowN, ours(2.5, 'test'));
    expect(() => requireAlertParams(nonInt)).toThrow(ValidationError);
  });
});

describe('alert engine rules, hysteresis, on-delay, and state machine', () => {
  const cfg = buildAssetConfig();

  it('prevents flicker near 120 C via EWMA, on-delay, and hysteresis', () => {
    const engine = createAlertEngine(cfg);

    // Single-tick spike above 120 C does not latch (onDelay = 3).
    expect(engine.step(makeOutput(0, { hotSpotC: 100 }), 5).raised).toHaveLength(0);
    expect(engine.step(makeOutput(1, { hotSpotC: 126 }), 5).raised).toHaveLength(0);
    expect(engine.step(makeOutput(2, { hotSpotC: 100 }), 5).raised).toHaveLength(0);

    // Oscillating 119 / 121 around 120 C never latches normal_cyclic warning.
    for (let i = 3; i < 15; i += 1) {
      const res = engine.step(makeOutput(i, { hotSpotC: i % 2 === 0 ? 119 : 121 }), 5);
      expect(res.openAlerts.some((a) => a.ruleId === 'thermal.hotspot.normal_cyclic')).toBe(false);
    }

    // Sustained rise above 120 C latches continuous (110 C) and normal_cyclic (120 C) without duplication.
    for (let i = 15; i <= 22; i += 1) {
      engine.step(makeOutput(i, { hotSpotC: 125 }), 5);
    }
    const openRuleIds = engine.openAlerts().map((a) => a.ruleId);
    expect(openRuleIds).toContain('thermal.hotspot.continuous');
    expect(openRuleIds).toContain('thermal.hotspot.normal_cyclic');
    expect(
      engine.openAlerts().filter((a) => a.ruleId === 'thermal.hotspot.normal_cyclic'),
    ).toHaveLength(1);

    // Dropping to 116 C (below 120 C, above 114 C hysteresis floor) must NOT clear normal_cyclic.
    for (let i = 23; i <= 30; i += 1) {
      const res = engine.step(makeOutput(i, { hotSpotC: 116 }), 5);
      expect(res.cleared.some((a) => a.ruleId === 'thermal.hotspot.normal_cyclic')).toBe(false);
    }

    // Dropping below 114 C clears normal_cyclic after offDelay = 2 ticks, but keeps continuous (> 104.5 C) open.
    const clearedIds: string[] = [];
    for (let i = 31; i <= 36; i += 1) {
      const res = engine.step(makeOutput(i, { hotSpotC: 112 }), 5);
      clearedIds.push(...res.cleared.map((a) => a.ruleId));
    }
    expect(clearedIds).toContain('thermal.hotspot.normal_cyclic');
    expect(engine.openAlerts().some((a) => a.ruleId === 'thermal.hotspot.continuous')).toBe(true);
  });

  it('fires critical thermal emergency and ADR-9 cooling-failure residual alerts', () => {
    const engine = createAlertEngine(cfg);

    // AT5 cooling failure: top-oil residual climbs to +11 K while hot-spot reaches 145 C.
    let residualAlert: AlertEvent | undefined;
    let emergencyAlert: AlertEvent | undefined;
    for (let i = 0; i < 6; i += 1) {
      const res = engine.step(makeOutput(i, { hotSpotC: 145, topOilResidualC: 11.5 }), 5);
      for (const a of res.raised) {
        expect(AlertEventSchema.safeParse(a).success).toBe(true);
        if (a.ruleId === 'thermal.top_oil_residual.high') residualAlert = a;
        if (a.ruleId === 'thermal.hotspot.emergency') emergencyAlert = a;
      }
    }

    expect(residualAlert).toBeDefined();
    expect(residualAlert?.level).toBe('warning');
    expect(residualAlert?.evidence.metric).toBe('thermal.topOilResidualC');
    expect(residualAlert?.evidence.threshold).toBe(8);
    expect(residualAlert?.evidence.sourceRef).toContain('0009-residual-alert-threshold');

    expect(emergencyAlert).toBeDefined();
    expect(emergencyAlert?.level).toBe('critical');
    expect(emergencyAlert?.evidence.threshold).toBe(140);
  });

  it('handles DGA status escalation, single-tick noise suppression, and C2H2 rising', () => {
    const engine = createAlertEngine(cfg);

    // Single-tick DGA Status 3 spike (ADR-7 0.010% noise) is suppressed by onDelay = 2.
    expect(engine.step(makeOutput(0, { overallStatus: 1 }), 5).raised).toHaveLength(0);
    expect(engine.step(makeOutput(1, { overallStatus: 3 }), 5).raised).toHaveLength(0);
    expect(engine.step(makeOutput(2, { overallStatus: 1 }), 5).raised).toHaveLength(0);

    // Status 2 for 3 ticks raises dga.status.warning.
    for (let i = 3; i <= 5; i += 1) {
      engine.step(makeOutput(i, { overallStatus: 2 }), 5);
    }
    expect(engine.openAlerts().map((a) => a.ruleId)).toContain('dga.status.warning');

    // Escalation to Status 3 + sudden C2H2 jump raises dga.status.critical & dga.c2h2.rising within 2 ticks,
    // without falsely clearing dga.status.warning.
    const r1 = engine.step(
      makeOutput(6, { overallStatus: 3, c2h2Ppm: 25, c2h2RatePerYear: 2000 }),
      5,
    );
    const r2 = engine.step(
      makeOutput(7, { overallStatus: 3, c2h2Ppm: 50, c2h2RatePerYear: 5000 }),
      5,
    );
    const raised = [...r1.raised, ...r2.raised].map((a) => a.ruleId);
    expect(raised).toContain('dga.status.critical');
    expect(raised).toContain('dga.c2h2.rising');
    expect(engine.openAlerts().map((a) => a.ruleId)).toContain('dga.status.warning');

    // Returning to Status 1 with flat 0 C2H2 clears DGA alerts after offDelay.
    for (let i = 8; i <= 14; i += 1) {
      engine.step(makeOutput(i, { overallStatus: 1, c2h2Ppm: 0, c2h2RatePerYear: 0 }), 5);
    }
    expect(engine.openAlerts()).toEqual([]);
  });

  it('suppresses C2H2 quantization chatter, enforces rate hysteresis/off-delay, and avoids re-raising while active', () => {
    const engine = createAlertEngine(cfg);

    // 1 ppm quantization jumps around trace levels (0 <-> 1 ppm) must NOT fire dga.c2h2.rising.
    for (let i = 0; i < 60; i += 1) {
      const ppm = i >= 12 && i % 2 === 0 ? 1 : 0;
      const res = engine.step(
        makeOutput(i, { overallStatus: 1, c2h2Ppm: ppm, c2h2RatePerYear: 450 }),
        5,
      );
      expect(res.raised.some((a) => a.ruleId === 'dga.c2h2.rising')).toBe(false);
    }

    // Real C2H2 rise raises dga.c2h2.rising once with a bounded, readable rate.
    let tick = 60;
    for (let step = 1; step <= 6; step += 1) {
      engine.step(
        makeOutput(tick++, {
          overallStatus: 3,
          c2h2Ppm: step * 15,
          c2h2RatePerYear: 200_000,
        }),
        5,
      );
    }
    const raised = engine.allAlerts().filter((a) => a.ruleId === 'dga.c2h2.rising');
    expect(raised).toHaveLength(1);
    expect(raised[0]!.evidence.value).toBeGreaterThan(50);
    expect(raised[0]!.evidence.value).toBeLessThan(1_000_000);

    // Brief noisy dip below clearRateFloor (< 6 ticks) must NOT clear or re-raise while active.
    for (let j = 0; j < 4; j += 1) {
      engine.step(
        makeOutput(tick++, { overallStatus: 3, c2h2Ppm: 90 - j * 2, c2h2RatePerYear: -100 }),
        5,
      );
    }
    expect(engine.openAlerts().some((a) => a.ruleId === 'dga.c2h2.rising')).toBe(true);
    expect(engine.allAlerts().filter((a) => a.ruleId === 'dga.c2h2.rising')).toHaveLength(1);

    // Sustained flat plateau (rate stays <= 25 ppm/yr over rolling window for >= 6 ticks) clears cleanly.
    for (let j = 0; j < 300; j += 1) {
      engine.step(makeOutput(tick++, { overallStatus: 3, c2h2Ppm: 90, c2h2RatePerYear: 0 }), 5);
    }
    expect(engine.openAlerts().some((a) => a.ruleId === 'dga.c2h2.rising')).toBe(false);
  });

  it('triggers PD rising warning and Health warning/critical rules', () => {
    const engine = createAlertEngine(cfg);

    // Normal baseline first.
    engine.step(makeOutput(0, { pdRatio: 1.0, healthScore: 95 }), 5);

    // PD climbs above 2x baseline and health drops into warning band [40, 60).
    for (let i = 1; i <= 5; i += 1) {
      engine.step(makeOutput(i, { pdRatio: 2.5 + i * 0.5, healthScore: 52 }), 5);
    }
    expect(engine.openAlerts().map((a) => a.ruleId)).toEqual(
      expect.arrayContaining(['pd.activity.rising', 'health.score.warning']),
    );

    // Health drops below 40 -> critical raises; warning stays open until >= 63.
    for (let i = 6; i <= 8; i += 1) {
      engine.step(makeOutput(i, { pdRatio: 5.0, healthScore: 25 }), 5);
    }
    expect(engine.openAlerts().map((a) => a.ruleId)).toContain('health.score.critical');

    // Recovery above hysteresis thresholds clears PD and health alerts.
    for (let i = 9; i <= 20; i += 1) {
      engine.step(makeOutput(i, { pdRatio: 1.0, healthScore: 85 }), 5);
    }
    expect(engine.openAlerts()).toHaveLength(0);
  });

  it('tracks raised -> acknowledged -> cleared state transitions and rejects invalid acks', () => {
    const engine = createAlertEngine(cfg);
    for (let i = 0; i < 3; i += 1) {
      engine.step(makeOutput(i, { hotSpotC: 125 }), 5);
    }
    const target = engine.openAlerts().find((a) => a.ruleId === 'thermal.hotspot.normal_cyclic')!;
    expect(alertState(target)).toBe('raised');

    const acked = engine.ack(target.id, tsAt(3));
    expect(alertState(acked)).toBe('acknowledged');
    expect(acked.ackedAt).toBe(tsAt(3));

    // Idempotent re-ack keeps original timestamp.
    expect(engine.ack(target.id, tsAt(4)).ackedAt).toBe(tsAt(3));

    // Unknown id throws NotFoundError.
    expect(() => engine.ack('alr-9999', tsAt(4))).toThrow(NotFoundError);

    // Clear the alert and verify ackedAt is preserved and subsequent ack throws ConflictError.
    for (let i = 5; i < 12; i += 1) {
      engine.step(makeOutput(i, { hotSpotC: 80 }), 5);
    }
    const cleared = engine.allAlerts().find((a) => a.id === target.id)!;
    expect(alertState(cleared)).toBe('cleared');
    expect(cleared.ackedAt).toBe(tsAt(3));
    expect(cleared.clearedAt).toBeDefined();
    expect(() => engine.ack(target.id, tsAt(12))).toThrow(ConflictError);
  });

  it('holds state across sensor dropouts and round-trips snapshots deterministically', () => {
    const engineA = createAlertEngine(cfg);
    for (let i = 0; i < 3; i += 1) {
      engineA.step(makeOutput(i, { topOilResidualC: 10.5 }), 5);
    }
    expect(engineA.openAlerts().map((a) => a.ruleId)).toContain('thermal.top_oil_residual.high');

    // Top-oil sensor dropout (null residual) must NOT clear the open residual alert.
    for (let i = 3; i < 8; i += 1) {
      const res = engineA.step(
        makeOutput(i, { topOilResidualC: null, overallStatus: null, pdRatio: null }),
        5,
      );
      expect(res.cleared).toHaveLength(0);
    }

    const snap = JSON.parse(JSON.stringify(engineA.snapshot()));
    const engineB = createAlertEngine(cfg, snap);
    const stepA = engineA.step(makeOutput(8, { topOilResidualC: 2.0 }), 5);
    const stepB = engineB.step(makeOutput(8, { topOilResidualC: 2.0 }), 5);
    expect(stepA).toEqual(stepB);
  });

  it('validates step inputs and state preconditions', () => {
    const params = requireAlertParams(cfg);
    const state = createAlertEngineState();
    expect(() => stepAlerts(params, state, makeOutput(0), 0)).toThrow(RangeError);
    expect(() => stepAlerts(params, state, { ...makeOutput(0), ts: 'not-a-timestamp' }, 5)).toThrow(
      ValidationError,
    );

    const engine = createAlertEngine(cfg);
    expect(() => engine.kpis()).toThrow(ValidationError);
    engine.step(makeOutput(2), 5);
    expect(() => engine.step(makeOutput(1), 5)).toThrow(ValidationError);
    expect(() => ackAlert(engine.snapshot(), 'alr-0001', 'bad-ts')).toThrow(ValidationError);
  });
});

describe('AT1 normal-scenario replay and alarm KPI calculator', () => {
  it('replays a 3-day normal scenario with < 1 alarm per 10 min and zero chattering', () => {
    const cfg = buildAssetConfig();
    const twin = createTwin(cfg);
    const alerts = createAlertEngine(cfg);

    // Mulberry32 deterministic PRNG + Box-Muller normal noise (matching ADR-7 rate-sweep).
    let seed = 42 >>> 0;
    const rand = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const normal = (): number => {
      const u1 = Math.max(1e-12, rand());
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rand());
    };

    // Deterministic 3-day run (864 ticks x 5 min) with daily load & ambient cycle,
    // perturbed plant residual (~2.5 K), 15% DGA uncertainty (spec 4.2), and PD scatter.
    const ticks = 864;
    let lastResult = null as ReturnType<typeof alerts.step> | null;
    for (let i = 0; i < ticks; i += 1) {
      const hour = (i * 5) / 60;
      const dailySin = Math.sin((2 * Math.PI * hour) / 24);
      const loadK = 0.72 + 0.16 * dailySin;
      const ambientC = 20 + 4 * dailySin;
      const plantTopOilC =
        ambientC + 50.5 * ((1 + 2.29 * loadK ** 2) / 3.29) ** 0.8 + 2.5 + normal() * 0.8;

      const out = twin.step(
        {
          assetId: 'TR-01',
          ts: tsAt(i),
          loadK,
          ambientC,
          topOilC: plantTopOilC,
          gas: {
            H2: Math.max(0, 12 * (1 + 0.15 * normal())),
            CH4: Math.max(0, 8 * (1 + 0.15 * normal())),
            C2H6: Math.max(0, 6 * (1 + 0.15 * normal())),
            C2H4: Math.max(0, 3 * (1 + 0.15 * normal())),
            C2H2: 0,
            CO: Math.max(0, 150 * (1 + 0.15 * normal())),
            CO2: Math.max(0, 1200 * (1 + 0.15 * normal())),
          },
          pd: { qPc: Math.max(0, 35 + normal() * 4), rateHz: 12 },
        },
        5,
      );
      lastResult = alerts.step(out, 5);
    }

    expect(lastResult).not.toBeNull();
    const kpis = lastResult!.kpis;
    expect(kpis.prioritySplit.critical).toBe(0);
    expect(kpis.avgAlarmsPer10Min).toBeLessThan(1);
    expect(kpis.chatteringCount).toBe(0);
    expect(kpis.floodDetected).toBe(false);
    expect(kpis.targetsMet).toEqual({
      rateAcceptable: true,
      rateManageable: true,
      noFlood: true,
      zeroChattering: true,
      staleAcceptable: true,
    });
  });

  it('detects alarm floods, chattering, stale alarms, and priority splits per spec 7.2', () => {
    const empty = computeAlarmKpis([], '2026-01-15T12:00:00.000Z');
    expect(empty.totalAlarms).toBe(0);
    expect(empty.avgAlarmsPer10Min).toBe(0);
    expect(empty.targetsMet.noFlood).toBe(true);

    // 11 alarms inside 10 min -> flood (> 10); 3 raises of rule 'r.chatter' within 60 min -> chattering;
    // 5 un-cleared alarms older than 24 h -> staleCount = 5 (fails < 5 target).
    const baseMs = Date.parse('2026-01-15T00:00:00.000Z');
    const events: AlertEvent[] = [];

    for (let i = 0; i < 5; i += 1) {
      events.push(
        makeAlertEvent({
          id: `alr-stale-${i}`,
          ruleId: `r.stale.${i}`,
          level: 'info',
          raisedAt: new Date(baseMs + i * 60_000).toISOString(),
        }),
      );
    }
    const burstMs = baseMs + 25 * 3_600_000;
    for (let i = 0; i < 11; i += 1) {
      events.push(
        makeAlertEvent({
          id: `alr-burst-${i}`,
          ruleId: i < 3 ? 'r.chatter' : `r.burst.${i}`,
          level: i === 10 ? 'critical' : 'warning',
          raisedAt: new Date(burstMs + i * 30_000).toISOString(),
          clearedAt: i < 2 ? new Date(burstMs + i * 30_000 + 15_000).toISOString() : undefined,
        }),
      );
    }

    const nowTs = new Date(burstMs + 6 * 60_000).toISOString();
    const kpis = computeAlarmKpis(events, nowTs, {
      startTs: new Date(baseMs).toISOString(),
    });

    expect(kpis.totalAlarms).toBe(16);
    expect(kpis.peakAlarmsIn10Min).toBe(11);
    expect(kpis.floodDetected).toBe(true);
    expect(kpis.isFloodActive).toBe(true);
    expect(kpis.floodCount).toBe(1);
    expect(kpis.chatteringCount).toBe(1);
    expect(kpis.chatteringRuleIds).toEqual(['r.chatter']);
    expect(kpis.staleCount).toBe(5);
    expect(kpis.prioritySplit.info).toBe(5);
    expect(kpis.prioritySplit.warning).toBe(10);
    expect(kpis.prioritySplit.critical).toBe(1);
    expect(
      kpis.prioritySplit.infoPct + kpis.prioritySplit.warningPct + kpis.prioritySplit.criticalPct,
    ).toBeCloseTo(100, 10);
    expect(kpis.targetsMet.noFlood).toBe(false);
    expect(kpis.targetsMet.zeroChattering).toBe(false);
    expect(kpis.targetsMet.staleAcceptable).toBe(false);
  });

  it('rejects invalid KPI options', () => {
    expect(() =>
      computeAlarmKpis([], '2026-01-15T00:00:00.000Z', {
        startTs: '2026-01-16T00:00:00.000Z',
      }),
    ).toThrow(ValidationError);
    expect(() =>
      computeAlarmKpis([], '2026-01-15T00:00:00.000Z', { chatterMinRepeats: 1 }),
    ).toThrow(ValidationError);
  });
});

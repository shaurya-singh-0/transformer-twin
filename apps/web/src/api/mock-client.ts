import {
  addMinutes,
  type AlertEvent,
  alertState,
  type AlertsQuery,
  type AssetConfig,
  clamp,
  type ExplainEntry,
  type GasKey,
  type HistoryPoint,
  type HistoryQuery,
  type MetricId,
  roundTo,
  type ScenarioId,
  type SimStatus,
  type Tick,
  type WhatIfScenario,
} from '@twin/shared';
import {
  makeAlertEvent,
  makeAssetConfig,
  makeExplainEntry,
  makeReading,
  makeSimStatus,
  makeTwinOutput,
  makeWhatIfResult,
  MOCK_ASSET_ID,
  MOCK_TS,
} from '@twin/shared/mocks';
import type {
  SimFastForwardRequest,
  SimStepRequest,
  StreamCallbacks,
  TwinApiClient,
} from './types';

export interface MockApiOptions {
  initialScenario?: ScenarioId;
  autoTick?: boolean;
  ticksPerSecond?: number;
}

const EXPLAIN_META: Partial<
  Record<MetricId, { label: string; unit?: string; formula: string; tag: 'verified' | 'ours' }>
> = {
  'thermal.hotSpotC': {
    label: 'Virtual winding hot-spot temperature',
    unit: '°C',
    formula: 'theta_h = theta_o + dtheta_h1 - dtheta_h2 (virtual sensing; never directly measured)',
    tag: 'verified',
  },
  'thermal.topOilModelC': {
    label: 'Modelled top-oil temperature',
    unit: '°C',
    formula:
      'theta_o[n] = theta_o[n-1] + (theta_o_inf - theta_o[n-1]) * (1 - exp(-dt/(k11*tau_o)))',
    tag: 'verified',
  },
  'thermal.topOilResidualC': {
    label: 'Top-oil residual (measured - modelled)',
    unit: 'K',
    formula: 'residual = topOilC_measured - topOilModelC',
    tag: 'ours',
  },
  'aging.faa': {
    label: 'Aging acceleration factor (F_AA)',
    unit: 'pu',
    formula: 'F_AA = exp(15000 / 383 - 15000 / (theta_h + 273)) for TUP paper',
    tag: 'verified',
  },
  'aging.lolPct': {
    label: 'Cumulative loss of life',
    unit: '%',
    formula: 'LOL% += (F_AA * dt_hours / L_normal) * 100',
    tag: 'verified',
  },
  'aging.rulHours': {
    label: 'Remaining useful life',
    unit: 'h',
    formula: 'RUL = L_normal * (1 - LOL% / 100) / max(F_AA, eps)',
    tag: 'ours',
  },
  'health.score': {
    label: 'Composite Health Index',
    unit: '/ 100',
    formula: 'min(0.40*gas + 0.20*thermal + 0.20*life + 0.20*pd, cap)',
    tag: 'ours',
  },
  'health.cap': {
    label: 'Health override cap',
    unit: '/ 100',
    formula:
      'Cap 25 on Duval D2+rising C2H2, hotSpot > 140°C, or C2H2 >= limit; Cap 45 on T3/D1 > S2 or hotSpot > 120°C',
    tag: 'ours',
  },
};

function buildMockTick(stepIdx: number, scenario: ScenarioId, ts: string): Tick {
  const phase = (stepIdx * Math.PI) / 18;
  const loadK =
    scenario === 'heatwave'
      ? roundTo(clamp(1.12 + 0.14 * Math.sin(phase), 0.6, 1.32), 2)
      : roundTo(clamp(0.76 + 0.16 * Math.sin(phase), 0.45, 1.05), 2);
  const ambientC =
    scenario === 'heatwave'
      ? roundTo(36 + 3 * Math.sin(phase), 1)
      : roundTo(18 + 4 * Math.sin(phase), 1);

  const topOilModelC =
    scenario === 'heatwave'
      ? roundTo(84 + 7 * Math.sin(phase), 1)
      : roundTo(57 + 5 * Math.sin(phase), 1);
  const topOilResidualC =
    scenario === 'cooling_failure' && stepIdx >= 3 ? roundTo(9.2 + 0.4 * Math.sin(phase), 1) : 0.4;
  const topOilC = roundTo(topOilModelC + topOilResidualC, 1);

  const hotSpotC =
    scenario === 'heatwave'
      ? roundTo(123.5 + 4 * Math.sin(phase), 1)
      : roundTo(topOilModelC + 14 + 4 * loadK, 1);

  const faa =
    hotSpotC >= 120
      ? roundTo(2.4 + (hotSpotC - 120) * 0.25, 2)
      : roundTo(clamp(0.15 + Math.max(0, hotSpotC - 65) * 0.02, 0.08, 1.5), 2);

  const lolPct = roundTo(0.8 + stepIdx * 0.002 * faa, 3);
  const rulHours = Math.round(180000 * (1 - lolPct / 100));

  const isArcing = scenario === 'arcing' && stepIdx >= 2;
  const isThermalFault = scenario === 'thermal_fault' && stepIdx >= 2;

  const baseGases: Record<GasKey, { ppm: number; status: 1 | 2 | 3; ratePerYear: number }> = {
    H2: {
      ppm: isArcing ? roundTo(220 + stepIdx * 18, 1) : roundTo(14 + stepIdx * 0.2, 1),
      status: isArcing ? 3 : 1,
      ratePerYear: isArcing ? 3200 : 1.8,
    },
    CH4: {
      ppm: isThermalFault
        ? roundTo(80 + stepIdx * 6, 1)
        : isArcing
          ? 95
          : roundTo(9 + stepIdx * 0.1, 1),
      status: isThermalFault ? 2 : isArcing ? 2 : 1,
      ratePerYear: isThermalFault ? 420 : 0.7,
    },
    C2H6: {
      ppm: isThermalFault ? roundTo(45 + stepIdx * 3, 1) : 7,
      status: 1,
      ratePerYear: isThermalFault ? 180 : 0.4,
    },
    C2H4: {
      ppm: isThermalFault ? roundTo(160 + stepIdx * 14, 1) : isArcing ? 64 : 4,
      status: isThermalFault ? 3 : isArcing ? 2 : 1,
      ratePerYear: isThermalFault ? 1400 : 0.3,
    },
    C2H2: {
      ppm: isArcing ? roundTo(42 + stepIdx * 7, 1) : 0,
      status: isArcing ? 3 : 1,
      ratePerYear: isArcing ? 950 : 0,
    },
    CO: { ppm: roundTo(155 + stepIdx * 0.4, 1), status: 1, ratePerYear: 12 },
    CO2: { ppm: roundTo(1210 + stepIdx * 2, 1), status: 1, ratePerYear: 55 },
  };

  const tdcg = roundTo(
    baseGases.H2.ppm +
      baseGases.CH4.ppm +
      baseGases.C2H6.ppm +
      baseGases.C2H4.ppm +
      baseGases.C2H2.ppm +
      baseGases.CO.ppm,
    1,
  );

  const gasSub = isArcing ? 18 : isThermalFault ? 42 : 95;
  const thermalSub = hotSpotC >= 120 ? 48 : scenario === 'cooling_failure' ? 68 : 90;
  const lifeSub = 93;
  const pdQPc = isArcing ? Math.round(3800 + stepIdx * 140) : Math.round(34 + 6 * Math.sin(phase));
  const pdBaselineRatio = roundTo(pdQPc / 35, 2);
  const pdSub = isArcing ? 18 : 90;

  let cap: { value: number; reason: string } | null = null;
  if (isArcing) {
    cap = { value: 25, reason: 'Acetylene at or above Table 2 limit / Duval D2 with rising C2H2' };
  } else if (isThermalFault || hotSpotC > 120) {
    cap = {
      value: 45,
      reason:
        hotSpotC > 120 ? 'Virtual hot-spot exceeded 120 °C limit' : 'Duval T3 with Status 3 gas',
    };
  }

  const weightedScore = roundTo(gasSub * 0.4 + thermalSub * 0.2 + lifeSub * 0.2 + pdSub * 0.2, 1);
  const score = cap ? Math.min(weightedScore, cap.value) : weightedScore;
  const band =
    score >= 85
      ? 'very_good'
      : score >= 70
        ? 'good'
        : score >= 50
          ? 'fair'
          : score >= 30
            ? 'poor'
            : 'very_poor';

  const reading = makeReading({
    ts,
    loadK,
    ambientC,
    topOilC,
    gas: {
      H2: baseGases.H2.ppm,
      CH4: baseGases.CH4.ppm,
      C2H6: baseGases.C2H6.ppm,
      C2H4: baseGases.C2H4.ppm,
      C2H2: baseGases.C2H2.ppm,
      CO: baseGases.CO.ppm,
      CO2: baseGases.CO2.ppm,
    },
    pd: { qPc: pdQPc, rateHz: isArcing ? 260 : 12 },
  });

  const output = makeTwinOutput({
    ts,
    thermal: { topOilModelC, hotSpotC, topOilResidualC },
    aging: { faa, lolPct, rulHours },
    dga: {
      overallStatus: isArcing || isThermalFault ? 3 : 1,
      perGas: baseGases,
      tdcg,
      duval: isArcing ? 'D2' : isThermalFault ? 'T3' : null,
      iecCases: isArcing ? ['D2'] : isThermalFault ? ['T3'] : [],
    },
    pd: { qPc: pdQPc, baselineRatio: pdBaselineRatio },
    health: {
      score,
      band,
      sub: { gas: gasSub, thermal: thermalSub, life: lifeSub, pd: pdSub },
      cap,
    },
    forecast: {
      rulHoursProjected: rulHours,
      projectedFaa: faa,
      gasTimeToLimit: {},
      healthTrend: {
        slopePerHour: isArcing ? -4.2 : -0.05,
        slopePerDay: isArcing ? -100.8 : -1.2,
        sampleCount: 12,
        projectedIn24h: roundTo(clamp(score + (isArcing ? -25 : -0.5), 0, 100), 1),
        projectedIn7d: roundTo(clamp(score + (isArcing ? -80 : -2), 0, 100), 1),
        label: 'if the trend continues',
      },
    },
    flags: [],
  });

  return { reading, output };
}

export function createMockApiClient(options: MockApiOptions = {}): TwinApiClient {
  let scenario: ScenarioId = options.initialScenario ?? 'normal';
  let seed = 1;
  let ticksPerSecond = options.ticksPerSecond ?? 1;
  let running = options.autoTick ?? true;
  let stepIdx = 0;
  let simTime = MOCK_TS;

  const assetConfig: AssetConfig = makeAssetConfig({
    name: 'Transformer TR-01 (mock simulated)',
  });

  const ticks: Tick[] = [];
  const alerts: AlertEvent[] = [];
  const subscribers = new Set<StreamCallbacks>();
  let timer: ReturnType<typeof setInterval> | null = null;

  function seedInitialTicks(): void {
    ticks.length = 0;
    alerts.length = 0;
    for (let i = 0; i < 12; i += 1) {
      const ts = addMinutes(MOCK_TS, i * 5);
      stepIdx = i;
      simTime = ts;
      ticks.push(buildMockTick(i, scenario, ts));
    }
  }

  seedInitialTicks();

  function getStatus(): SimStatus {
    return makeSimStatus({
      scenario,
      seed,
      ticksPerSecond,
      tickMinutes: 5,
      simTime,
      running,
    });
  }

  function evaluateMockAlerts(tick: Tick): AlertEvent[] {
    const changed: AlertEvent[] = [];
    const { output } = tick;

    const upsertRule = (
      ruleId: string,
      active: boolean,
      level: AlertEvent['level'],
      message: string,
      evidence: AlertEvent['evidence'],
    ): void => {
      const openIdx = alerts.findIndex((a) => a.ruleId === ruleId && a.clearedAt === undefined);
      if (active && openIdx === -1) {
        const created = makeAlertEvent({
          id: `alr-${String(alerts.length + 1).padStart(4, '0')}`,
          ruleId,
          level,
          raisedAt: output.ts,
          message,
          evidence,
        });
        alerts.unshift(created);
        changed.push(created);
      } else if (!active && openIdx !== -1) {
        const existing = alerts[openIdx]!;
        const cleared: AlertEvent = { ...existing, clearedAt: output.ts };
        alerts[openIdx] = cleared;
        changed.push(cleared);
      }
    };

    upsertRule(
      'thermal.hotspot.warning',
      output.thermal.hotSpotC >= 120,
      'warning',
      'Virtual hot-spot exceeded 120 °C normal cyclic limit',
      {
        metric: 'thermal.hotSpotC',
        value: output.thermal.hotSpotC,
        threshold: 120,
        sourceRef: 'physics-spec.md 7.3',
      },
    );

    const c2h2 = output.dga.perGas.C2H2?.ppm ?? 0;
    upsertRule(
      'dga.c2h2.critical',
      c2h2 >= 2,
      'critical',
      'Acetylene (C2H2) above Status 3 limit — possible arcing',
      {
        metric: 'dga.gas.C2H2',
        value: c2h2,
        threshold: 2,
        sourceRef: 'physics-spec.md 4.1 & 7.3',
      },
    );

    const residual = output.thermal.topOilResidualC ?? 0;
    upsertRule(
      'thermal.residual.warning',
      Math.abs(residual) >= 8,
      'warning',
      'Measured vs modelled top-oil residual >= 8.0 K (possible cooling degradation)',
      {
        metric: 'thermal.topOilResidualC',
        value: residual,
        threshold: 8,
        sourceRef: 'docs/adr/0009-residual-alert-threshold.md',
      },
    );

    return changed;
  }

  function advanceTicks(count: number): Tick[] {
    const emitted: Tick[] = [];
    for (let i = 0; i < count; i += 1) {
      stepIdx += 1;
      simTime = addMinutes(simTime, 5);
      const tick = buildMockTick(stepIdx, scenario, simTime);
      ticks.push(tick);
      if (ticks.length > 500) ticks.shift();
      const alertChanges = evaluateMockAlerts(tick);
      emitted.push(tick);
      for (const sub of subscribers) {
        sub.onTick(tick);
        for (const alert of alertChanges) {
          sub.onAlert(alert);
        }
      }
    }
    return emitted;
  }

  function broadcastSim(): void {
    const s = getStatus();
    for (const sub of subscribers) sub.onSim(s);
  }

  function syncTimer(): void {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    if (running && subscribers.size > 0 && options.autoTick !== false) {
      const intervalMs = Math.max(40, Math.round(1000 / ticksPerSecond));
      timer = setInterval(() => {
        advanceTicks(1);
      }, intervalMs);
    }
  }

  return {
    mode: 'mock',
    baseUrl: 'mock://local',

    getHealth: async () => ({
      status: 'ok',
      service: 'mock-api',
      time: new Date().toISOString(),
    }),

    listAssets: async () => [{ assetId: MOCK_ASSET_ID, name: assetConfig.name }],

    getAsset: async () => assetConfig,

    getState: async (_assetId, at) => {
      if (ticks.length === 0) return null;
      if (at === undefined) return ticks[ticks.length - 1] ?? null;
      const targetMs = Date.parse(at);
      let match: Tick | null = null;
      for (const t of ticks) {
        if (Date.parse(t.output.ts) <= targetMs) match = t;
      }
      return match;
    },

    getHistory: async (assetId, query: HistoryQuery) => {
      const fromMs = Date.parse(query.from);
      const toMs = Date.parse(query.to);
      const points: HistoryPoint[] = ticks
        .filter((t) => {
          const ms = Date.parse(t.output.ts);
          return ms >= fromMs && ms <= toMs;
        })
        .map((t) => ({
          ts: t.output.ts,
          loadK: t.reading.loadK,
          ambientC: t.reading.ambientC,
          topOilC: t.reading.topOilC,
          topOilModelC: t.output.thermal.topOilModelC,
          hotSpotC: t.output.thermal.hotSpotC,
          faa: t.output.aging.faa,
          lolPct: t.output.aging.lolPct,
          healthScore: t.output.health.score,
          dgaStatus: t.output.dga.overallStatus,
          gas: t.reading.gas,
          pdQPc: t.output.pd.qPc,
        }));
      return {
        assetId,
        from: query.from,
        to: query.to,
        points,
        alerts: alerts.filter((a) => {
          const ms = Date.parse(a.raisedAt);
          return ms >= fromMs && ms <= toMs;
        }),
      };
    },

    getAlerts: async (_assetId, query: AlertsQuery = {}) => {
      return alerts.filter((a) => {
        if (query.level && a.level !== query.level) return false;
        if (query.state) {
          const st = alertState(a);
          if (query.state === 'open') {
            if (st === 'cleared') return false;
          } else if (st !== query.state) {
            return false;
          }
        }
        return true;
      });
    },

    ackAlert: async (alertId) => {
      const idx = alerts.findIndex((a) => a.id === alertId);
      if (idx === -1) throw new Error(`Alert ${alertId} not found`);
      const existing = alerts[idx]!;
      const updated: AlertEvent = {
        ...existing,
        ackedAt: existing.ackedAt ?? simTime,
      };
      alerts[idx] = updated;
      for (const sub of subscribers) sub.onAlert(updated);
      return { alert: updated };
    },

    runWhatIf: async (_assetId, _scenario: WhatIfScenario) => makeWhatIfResult(),

    getExplain: async (_assetId, metricId: MetricId): Promise<ExplainEntry> => {
      const latest = ticks[ticks.length - 1];
      const meta = EXPLAIN_META[metricId];
      let value: number | string = latest?.output.thermal.hotSpotC ?? 71.3;
      if (latest) {
        if (metricId === 'thermal.topOilModelC') value = latest.output.thermal.topOilModelC;
        else if (metricId === 'thermal.topOilResidualC')
          value = latest.output.thermal.topOilResidualC ?? 'unavailable';
        else if (metricId === 'aging.faa') value = latest.output.aging.faa;
        else if (metricId === 'aging.lolPct') value = latest.output.aging.lolPct;
        else if (metricId === 'aging.rulHours') value = latest.output.aging.rulHours;
        else if (metricId === 'health.score') value = latest.output.health.score;
        else if (metricId === 'health.cap') value = latest.output.health.cap?.value ?? 'none';
        else if (metricId.startsWith('dga.gas.')) {
          const gas = metricId.replace('dga.gas.', '') as GasKey;
          value = latest.output.dga.perGas[gas]?.ppm ?? 'unavailable';
        }
      }
      return makeExplainEntry({
        metricId,
        label: meta?.label ?? metricId,
        value,
        unit: meta?.unit,
        formula: meta?.formula ?? 'Computed by @twin/twin-core from physics-spec.md',
        sources: [
          {
            ref: 'physics-spec.md (mock mode preview)',
            tag: meta?.tag ?? 'ours',
          },
        ],
      });
    },

    getSimStatus: async () => getStatus(),

    setSimScenario: async (req) => {
      scenario = req.scenario;
      if (req.seed !== undefined) seed = req.seed;
      const emitted = advanceTicks(1);
      void emitted;
      broadcastSim();
      return getStatus();
    },

    resetSim: async (req = {}) => {
      if (req.seed !== undefined) seed = req.seed;
      seedInitialTicks();
      broadcastSim();
      const latest = ticks[ticks.length - 1];
      if (latest) {
        for (const sub of subscribers) sub.onTick(latest);
      }
      return getStatus();
    },

    setSimSpeed: async (req) => {
      ticksPerSecond = req.ticksPerSecond;
      syncTimer();
      broadcastSim();
      return getStatus();
    },

    startSim: async () => {
      running = true;
      syncTimer();
      broadcastSim();
      return getStatus();
    },

    stopSim: async () => {
      running = false;
      syncTimer();
      broadcastSim();
      return getStatus();
    },

    stepSim: async (req: SimStepRequest = {}) => {
      const count = req.count ?? 1;
      const stepped = advanceTicks(count);
      return {
        readings: stepped.map((t) => t.reading),
        posted: req.post ?? true,
        status: getStatus(),
      };
    },

    fastForwardSim: async (req: SimFastForwardRequest) => {
      const stepped = advanceTicks(req.ticks);
      return {
        count: stepped.length,
        accepted: stepped.length,
        duplicates: 0,
        status: getStatus(),
      };
    },

    subscribeStream: (_assetId, callbacks) => {
      subscribers.add(callbacks);
      callbacks.onStateChange?.('live');
      callbacks.onSim(getStatus());
      syncTimer();
      return () => {
        subscribers.delete(callbacks);
        syncTimer();
        callbacks.onStateChange?.('offline');
      };
    },
  };
}

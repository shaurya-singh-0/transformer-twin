/**
 * Pure alert rule engine (physics-spec.md section 7, ADR-9).
 *
 * Implements EWMA smoothing, hysteresis deadbands, consecutive-sample on/off delays,
 * spec 7.3 rules + ADR-9 top-oil residual rule, rate-of-rise detection, per-rule
 * de-duplication, and the `raised -> acknowledged -> cleared` state machine.
 */
import {
  type AlertEvent,
  type AssetConfig,
  ConflictError,
  fromZodError,
  IsoTimestampSchema,
  type Level,
  NotFoundError,
  type TwinOutput,
  ValidationError,
} from '@twin/shared';
import { regressGasRate } from '../dga/rate';
import { type AlarmKpis, computeAlarmKpis } from './kpis';
import { type AlertParams, requireAlertParams } from './params';

export const ALERT_RULE_IDS = [
  'thermal.hotspot.continuous',
  'thermal.hotspot.normal_cyclic',
  'thermal.hotspot.emergency',
  'thermal.top_oil_residual.high',
  'dga.status.warning',
  'dga.status.critical',
  'dga.c2h2.rising',
  'pd.activity.rising',
  'health.score.warning',
  'health.score.critical',
] as const;

export type AlertRuleId = (typeof ALERT_RULE_IDS)[number];

/** JSON-safe sample retained in rolling rate windows (e.g. `dga.c2h2.rising`). */
export interface AlertRateSample {
  elapsedMin: number;
  ppm: number;
}

/** JSON-safe per-rule EWMA and debounce counters. */
export interface AlertRuleRuntimeState {
  ewma: number | null;
  prevEwma: number | null;
  onCount: number;
  offCount: number;
  elapsedMin?: number;
  rateSamples?: AlertRateSample[];
}

/** JSON-safe alert engine state persisted across ticks or snapshots. */
export interface AlertEngineState {
  nextSeq: number;
  startedAt: string | null;
  lastTs: string | null;
  rules: Partial<Record<AlertRuleId, AlertRuleRuntimeState>>;
  openByRule: Partial<Record<AlertRuleId, AlertEvent>>;
  history: AlertEvent[];
}

export interface AlertStepResult {
  state: AlertEngineState;
  openAlerts: AlertEvent[];
  raised: AlertEvent[];
  cleared: AlertEvent[];
  allAlerts: AlertEvent[];
  kpis: AlarmKpis;
}

export interface AlertEngine {
  step(out: TwinOutput, dtMin: number): AlertStepResult;
  ack(alertId: string, ackedAt: string): AlertEvent;
  openAlerts(): AlertEvent[];
  allAlerts(): AlertEvent[];
  kpis(nowTs?: string): AlarmKpis;
  snapshot(): AlertEngineState;
}

type RuleEvaluation =
  | { hold: true }
  | {
      hold: false;
      violated: boolean;
      cleared: boolean;
      offDelayTicks?: number;
      value: number;
      threshold: number;
      message: string;
    };

const C2H2_RATE_WINDOW_SAMPLES = 288; // 24 h at 5-min ticks to smooth high-ppm noise
const C2H2_MIN_WINDOW_MIN = 15;
const C2H2_MIN_GAS_CHANGE_PPM = 2.0; // strictly above 1 ppm C2H2 quantization floor
const C2H2_CLEAR_RATE_FRACTION = 0.5;
const C2H2_RATE_OFF_DELAY_TICKS = 6;

interface RuleSpec {
  id: AlertRuleId;
  level: Level;
  metric: string;
  sourceRef: string;
  onDelay: (p: AlertParams) => number;
  offDelay: (p: AlertParams) => number;
  sample: (out: TwinOutput) => number | null;
  evaluate: (
    ewma: number,
    prevEwma: number | null,
    out: TwinOutput,
    p: AlertParams,
    dtMin: number,
    rateSamples: readonly AlertRateSample[],
  ) => RuleEvaluation;
}

function updateEwma(
  prev: AlertRuleRuntimeState,
  raw: number | null,
  alpha: number,
): { ewma: number | null; prevEwma: number | null } {
  if (raw === null) {
    return { ewma: prev.ewma, prevEwma: prev.prevEwma };
  }
  if (prev.ewma === null) {
    return { ewma: raw, prevEwma: null };
  }
  return { ewma: alpha * raw + (1 - alpha) * prev.ewma, prevEwma: prev.ewma };
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

const RULES: readonly RuleSpec[] = [
  {
    id: 'thermal.hotspot.continuous',
    level: 'info',
    metric: 'thermal.hotSpotC',
    sourceRef: 'physics-spec.md 2.6, 7.3',
    onDelay: (p) => p.warningOnDelayTicks,
    offDelay: (p) => p.offDelayTicks,
    sample: (out) => out.thermal.hotSpotC,
    evaluate: (ewma, _prev, _out, p) => {
      const t = p.hotSpotContinuousC;
      return {
        hold: false,
        violated: ewma >= t,
        cleared: ewma <= t * (1 - p.hysteresisDelta),
        value: ewma,
        threshold: t,
        message: `Virtual hot-spot (${fmt(ewma)} C) reached continuous limit (${fmt(t)} C)`,
      };
    },
  },
  {
    id: 'thermal.hotspot.normal_cyclic',
    level: 'warning',
    metric: 'thermal.hotSpotC',
    sourceRef: 'physics-spec.md 2.6, 7.3',
    onDelay: (p) => p.warningOnDelayTicks,
    offDelay: (p) => p.offDelayTicks,
    sample: (out) => out.thermal.hotSpotC,
    evaluate: (ewma, _prev, _out, p) => {
      const t = p.hotSpotNormalCyclicC;
      return {
        hold: false,
        violated: ewma >= t,
        cleared: ewma <= t * (1 - p.hysteresisDelta),
        value: ewma,
        threshold: t,
        message: `Virtual hot-spot (${fmt(ewma)} C) exceeded normal cyclic limit (${fmt(t)} C)`,
      };
    },
  },
  {
    id: 'thermal.hotspot.emergency',
    level: 'critical',
    metric: 'thermal.hotSpotC',
    sourceRef: 'physics-spec.md 2.6, 7.3',
    onDelay: (p) => p.criticalOnDelayTicks,
    offDelay: (p) => p.offDelayTicks,
    sample: (out) => out.thermal.hotSpotC,
    evaluate: (ewma, _prev, _out, p) => {
      const t = p.hotSpotEmergencyC;
      return {
        hold: false,
        violated: ewma >= t,
        cleared: ewma <= t * (1 - p.hysteresisDelta),
        value: ewma,
        threshold: t,
        message: `Virtual hot-spot (${fmt(ewma)} C) exceeded long-term emergency limit (${fmt(t)} C)`,
      };
    },
  },
  {
    id: 'thermal.top_oil_residual.high',
    level: 'warning',
    metric: 'thermal.topOilResidualC',
    sourceRef: 'docs/adr/0009-residual-alert-threshold.md (ours)',
    onDelay: (p) => p.warningOnDelayTicks,
    offDelay: (p) => p.offDelayTicks,
    sample: (out) => out.thermal.topOilResidualC,
    evaluate: (ewma, _prev, out, p) => {
      if (out.thermal.topOilResidualC === null) return { hold: true };
      const t = p.residualTopOilWarningK;
      return {
        hold: false,
        violated: ewma >= t,
        cleared: ewma <= t * (1 - p.hysteresisDelta),
        value: ewma,
        threshold: t,
        message: `Top-oil residual (+${fmt(ewma)} K) exceeded ${fmt(t)} K threshold (possible cooling degradation)`,
      };
    },
  },
  {
    id: 'dga.status.warning',
    level: 'warning',
    metric: 'dga.overallStatus',
    sourceRef: 'physics-spec.md 4.1, 7.3',
    onDelay: (p) => p.warningOnDelayTicks,
    offDelay: (p) => p.offDelayTicks,
    sample: (out) => out.dga.overallStatus,
    evaluate: (_ewma, _prev, out) => {
      const status = out.dga.overallStatus;
      if (status === null) return { hold: true };
      // Only raise on Status 2; keep open through Status 3 escalation; clear only at Status 1.
      return {
        hold: false,
        violated: status === 2,
        cleared: status === 1,
        value: status,
        threshold: 2,
        message: 'IEEE C57.104 DGA overall status elevated to Status 2',
      };
    },
  },
  {
    id: 'dga.status.critical',
    level: 'critical',
    metric: 'dga.overallStatus',
    sourceRef: 'physics-spec.md 4.1, 7.3; ADR-7',
    onDelay: (p) => p.criticalOnDelayTicks,
    offDelay: (p) => p.offDelayTicks,
    sample: (out) => out.dga.overallStatus,
    evaluate: (_ewma, _prev, out) => {
      const status = out.dga.overallStatus;
      if (status === null) return { hold: true };
      return {
        hold: false,
        violated: status === 3,
        cleared: status < 3,
        value: status,
        threshold: 3,
        message: 'IEEE C57.104 DGA overall status reached Status 3',
      };
    },
  },
  {
    id: 'dga.c2h2.rising',
    level: 'critical',
    metric: 'dga.gas.C2H2',
    sourceRef: 'physics-spec.md 4.1, 7.3',
    onDelay: (p) => p.criticalOnDelayTicks,
    offDelay: (p) => p.offDelayTicks,
    sample: (out) => out.dga.perGas.C2H2?.ppm ?? null,
    evaluate: (ewma, _prevEwma, out, p, _dtMin, rateSamples) => {
      const c2h2 = out.dga.perGas.C2H2;
      if (c2h2 === undefined) return { hold: true };

      let windowMinPpm = ewma;
      for (const s of rateSamples) {
        if (s.ppm < windowMinPpm) windowMinPpm = s.ppm;
      }
      const netRisePpm = ewma - windowMinPpm;

      const rollingReg = regressGasRate(rateSamples, 3);
      const rollingRate =
        rollingReg !== null && rollingReg.spanMinutes >= C2H2_MIN_WINDOW_MIN
          ? rollingReg.slopePerYear
          : null;
      const olsRate = c2h2.ratePerYear;
      const effectiveRate = rollingRate ?? olsRate;

      const clearLevel = p.c2h2MinPpm * (1 - p.hysteresisDelta);
      const concentrationLow = ewma <= clearLevel;

      if (effectiveRate === null) {
        if (concentrationLow) {
          return {
            hold: false,
            violated: false,
            cleared: true,
            value: 0,
            threshold: p.c2h2MinRatePerYear,
            message: `Acetylene (C2H2) stable at ${fmt(c2h2.ppm)} ppm`,
          };
        }
        return { hold: true };
      }

      const minLevel = Math.max(p.c2h2MinPpm, C2H2_MIN_GAS_CHANGE_PPM);
      const violated =
        ewma >= minLevel &&
        netRisePpm >= C2H2_MIN_GAS_CHANGE_PPM &&
        effectiveRate >= p.c2h2MinRatePerYear;

      const clearRateFloor = p.c2h2MinRatePerYear * C2H2_CLEAR_RATE_FRACTION;
      const rateLow = effectiveRate <= clearRateFloor;
      const cleared = concentrationLow || rateLow;

      return {
        hold: false,
        violated,
        cleared,
        ...(!concentrationLow && rateLow
          ? { offDelayTicks: Math.max(p.offDelayTicks, C2H2_RATE_OFF_DELAY_TICKS) }
          : {}),
        value: effectiveRate,
        threshold: p.c2h2MinRatePerYear,
        message: `Acetylene (C2H2) rising rapidly (${fmt(effectiveRate)} ppm/yr at ${fmt(c2h2.ppm)} ppm)`,
      };
    },
  },
  {
    id: 'pd.activity.rising',
    level: 'warning',
    metric: 'pd.baselineRatio',
    sourceRef: 'physics-spec.md 5.2, 7.3 (ours)',
    onDelay: (p) => p.warningOnDelayTicks,
    offDelay: (p) => p.offDelayTicks,
    sample: (out) => out.pd.baselineRatio,
    evaluate: (ewma, prevEwma, out, p) => {
      if (out.pd.baselineRatio === null) return { hold: true };
      const t = p.pdBaselineRatioThreshold;
      const rising = prevEwma !== null && ewma > prevEwma;
      return {
        hold: false,
        violated: ewma >= t && rising,
        cleared: ewma <= t * (1 - p.hysteresisDelta),
        value: ewma,
        threshold: t,
        message: `Partial discharge elevated and rising (${fmt(ewma)}x unit baseline)`,
      };
    },
  },
  {
    id: 'health.score.warning',
    level: 'warning',
    metric: 'health.score',
    sourceRef: 'physics-spec.md 7.3 (ours)',
    onDelay: (p) => p.warningOnDelayTicks,
    offDelay: (p) => p.offDelayTicks,
    sample: (out) => out.health.score,
    evaluate: (ewma, _prev, _out, p) => {
      const t = p.healthWarningBelow;
      return {
        hold: false,
        // Raise in [criticalBelow, warningBelow); stay latched until hysteresis recovery >= t*(1+delta).
        violated: ewma < t && ewma >= p.healthCriticalBelow,
        cleared: ewma >= t * (1 + p.hysteresisDelta),
        value: ewma,
        threshold: t,
        message: `Health Index fell below ${fmt(t)} (smoothed score ${fmt(ewma)})`,
      };
    },
  },
  {
    id: 'health.score.critical',
    level: 'critical',
    metric: 'health.score',
    sourceRef: 'physics-spec.md 7.3 (ours)',
    onDelay: (p) => p.criticalOnDelayTicks,
    offDelay: (p) => p.offDelayTicks,
    sample: (out) => out.health.score,
    evaluate: (ewma, _prev, _out, p) => {
      const t = p.healthCriticalBelow;
      return {
        hold: false,
        violated: ewma < t,
        cleared: ewma >= t * (1 + p.hysteresisDelta),
        value: ewma,
        threshold: t,
        message: `Health Index fell below ${fmt(t)} (smoothed score ${fmt(ewma)})`,
      };
    },
  },
];

/** Initial empty alert engine state. */
export function createAlertEngineState(): AlertEngineState {
  return {
    nextSeq: 1,
    startedAt: null,
    lastTs: null,
    rules: {},
    openByRule: {},
    history: [],
  };
}

function collectAllAlerts(
  history: readonly AlertEvent[],
  openByRule: Partial<Record<AlertRuleId, AlertEvent>>,
): AlertEvent[] {
  const open = Object.values(openByRule).filter((a): a is AlertEvent => a !== undefined);
  return [...history, ...open].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Evaluates all alert rules for one `TwinOutput` tick.
 *
 * Pure function on `AlertEngineState`: returns updated JSON-safe state, newly
 * raised/cleared events, open alerts, full history, and ISA-18.2 / EEMUA 191 KPIs.
 *
 * Spec: physics-spec.md section 7; ADR-9. Tag: ours (smoothing, hysteresis, residual) /
 * verified (thermal/DGA/KPI targets).
 */
export function stepAlerts(
  params: AlertParams,
  state: AlertEngineState,
  out: TwinOutput,
  dtMin: number,
): AlertStepResult {
  if (!(dtMin > 0) || !Number.isFinite(dtMin)) {
    throw new RangeError(`dtMin must be a finite number > 0, got ${dtMin}`);
  }
  const parsedTs = IsoTimestampSchema.safeParse(out.ts);
  if (!parsedTs.success) {
    throw fromZodError(parsedTs.error, 'TwinOutput.ts must be a valid ISO timestamp');
  }
  if (state.lastTs !== null && Date.parse(out.ts) < Date.parse(state.lastTs)) {
    throw new ValidationError('Alert engine received out-of-order timestamp', {
      previousTs: state.lastTs,
      receivedTs: out.ts,
    });
  }

  let nextSeq = state.nextSeq;
  const startedAt = state.startedAt ?? out.ts;
  const nextRules: Partial<Record<AlertRuleId, AlertRuleRuntimeState>> = {};
  const nextOpenByRule: Partial<Record<AlertRuleId, AlertEvent>> = { ...state.openByRule };
  const nextHistory = [...state.history];
  const raised: AlertEvent[] = [];
  const cleared: AlertEvent[] = [];

  for (const rule of RULES) {
    const prevRule = state.rules[rule.id] ?? {
      ewma: null,
      prevEwma: null,
      onCount: 0,
      offCount: 0,
    };
    const raw = rule.sample(out);
    const { ewma, prevEwma } = updateEwma(prevRule, raw, params.ewmaAlpha);
    const nextElapsedMin = (prevRule.elapsedMin ?? 0) + dtMin;
    let nextRateSamples = prevRule.rateSamples;
    if (rule.id === 'dga.c2h2.rising') {
      const prevSamples = prevRule.rateSamples ?? [];
      if (raw !== null && ewma !== null) {
        const appended = [...prevSamples, { elapsedMin: nextElapsedMin, ppm: ewma }];
        nextRateSamples =
          appended.length > C2H2_RATE_WINDOW_SAMPLES
            ? appended.slice(appended.length - C2H2_RATE_WINDOW_SAMPLES)
            : appended;
      } else {
        nextRateSamples = [...prevSamples];
      }
    }

    let onCount = prevRule.onCount;
    let offCount = prevRule.offCount;
    const activeAlert = nextOpenByRule[rule.id];

    const evaluation: RuleEvaluation =
      ewma === null
        ? { hold: true }
        : rule.evaluate(ewma, prevEwma, out, params, dtMin, nextRateSamples ?? []);

    if (!evaluation.hold) {
      if (activeAlert === undefined) {
        offCount = 0;
        if (evaluation.violated) {
          onCount += 1;
          if (onCount >= rule.onDelay(params)) {
            const event: AlertEvent = {
              id: `alr-${String(nextSeq).padStart(4, '0')}`,
              assetId: out.assetId,
              ruleId: rule.id,
              level: rule.level,
              raisedAt: out.ts,
              message: evaluation.message,
              evidence: {
                metric: rule.metric,
                value: evaluation.value,
                threshold: evaluation.threshold,
                sourceRef: rule.sourceRef,
              },
            };
            nextSeq += 1;
            nextOpenByRule[rule.id] = event;
            raised.push(event);
            onCount = 0;
          }
        } else {
          onCount = 0;
        }
      } else {
        onCount = 0;
        if (evaluation.cleared) {
          offCount += 1;
          const offTarget = evaluation.offDelayTicks ?? rule.offDelay(params);
          if (offCount >= offTarget) {
            const clearedEvent: AlertEvent = {
              ...activeAlert,
              clearedAt: out.ts,
            };
            delete nextOpenByRule[rule.id];
            nextHistory.push(clearedEvent);
            cleared.push(clearedEvent);
            offCount = 0;
          }
        } else {
          offCount = 0;
        }
      }
    }

    nextRules[rule.id] = {
      ewma,
      prevEwma,
      onCount,
      offCount,
      ...(rule.id === 'dga.c2h2.rising'
        ? { elapsedMin: nextElapsedMin, rateSamples: nextRateSamples }
        : {}),
    };
  }

  const nextState: AlertEngineState = {
    nextSeq,
    startedAt,
    lastTs: out.ts,
    rules: nextRules,
    openByRule: nextOpenByRule,
    history: nextHistory,
  };

  const openAlerts = Object.values(nextOpenByRule)
    .filter((a): a is AlertEvent => a !== undefined)
    .sort((a, b) => a.id.localeCompare(b.id));
  const allAlerts = collectAllAlerts(nextHistory, nextOpenByRule);
  const kpis = computeAlarmKpis(allAlerts, out.ts, {
    startTs: startedAt,
    floodPer10Min: params.kpiFloodPer10Min,
    chatterWindowMin: params.kpiChatterWindowMin,
    chatterMinRepeats: params.kpiChatterMinRepeats,
    staleHours: params.kpiStaleHours,
  });

  return { state: nextState, openAlerts, raised, cleared, allAlerts, kpis };
}

/**
 * Transitions an open alert from `raised` to `acknowledged`.
 *
 * Idempotent if the alert is already acknowledged; throws `NotFoundError` if missing,
 * `ConflictError` if already cleared, or `ValidationError` if `ackedAt` is invalid.
 */
export function ackAlert(
  state: AlertEngineState,
  alertId: string,
  ackedAt: string,
): { state: AlertEngineState; alert: AlertEvent } {
  const parsedTs = IsoTimestampSchema.safeParse(ackedAt);
  if (!parsedTs.success) {
    throw fromZodError(parsedTs.error, 'Invalid ackedAt ISO timestamp');
  }

  for (const ruleId of Object.keys(state.openByRule) as AlertRuleId[]) {
    const open = state.openByRule[ruleId];
    if (open?.id === alertId) {
      if (open.ackedAt !== undefined) {
        return { state, alert: open };
      }
      const updated: AlertEvent = { ...open, ackedAt: parsedTs.data };
      return {
        state: {
          ...state,
          openByRule: { ...state.openByRule, [ruleId]: updated },
        },
        alert: updated,
      };
    }
  }

  const clearedMatch = state.history.find((a) => a.id === alertId);
  if (clearedMatch !== undefined) {
    throw new ConflictError(`Alert "${alertId}" is already cleared and cannot be acknowledged`, {
      alertId,
      clearedAt: clearedMatch.clearedAt,
    });
  }

  throw new NotFoundError(`Alert "${alertId}" not found`, { alertId });
}

/**
 * Creates a stateful alert engine bound to `cfg` (and optional restored `AlertEngineState`).
 */
export function createAlertEngine(cfg: AssetConfig, initialState?: AlertEngineState): AlertEngine {
  const params = requireAlertParams(cfg);
  let state: AlertEngineState =
    initialState === undefined ? createAlertEngineState() : structuredClone(initialState);

  return {
    step(out: TwinOutput, dtMin: number): AlertStepResult {
      const res = stepAlerts(params, state, out, dtMin);
      state = res.state;
      return res;
    },
    ack(alertId: string, ackedAt: string): AlertEvent {
      const res = ackAlert(state, alertId, ackedAt);
      state = res.state;
      return res.alert;
    },
    openAlerts(): AlertEvent[] {
      return Object.values(state.openByRule)
        .filter((a): a is AlertEvent => a !== undefined)
        .sort((a, b) => a.id.localeCompare(b.id));
    },
    allAlerts(): AlertEvent[] {
      return collectAllAlerts(state.history, state.openByRule);
    },
    kpis(nowTs?: string): AlarmKpis {
      const refTs = nowTs ?? state.lastTs;
      if (refTs === null) {
        throw new ValidationError('Cannot compute alarm KPIs before any step or explicit nowTs');
      }
      return computeAlarmKpis(collectAllAlerts(state.history, state.openByRule), refTs, {
        ...(state.startedAt !== null ? { startTs: state.startedAt } : {}),
        floodPer10Min: params.kpiFloodPer10Min,
        chatterWindowMin: params.kpiChatterWindowMin,
        chatterMinRepeats: params.kpiChatterMinRepeats,
        staleHours: params.kpiStaleHours,
      });
    },
    snapshot(): AlertEngineState {
      return structuredClone(state);
    },
  };
}

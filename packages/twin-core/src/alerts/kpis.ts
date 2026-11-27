/**
 * Alarm-fatigue KPI calculator (physics-spec.md section 7.2, ISA-18.2 / EEMUA 191).
 *
 * Pure function on AlertEvent history and a reference ISO timestamp (no wall clock).
 */
import { type AlertEvent, fromZodError, IsoTimestampSchema, ValidationError } from '@twin/shared';

const TEN_MINUTES_MS = 10 * 60_000;
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const TEN_MIN_BUCKETS_PER_DAY = 144;

export interface AlarmKpiOptions {
  /** Start of the evaluated period (defaults to earliest `raisedAt`, or `nowTs` when empty). */
  startTs?: string;
  /** Spec 7.2 flood threshold: > N alarms in 10 min (default 10). */
  floodPer10Min?: number;
  /** Trailing window (minutes) for chattering detection (default 60, tag: ours). */
  chatterWindowMin?: number;
  /** Minimum raises of the same rule inside `chatterWindowMin` to count as chattering (default 3, tag: ours). */
  chatterMinRepeats?: number;
  /** Hours open before an un-cleared alert counts as stale (default 24, spec 7.2). */
  staleHours?: number;
}

export interface AlarmPrioritySplit {
  info: number;
  warning: number;
  critical: number;
  infoPct: number;
  warningPct: number;
  criticalPct: number;
}

export interface AlarmKpiTargets {
  /** Average new alarms per 10 min <= 1 (spec 7.2 "very likely acceptable"). */
  rateAcceptable: boolean;
  /** Average new alarms per 10 min <= 2 (spec 7.2 "maximum manageable"). */
  rateManageable: boolean;
  /** No 10-minute window exceeded the flood threshold (> 10). */
  noFlood: boolean;
  /** Zero chattering rules. */
  zeroChattering: boolean;
  /** Fewer than 5 stale alarms (> 24 h open). */
  staleAcceptable: boolean;
}

export interface AlarmKpis {
  totalAlarms: number;
  openCount: number;
  durationMin: number;
  avgAlarmsPer10Min: number;
  alarmsPerDay: number;
  peakAlarmsIn10Min: number;
  current10MinCount: number;
  floodDetected: boolean;
  isFloodActive: boolean;
  floodCount: number;
  chatteringCount: number;
  chatteringRuleIds: string[];
  staleCount: number;
  prioritySplit: AlarmPrioritySplit;
  targetsMet: AlarmKpiTargets;
}

function parseIsoMs(ts: string, label: string): number {
  const parsed = IsoTimestampSchema.safeParse(ts);
  if (!parsed.success) {
    throw fromZodError(parsed.error, `Invalid ${label} ISO timestamp`);
  }
  return Date.parse(parsed.data);
}

function computePeakAndFloods(
  sortedRaiseMs: readonly number[],
  floodThreshold: number,
): { peakAlarmsIn10Min: number; floodCount: number } {
  let peakAlarmsIn10Min = 0;
  let floodCount = 0;
  let inFloodEpisode = false;
  let left = 0;

  for (let right = 0; right < sortedRaiseMs.length; right += 1) {
    const rightMs = sortedRaiseMs[right]!;
    while (left <= right && rightMs - sortedRaiseMs[left]! > TEN_MINUTES_MS) {
      left += 1;
    }
    const windowCount = right - left + 1;
    if (windowCount > peakAlarmsIn10Min) {
      peakAlarmsIn10Min = windowCount;
    }
    if (windowCount > floodThreshold) {
      if (!inFloodEpisode) {
        floodCount += 1;
        inFloodEpisode = true;
      }
    } else {
      inFloodEpisode = false;
    }
  }

  return { peakAlarmsIn10Min, floodCount };
}

function detectChatteringRules(
  alerts: readonly AlertEvent[],
  chatterWindowMs: number,
  chatterMinRepeats: number,
): string[] {
  const byRule = new Map<string, { ruleId: string; raiseMs: number[] }>();
  for (const alert of alerts) {
    const key = `${alert.assetId}\0${alert.ruleId}`;
    let group = byRule.get(key);
    if (group === undefined) {
      group = { ruleId: alert.ruleId, raiseMs: [] };
      byRule.set(key, group);
    }
    group.raiseMs.push(Date.parse(alert.raisedAt));
  }

  const chatteringSet = new Set<string>();
  for (const group of byRule.values()) {
    if (group.raiseMs.length < chatterMinRepeats) continue;
    const sorted = [...group.raiseMs].sort((a, b) => a - b);
    let left = 0;
    for (let right = 0; right < sorted.length; right += 1) {
      while (left <= right && sorted[right]! - sorted[left]! > chatterWindowMs) {
        left += 1;
      }
      if (right - left + 1 >= chatterMinRepeats) {
        chatteringSet.add(group.ruleId);
        break;
      }
    }
  }

  return [...chatteringSet].sort();
}

/**
 * Computes alarm-fatigue KPIs against ISA-18.2 / EEMUA 191 targets (physics-spec.md 7.2).
 *
 * Spec: physics-spec.md 7.2 [S33, S34]. Tag: verified (rate, flood, stale targets) /
 * ours (chattering window/repeat threshold).
 */
export function computeAlarmKpis(
  alerts: readonly AlertEvent[],
  nowTs: string,
  options: AlarmKpiOptions = {},
): AlarmKpis {
  const nowMs = parseIsoMs(nowTs, 'nowTs');
  const floodPer10Min = options.floodPer10Min ?? 10;
  const chatterWindowMin = options.chatterWindowMin ?? 60;
  const chatterMinRepeats = options.chatterMinRepeats ?? 3;
  const staleHours = options.staleHours ?? 24;

  if (!Number.isFinite(floodPer10Min) || floodPer10Min < 1) {
    throw new ValidationError('floodPer10Min must be >= 1', { floodPer10Min });
  }
  if (!Number.isFinite(chatterWindowMin) || chatterWindowMin <= 0) {
    throw new ValidationError('chatterWindowMin must be > 0', { chatterWindowMin });
  }
  if (!Number.isInteger(chatterMinRepeats) || chatterMinRepeats < 2) {
    throw new ValidationError('chatterMinRepeats must be an integer >= 2', { chatterMinRepeats });
  }
  if (!Number.isFinite(staleHours) || staleHours <= 0) {
    throw new ValidationError('staleHours must be > 0', { staleHours });
  }

  const raiseMsList = alerts
    .map((a) => parseIsoMs(a.raisedAt, 'alert.raisedAt'))
    .sort((a, b) => a - b);
  const startMs =
    options.startTs !== undefined
      ? parseIsoMs(options.startTs, 'startTs')
      : raiseMsList.length > 0
        ? raiseMsList[0]!
        : nowMs;

  if (startMs > nowMs) {
    throw new ValidationError('startTs must not be after nowTs', {
      startTs: options.startTs,
      nowTs,
    });
  }

  const totalAlarms = alerts.length;
  const durationMin = Math.max(0, (nowMs - startMs) / MS_PER_MINUTE);
  const avgAlarmsPer10Min =
    totalAlarms === 0 ? 0 : durationMin > 0 ? totalAlarms / (durationMin / 10) : totalAlarms;
  const alarmsPerDay = avgAlarmsPer10Min * TEN_MIN_BUCKETS_PER_DAY;

  const { peakAlarmsIn10Min, floodCount } = computePeakAndFloods(raiseMsList, floodPer10Min);
  const currentWindowStart = nowMs - TEN_MINUTES_MS;
  let current10MinCount = 0;
  for (const ms of raiseMsList) {
    if (ms >= currentWindowStart && ms <= nowMs) current10MinCount += 1;
  }

  const staleMs = staleHours * MS_PER_HOUR;
  let openCount = 0;
  let staleCount = 0;
  let info = 0;
  let warning = 0;
  let critical = 0;

  for (const alert of alerts) {
    if (alert.level === 'info') info += 1;
    else if (alert.level === 'warning') warning += 1;
    else critical += 1;

    if (alert.clearedAt === undefined) {
      openCount += 1;
      if (nowMs - Date.parse(alert.raisedAt) > staleMs) {
        staleCount += 1;
      }
    }
  }

  const chatteringRuleIds = detectChatteringRules(
    alerts,
    chatterWindowMin * MS_PER_MINUTE,
    chatterMinRepeats,
  );
  const chatteringCount = chatteringRuleIds.length;
  const floodDetected = peakAlarmsIn10Min > floodPer10Min;
  const isFloodActive = current10MinCount > floodPer10Min;

  return {
    totalAlarms,
    openCount,
    durationMin,
    avgAlarmsPer10Min,
    alarmsPerDay,
    peakAlarmsIn10Min,
    current10MinCount,
    floodDetected,
    isFloodActive,
    floodCount,
    chatteringCount,
    chatteringRuleIds,
    staleCount,
    prioritySplit: {
      info,
      warning,
      critical,
      infoPct: totalAlarms === 0 ? 0 : (info / totalAlarms) * 100,
      warningPct: totalAlarms === 0 ? 0 : (warning / totalAlarms) * 100,
      criticalPct: totalAlarms === 0 ? 0 : (critical / totalAlarms) * 100,
    },
    targetsMet: {
      rateAcceptable: avgAlarmsPer10Min <= 1,
      rateManageable: avgAlarmsPer10Min <= 2,
      noFlood: !floodDetected,
      zeroChattering: chatteringCount === 0,
      staleAcceptable: staleCount < 5,
    },
  };
}

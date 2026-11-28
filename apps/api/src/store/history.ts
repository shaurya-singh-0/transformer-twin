import {
  type AlertEvent,
  alertState,
  GAS_KEYS,
  type GasKey,
  type HistoryPoint,
  MAX_HISTORY_POINTS,
  normalizeTs,
  type Tick,
} from '@twin/shared';
import type { AlertStoreQuery } from './types';

export const DEFAULT_HISTORY_POINTS = 500;

export function resolveTargetHistoryPoints(requested?: number): number {
  if (requested === undefined) return DEFAULT_HISTORY_POINTS;
  return Math.min(Math.max(1, Math.floor(requested)), MAX_HISTORY_POINTS);
}

export function computeBucketWidthMs(fromMs: number, toMs: number, targetPoints: number): number {
  const spanMs = Math.max(0, toMs - fromMs);
  if (spanMs === 0) return 1;
  // +1 ms ensures the endpoint `toMs` falls into index `<= targetPoints - 1`.
  return Math.max(1, Math.ceil((spanMs + 1) / targetPoints));
}

export function tickToHistoryPoint(tick: Tick): HistoryPoint {
  const gas: Partial<Record<GasKey, number | null>> = {};
  for (const key of GAS_KEYS) {
    const entry = tick.output.dga.perGas[key];
    if (entry !== undefined) {
      gas[key] = entry.ppm;
    }
  }
  return {
    ts: tick.reading.ts,
    loadK: tick.reading.loadK,
    ambientC: tick.reading.ambientC,
    topOilC: tick.reading.topOilC,
    topOilModelC: tick.output.thermal.topOilModelC,
    hotSpotC: tick.output.thermal.hotSpotC,
    faa: tick.output.aging.faa,
    lolPct: tick.output.aging.lolPct,
    healthScore: tick.output.health.score,
    dgaStatus: tick.output.dga.overallStatus,
    gas,
    pdQPc: tick.output.pd.qPc,
  };
}

function avgOrNull(values: Array<number | null>): number | null {
  let sum = 0;
  let count = 0;
  for (const v of values) {
    if (v !== null) {
      sum += v;
      count += 1;
    }
  }
  return count === 0 ? null : sum / count;
}

function maxOrNull(values: Array<number | null | undefined>): number | null {
  let best: number | null = null;
  for (const v of values) {
    if (v !== null && v !== undefined && (best === null || v > best)) {
      best = v;
    }
  }
  return best;
}

/** Downsamples ordered ticks into at most `targetPoints` time buckets. */
export function downsampleTicks(
  ticks: readonly Tick[],
  fromIso: string,
  toIso: string,
  targetPoints: number,
): HistoryPoint[] {
  if (ticks.length === 0) return [];
  if (ticks.length <= targetPoints) {
    return ticks.map(tickToHistoryPoint);
  }

  const reqFromMs = Date.parse(normalizeTs(fromIso));
  const reqToMs = Date.parse(normalizeTs(toIso));
  const dataFromMs = Date.parse(ticks[0]!.reading.ts);
  const dataToMs = Date.parse(ticks[ticks.length - 1]!.reading.ts);
  const fromMs = Math.max(reqFromMs, dataFromMs);
  const toMs = Math.min(reqToMs, dataToMs);
  const effectiveFromMs = fromMs <= toMs ? fromMs : dataFromMs;
  const effectiveToMs = fromMs <= toMs ? toMs : dataToMs;
  const bucketMs = computeBucketWidthMs(effectiveFromMs, effectiveToMs, targetPoints);

  const buckets = new Map<number, Tick[]>();
  for (const tick of ticks) {
    const tMs = Date.parse(tick.reading.ts);
    const idx = Math.max(0, Math.floor((tMs - effectiveFromMs) / bucketMs));
    const list = buckets.get(idx);
    if (list) {
      list.push(tick);
    } else {
      buckets.set(idx, [tick]);
    }
  }

  const sortedIndices = [...buckets.keys()].sort((a, b) => a - b);
  const points: HistoryPoint[] = [];

  for (const idx of sortedIndices) {
    const group = buckets.get(idx)!;
    const last = group[group.length - 1]!;
    const n = group.length;

    let loadSum = 0;
    let ambientSum = 0;
    let modelSum = 0;
    let maxHotSpot = -Infinity;
    let maxFaa = -Infinity;
    let maxLol = -Infinity;
    let minHealth = Infinity;

    for (const t of group) {
      loadSum += t.reading.loadK;
      ambientSum += t.reading.ambientC;
      modelSum += t.output.thermal.topOilModelC;
      if (t.output.thermal.hotSpotC > maxHotSpot) maxHotSpot = t.output.thermal.hotSpotC;
      if (t.output.aging.faa > maxFaa) maxFaa = t.output.aging.faa;
      if (t.output.aging.lolPct > maxLol) maxLol = t.output.aging.lolPct;
      if (t.output.health.score < minHealth) minHealth = t.output.health.score;
    }

    const gas: Partial<Record<GasKey, number | null>> = {};
    for (const key of GAS_KEYS) {
      const maxGas = maxOrNull(group.map((t) => t.output.dga.perGas[key]?.ppm));
      if (maxGas !== null) {
        gas[key] = maxGas;
      }
    }

    const rawMaxDga = maxOrNull(group.map((t) => t.output.dga.overallStatus));
    const dgaStatus = rawMaxDga === 1 || rawMaxDga === 2 || rawMaxDga === 3 ? rawMaxDga : null;

    points.push({
      ts: last.reading.ts,
      loadK: loadSum / n,
      ambientC: ambientSum / n,
      topOilC: avgOrNull(group.map((t) => t.reading.topOilC)),
      topOilModelC: modelSum / n,
      hotSpotC: maxHotSpot,
      faa: maxFaa,
      lolPct: maxLol,
      healthScore: minHealth,
      dgaStatus,
      gas,
      pdQPc: maxOrNull(group.map((t) => t.output.pd.qPc)),
    });
  }

  return points;
}

/** Evaluates an alert's state as of `atMs`, stripping future ack/clear timestamps. */
export function projectAlertAsOf(alert: AlertEvent, atMs: number): AlertEvent | null {
  if (Date.parse(alert.raisedAt) > atMs) {
    return null;
  }
  const projected: AlertEvent = {
    id: alert.id,
    assetId: alert.assetId,
    ruleId: alert.ruleId,
    level: alert.level,
    raisedAt: alert.raisedAt,
    message: alert.message,
    evidence: { ...alert.evidence },
  };
  if (alert.ackedAt !== undefined && Date.parse(alert.ackedAt) <= atMs) {
    projected.ackedAt = alert.ackedAt;
  }
  if (alert.clearedAt !== undefined && Date.parse(alert.clearedAt) <= atMs) {
    projected.clearedAt = alert.clearedAt;
  }
  return projected;
}

/** Filters and orders alerts according to `AlertsQuery` (including `at` replay). */
export function filterAndSortAlerts(
  alerts: readonly AlertEvent[],
  query: AlertStoreQuery = {},
): AlertEvent[] {
  const atMs = query.at !== undefined ? Date.parse(normalizeTs(query.at)) : null;
  const results: AlertEvent[] = [];

  for (const alert of alerts) {
    const projected = atMs === null ? structuredClone(alert) : projectAlertAsOf(alert, atMs);
    if (projected === null) continue;
    if (query.level !== undefined && projected.level !== query.level) continue;
    if (query.state !== undefined) {
      const currentState = alertState(projected);
      if (query.state === 'open') {
        if (currentState === 'cleared') continue;
      } else if (currentState !== query.state) {
        continue;
      }
    }
    results.push(projected);
  }

  return results.sort((a, b) => {
    const cmp = Date.parse(b.raisedAt) - Date.parse(a.raisedAt);
    return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
  });
}

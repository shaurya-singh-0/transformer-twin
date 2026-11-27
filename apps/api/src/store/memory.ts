import {
  type AlertEvent,
  type AssetConfig,
  type HistoryResponse,
  normalizeTs,
  type Tick,
} from '@twin/shared';
import { downsampleTicks, filterAndSortAlerts, resolveTargetHistoryPoints } from './history';
import type {
  AlertStoreQuery,
  AssetSnapshotRecord,
  HistoryStoreQuery,
  PersistTickParams,
  TwinStore,
} from './types';

/**
 * In-memory `TwinStore` implementation used by unit/Supertest suites and offline runs.
 */
export class InMemoryStore implements TwinStore {
  private readonly assets = new Map<string, AssetConfig>();
  private readonly ticksByAsset = new Map<string, Tick[]>();
  private readonly readingTsByAsset = new Map<string, Set<string>>();
  private readonly snapshots = new Map<string, AssetSnapshotRecord>();
  private readonly alertsById = new Map<string, AlertEvent>();

  async init(): Promise<void> {}

  async close(): Promise<void> {}

  async ping(): Promise<boolean> {
    return true;
  }

  async upsertAsset(config: AssetConfig): Promise<void> {
    this.assets.set(config.assetId, structuredClone(config));
  }

  async listAssets(): Promise<Array<{ assetId: string; name: string }>> {
    return [...this.assets.values()]
      .map((cfg) => ({ assetId: cfg.assetId, name: cfg.name }))
      .sort((a, b) => a.assetId.localeCompare(b.assetId));
  }

  async getAsset(assetId: string): Promise<AssetConfig | null> {
    const cfg = this.assets.get(assetId);
    return cfg ? structuredClone(cfg) : null;
  }

  async hasReading(assetId: string, ts: string): Promise<boolean> {
    const normalized = normalizeTs(ts);
    return this.readingTsByAsset.get(assetId)?.has(normalized) ?? false;
  }

  async getLatestTick(assetId: string): Promise<Tick | null> {
    const list = this.ticksByAsset.get(assetId);
    if (!list || list.length === 0) return null;
    return structuredClone(list[list.length - 1]!);
  }

  async getTickAt(assetId: string, atIso: string): Promise<Tick | null> {
    const list = this.ticksByAsset.get(assetId);
    if (!list || list.length === 0) return null;
    const atMs = Date.parse(normalizeTs(atIso));
    // Ticks are stored in ascending timestamp order; binary search the rightmost tick <= atMs.
    let lo = 0;
    let hi = list.length - 1;
    let matchIdx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const midMs = Date.parse(list[mid]!.reading.ts);
      if (midMs <= atMs) {
        matchIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return matchIdx === -1 ? null : structuredClone(list[matchIdx]!);
  }

  async persistTickStep(params: PersistTickParams): Promise<void> {
    const normalizedTs = normalizeTs(params.reading.ts);
    let tsSet = this.readingTsByAsset.get(params.assetId);
    if (!tsSet) {
      tsSet = new Set<string>();
      this.readingTsByAsset.set(params.assetId, tsSet);
    }
    tsSet.add(normalizedTs);

    let list = this.ticksByAsset.get(params.assetId);
    if (!list) {
      list = [];
      this.ticksByAsset.set(params.assetId, list);
    }
    list.push(structuredClone({ reading: params.reading, output: params.output }));

    for (const alert of params.raisedAlerts) {
      this.alertsById.set(alert.id, structuredClone(alert));
    }
    for (const alert of params.clearedAlerts) {
      this.alertsById.set(alert.id, structuredClone(alert));
    }

    this.snapshots.set(params.assetId, structuredClone(params.snapshot));
  }

  async getSnapshot(assetId: string): Promise<AssetSnapshotRecord | null> {
    const snap = this.snapshots.get(assetId);
    return snap ? structuredClone(snap) : null;
  }

  async saveSnapshot(snapshot: AssetSnapshotRecord): Promise<void> {
    this.snapshots.set(snapshot.assetId, structuredClone(snapshot));
  }

  async getAlerts(assetId: string, query: AlertStoreQuery = {}): Promise<AlertEvent[]> {
    const assetAlerts = [...this.alertsById.values()].filter((a) => a.assetId === assetId);
    return filterAndSortAlerts(assetAlerts, query);
  }

  async getAlertById(alertId: string): Promise<AlertEvent | null> {
    const alert = this.alertsById.get(alertId);
    return alert ? structuredClone(alert) : null;
  }

  async upsertAlert(alert: AlertEvent): Promise<void> {
    this.alertsById.set(alert.id, structuredClone(alert));
  }

  async getHistory(assetId: string, query: HistoryStoreQuery): Promise<HistoryResponse> {
    const from = normalizeTs(query.from);
    const to = normalizeTs(query.to);
    const fromMs = Date.parse(from);
    const toMs = Date.parse(to);

    const list = this.ticksByAsset.get(assetId) ?? [];
    const inRange = list.filter((t) => {
      const ms = Date.parse(t.reading.ts);
      return ms >= fromMs && ms <= toMs;
    });

    const targetPoints = resolveTargetHistoryPoints(query.points);
    const points = downsampleTicks(inRange, from, to, targetPoints);

    const alerts = [...this.alertsById.values()]
      .filter((a) => {
        if (a.assetId !== assetId) return false;
        const raisedMs = Date.parse(a.raisedAt);
        return raisedMs >= fromMs && raisedMs <= toMs;
      })
      .sort((a, b) => Date.parse(a.raisedAt) - Date.parse(b.raisedAt))
      .map((a) => structuredClone(a));

    return {
      assetId,
      from,
      to,
      points,
      alerts,
    };
  }

  async resetRunState(): Promise<void> {
    this.ticksByAsset.clear();
    this.readingTsByAsset.clear();
    this.snapshots.clear();
    this.alertsById.clear();
  }
}

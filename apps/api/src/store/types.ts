import type {
  AlertEvent,
  AlertFilter,
  AssetConfig,
  HistoryResponse,
  Level,
  Reading,
  Tick,
  TwinOutput,
  TwinSnapshot,
} from '@twin/shared';
import type { AlertEngineState } from '@twin/twin-core';

/** Persisted per-asset execution state so the API resumes identically across restarts. */
export interface AssetSnapshotRecord {
  assetId: string;
  ts: string | null;
  twinSnapshot: TwinSnapshot;
  alertState: AlertEngineState;
}

export interface PersistTickParams {
  assetId: string;
  reading: Reading;
  output: TwinOutput;
  raisedAlerts: AlertEvent[];
  clearedAlerts: AlertEvent[];
  snapshot: AssetSnapshotRecord;
}

export interface AlertStoreQuery {
  state?: AlertFilter;
  level?: Level;
  at?: string;
}

export interface HistoryStoreQuery {
  from: string;
  to: string;
  points?: number;
}

/**
 * Persistence abstraction for `@twin/api` (`MongoStore` in production, `InMemoryStore` in unit tests).
 */
export interface TwinStore {
  init(): Promise<void>;
  close(): Promise<void>;
  ping(): Promise<boolean>;

  upsertAsset(config: AssetConfig): Promise<void>;
  listAssets(): Promise<Array<{ assetId: string; name: string }>>;
  getAsset(assetId: string): Promise<AssetConfig | null>;

  hasReading(assetId: string, ts: string): Promise<boolean>;
  getLatestTick(assetId: string): Promise<Tick | null>;
  getTickAt(assetId: string, atIso: string): Promise<Tick | null>;

  persistTickStep(params: PersistTickParams): Promise<void>;
  getSnapshot(assetId: string): Promise<AssetSnapshotRecord | null>;
  saveSnapshot(snapshot: AssetSnapshotRecord): Promise<void>;

  getAlerts(assetId: string, query?: AlertStoreQuery): Promise<AlertEvent[]>;
  getAlertById(alertId: string): Promise<AlertEvent | null>;
  upsertAlert(alert: AlertEvent): Promise<void>;

  getHistory(assetId: string, query: HistoryStoreQuery): Promise<HistoryResponse>;
  resetRunState(): Promise<void>;
}

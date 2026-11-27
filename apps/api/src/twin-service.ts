import {
  type AlertEvent,
  type AssetConfig,
  AssetConfigSchema,
  type ExplainEntry,
  fromZodError,
  type HistoryResponse,
  type IngestBatchResponse,
  type IngestResponse,
  minutesBetween,
  normalizeTs,
  NotFoundError,
  type Reading,
  ReadingSchema,
  type Tick,
  type Twin,
  type TwinOutput,
  ValidationError,
  type WhatIfResult,
  type WhatIfScenario,
  WhatIfScenarioSchema,
} from '@twin/shared';
import {
  type AlertEngine,
  createAlertEngine,
  createDemoAssetConfig,
  createTwin,
  explain,
  restoreTwin,
  whatIf,
} from '@twin/twin-core';
import type { Logger } from 'pino';
import { DEFAULT_MAX_INGEST_BATCH_SIZE, DEFAULT_TICK_MINUTES } from './config';
import type { SseHub } from './sse';
import type { AlertStoreQuery, HistoryStoreQuery, TwinStore } from './store/types';

interface AssetRuntime {
  config: AssetConfig;
  twin: Twin;
  alertEngine: AlertEngine;
  lastTs: string | null;
}

export interface TwinServiceOptions {
  store: TwinStore;
  sseHub: SseHub;
  logger: Logger;
  defaultAssets?: AssetConfig[];
  defaultTickMinutes?: number;
  maxBatchSize?: number;
}

/**
 * Coordinates twin evaluation (`@twin/twin-core`), alert state, Mongo/memory
 * persistence, replay lookups, what-if simulations, explain entries, and SSE broadcasts.
 */
export class TwinService {
  private readonly store: TwinStore;
  private readonly sseHub: SseHub;
  private readonly logger: Logger;
  private readonly defaultAssets: AssetConfig[];
  private readonly defaultTickMinutes: number;
  private readonly maxBatchSize: number;

  private readonly runtimes = new Map<string, AssetRuntime>();
  private readonly locks = new Map<string, Promise<void>>();

  constructor(options: TwinServiceOptions) {
    this.store = options.store;
    this.sseHub = options.sseHub;
    this.logger = options.logger;
    this.defaultAssets = options.defaultAssets ?? [createDemoAssetConfig()];
    this.defaultTickMinutes = options.defaultTickMinutes ?? DEFAULT_TICK_MINUTES;
    this.maxBatchSize = options.maxBatchSize ?? DEFAULT_MAX_INGEST_BATCH_SIZE;
  }

  async init(): Promise<void> {
    await this.store.init();
    for (const asset of this.defaultAssets) {
      const parsed = AssetConfigSchema.parse(asset);
      // Verify the asset parameters can instantiate a twin at startup (CC-002).
      createTwin(parsed);
      await this.store.upsertAsset(parsed);
    }
  }

  async registerAsset(config: AssetConfig): Promise<void> {
    const parsed = AssetConfigSchema.safeParse(config);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid AssetConfig');
    }
    createTwin(parsed.data);
    await this.store.upsertAsset(parsed.data);
    this.runtimes.delete(parsed.data.assetId);
  }

  async listAssets(): Promise<Array<{ assetId: string; name: string }>> {
    return this.store.listAssets();
  }

  async getAsset(assetId: string): Promise<AssetConfig> {
    const cfg = await this.store.getAsset(assetId);
    if (!cfg) {
      throw new NotFoundError(`Asset "${assetId}" not found`, { assetId });
    }
    return cfg;
  }

  async ingestReading(rawReading: Reading): Promise<IngestResponse> {
    const parsed = ReadingSchema.safeParse(rawReading);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid Reading');
    }
    const normalizedTs = normalizeTs(parsed.data.ts);
    const reading: Reading = { ...parsed.data, ts: normalizedTs };

    return this.withAssetLock(reading.assetId, () => this.ingestLocked(reading));
  }

  async ingestBatch(rawReadings: readonly Reading[]): Promise<IngestBatchResponse> {
    if (rawReadings.length === 0) {
      throw new ValidationError('Batch readings array must contain at least 1 reading');
    }
    if (rawReadings.length > this.maxBatchSize) {
      throw new ValidationError(`Batch exceeds maximum size of ${this.maxBatchSize} readings`, {
        maxBatchSize: this.maxBatchSize,
        received: rawReadings.length,
      });
    }

    let accepted = 0;
    let duplicates = 0;
    for (const raw of rawReadings) {
      const res = await this.ingestReading(raw);
      if (res.duplicate) {
        duplicates += 1;
      } else if (res.accepted) {
        accepted += 1;
      }
    }
    return { accepted, duplicates };
  }

  async getState(assetId: string, at?: string): Promise<Tick> {
    await this.getAsset(assetId);
    const tick =
      at !== undefined
        ? await this.store.getTickAt(assetId, normalizeTs(at))
        : await this.store.getLatestTick(assetId);

    if (!tick) {
      throw new NotFoundError(
        at !== undefined
          ? `No twin state recorded for asset "${assetId}" at or before ${at}`
          : `No twin state recorded yet for asset "${assetId}"`,
        { assetId, ...(at !== undefined ? { at } : {}) },
      );
    }
    return tick;
  }

  async getHistory(assetId: string, query: HistoryStoreQuery): Promise<HistoryResponse> {
    await this.getAsset(assetId);
    return this.store.getHistory(assetId, query);
  }

  async getAlerts(assetId: string, query: AlertStoreQuery = {}): Promise<AlertEvent[]> {
    await this.getAsset(assetId);
    return this.store.getAlerts(assetId, query);
  }

  async ackAlert(alertId: string): Promise<AlertEvent> {
    const existing = await this.store.getAlertById(alertId);
    if (!existing) {
      throw new NotFoundError(`Alert "${alertId}" not found`, { alertId });
    }

    return this.withAssetLock(existing.assetId, async () => {
      const runtime = await this.loadOrCreateRuntime(existing.assetId);
      const current = await this.store.getAlertById(alertId);
      if (!current) {
        throw new NotFoundError(`Alert "${alertId}" not found`, { alertId });
      }
      const alreadyAcked = current.ackedAt !== undefined;
      const ackTs = runtime.lastTs ?? new Date().toISOString();
      const updated = runtime.alertEngine.ack(alertId, ackTs);

      if (!alreadyAcked) {
        await this.store.upsertAlert(updated);
        await this.store.saveSnapshot({
          assetId: existing.assetId,
          ts: runtime.lastTs,
          twinSnapshot: runtime.twin.snapshot(),
          alertState: runtime.alertEngine.snapshot(),
        });
        this.sseHub.broadcastAlert(existing.assetId, updated);
      }

      return updated;
    });
  }

  async runWhatIf(assetId: string, rawScenario: WhatIfScenario): Promise<WhatIfResult> {
    const parsed = WhatIfScenarioSchema.safeParse(rawScenario);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid WhatIfScenario');
    }

    return this.withAssetLock(assetId, async () => {
      const runtime = await this.loadOrCreateRuntime(assetId);
      return whatIf(runtime.twin.snapshot(), parsed.data);
    });
  }

  async explainMetric(assetId: string, metricId: string, at?: string): Promise<ExplainEntry> {
    const tick = await this.getState(assetId, at);
    return explain(tick.output, metricId);
  }

  async resetRunState(): Promise<void> {
    const assets = await this.store.listAssets();
    // Drain active locks for all known assets before wiping state.
    await Promise.all(assets.map((a) => this.locks.get(a.assetId) ?? Promise.resolve()));
    this.runtimes.clear();
    await this.store.resetRunState();
    this.logger.info('Twin API run state cleared');
  }

  private async ingestLocked(reading: Reading): Promise<IngestResponse> {
    const { assetId, ts } = reading;
    const runtime = await this.loadOrCreateRuntime(assetId);

    if (await this.store.hasReading(assetId, ts)) {
      return { accepted: false, duplicate: true, ts };
    }

    const tsMs = Date.parse(ts);
    const lastTsMs = runtime.lastTs !== null ? Date.parse(runtime.lastTs) : null;
    if (lastTsMs !== null && tsMs < lastTsMs) {
      throw new ValidationError('Out-of-order reading timestamp', {
        assetId,
        lastTs: runtime.lastTs,
        receivedTs: ts,
      });
    }

    const dtMin =
      runtime.lastTs === null ? this.defaultTickMinutes : minutesBetween(runtime.lastTs, ts);

    let output: TwinOutput;
    let raised: AlertEvent[];
    let cleared: AlertEvent[];
    try {
      output = runtime.twin.step(reading, dtMin);
      const alertStep = runtime.alertEngine.step(output, dtMin);
      raised = alertStep.raised;
      cleared = alertStep.cleared;
      runtime.lastTs = ts;

      await this.store.persistTickStep({
        assetId,
        reading,
        output,
        raisedAlerts: raised,
        clearedAlerts: cleared,
        snapshot: {
          assetId,
          ts,
          twinSnapshot: runtime.twin.snapshot(),
          alertState: runtime.alertEngine.snapshot(),
        },
      });
    } catch (err) {
      // Evict in-memory runtime if persistence/step failed so next call re-hydrates cleanly.
      this.runtimes.delete(assetId);
      throw err;
    }

    this.sseHub.broadcastTick(assetId, { reading, output });
    for (const alert of raised) {
      this.sseHub.broadcastAlert(assetId, alert);
    }
    for (const alert of cleared) {
      this.sseHub.broadcastAlert(assetId, alert);
    }

    return { accepted: true, duplicate: false, ts };
  }

  private async loadOrCreateRuntime(assetId: string): Promise<AssetRuntime> {
    const cached = this.runtimes.get(assetId);
    if (cached) return cached;

    const config = await this.getAsset(assetId);
    const snapshot = await this.store.getSnapshot(assetId);

    const twin = snapshot ? restoreTwin(snapshot.twinSnapshot) : createTwin(config);
    const alertEngine = snapshot
      ? createAlertEngine(config, snapshot.alertState)
      : createAlertEngine(config);

    const runtime: AssetRuntime = {
      config,
      twin,
      alertEngine,
      lastTs: snapshot?.ts ?? null,
    };
    this.runtimes.set(assetId, runtime);
    return runtime;
  }

  private async withAssetLock<T>(assetId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(assetId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => gate);
    this.locks.set(assetId, chained);

    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(assetId) === chained) {
        this.locks.delete(assetId);
      }
    }
  }
}

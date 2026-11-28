import {
  type AlertEvent,
  type AssetConfig,
  GAS_KEYS,
  type GasKey,
  type HistoryPoint,
  type HistoryResponse,
  normalizeTs,
  type Reading,
  type Tick,
  type TwinOutput,
} from '@twin/shared';
import { type Collection, type Db, type Document, MongoClient } from 'mongodb';
import {
  computeBucketWidthMs,
  filterAndSortAlerts,
  resolveTargetHistoryPoints,
  tickToHistoryPoint,
} from './history';
import type {
  AlertStoreQuery,
  AssetSnapshotRecord,
  HistoryStoreQuery,
  PersistTickParams,
  TwinStore,
} from './types';

interface AssetDoc {
  _id: string;
  config: AssetConfig;
}

interface ReadingDoc {
  assetId: string;
  ts: string;
  tsDate: Date;
  reading: Reading;
}

interface TwinStateDoc {
  assetId: string;
  ts: string;
  tsDate: Date;
  reading: Reading;
  output: TwinOutput;
}

interface AlertDoc {
  _id: string;
  id: string;
  assetId: string;
  ruleId: string;
  level: AlertEvent['level'];
  raisedAt: string;
  raisedAtDate: Date;
  ackedAt?: string;
  clearedAt?: string;
  message: string;
  evidence: AlertEvent['evidence'];
}

interface SnapshotDoc extends AssetSnapshotRecord {
  _id: string;
}

const COLLECTIONS = {
  assets: 'assets',
  readings: 'readings',
  twinStates: 'twin_states',
  alerts: 'alerts',
  snapshots: 'snapshots',
} as const;

/** Strips `undefined` keys recursively while keeping `null` values intact for Mongo persistence. */
function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function toAlertDoc(alert: AlertEvent): AlertDoc {
  const clean = stripUndefined(alert);
  return {
    _id: clean.id,
    ...clean,
    raisedAtDate: new Date(normalizeTs(clean.raisedAt)),
  };
}

function fromAlertDoc(doc: AlertDoc): AlertEvent {
  const evidence: AlertEvent['evidence'] = {
    metric: doc.evidence.metric,
    value: doc.evidence.value,
    threshold: doc.evidence.threshold,
    ...(doc.evidence.sourceRef ? { sourceRef: doc.evidence.sourceRef } : {}),
  };
  return {
    id: doc.id,
    assetId: doc.assetId,
    ruleId: doc.ruleId,
    level: doc.level,
    raisedAt: doc.raisedAt,
    ...(doc.ackedAt ? { ackedAt: doc.ackedAt } : {}),
    ...(doc.clearedAt ? { clearedAt: doc.clearedAt } : {}),
    message: doc.message,
    evidence,
  };
}

export interface MongoStoreOptions {
  mongoUrl: string;
  dbName: string;
  client?: MongoClient;
}

/**
 * MongoDB 7 `TwinStore` using time-series collections for `readings` and
 * `twin_states` (ADR-5) plus indexed collections for `assets`, `alerts`, and `snapshots`.
 */
export class MongoStore implements TwinStore {
  private readonly client: MongoClient;
  private readonly ownsClient: boolean;
  private readonly dbName: string;
  private db: Db | null = null;

  constructor(options: MongoStoreOptions) {
    this.client = options.client ?? new MongoClient(options.mongoUrl);
    this.ownsClient = options.client === undefined;
    this.dbName = options.dbName;
  }

  private getDb(): Db {
    if (!this.db) {
      throw new Error('MongoStore.init() must be called before querying');
    }
    return this.db;
  }

  private assetsCol(): Collection<AssetDoc> {
    return this.getDb().collection<AssetDoc>(COLLECTIONS.assets);
  }

  private readingsCol(): Collection<ReadingDoc> {
    return this.getDb().collection<ReadingDoc>(COLLECTIONS.readings);
  }

  private twinStatesCol(): Collection<TwinStateDoc> {
    return this.getDb().collection<TwinStateDoc>(COLLECTIONS.twinStates);
  }

  private alertsCol(): Collection<AlertDoc> {
    return this.getDb().collection<AlertDoc>(COLLECTIONS.alerts);
  }

  private snapshotsCol(): Collection<SnapshotDoc> {
    return this.getDb().collection<SnapshotDoc>(COLLECTIONS.snapshots);
  }

  private async ensureTimeSeriesCollection(name: string): Promise<void> {
    const db = this.getDb();
    const existing = await db.listCollections({ name }).toArray();
    if (existing.length === 0) {
      await db.createCollection(name, {
        timeseries: {
          timeField: 'tsDate',
          metaField: 'assetId',
          granularity: 'minutes',
        },
      });
    }
  }

  private async ensureRunCollectionsAndIndexes(): Promise<void> {
    await this.ensureTimeSeriesCollection(COLLECTIONS.readings);
    await this.ensureTimeSeriesCollection(COLLECTIONS.twinStates);
    await this.readingsCol().createIndex({ assetId: 1, tsDate: -1 });
    await this.twinStatesCol().createIndex({ assetId: 1, tsDate: -1 });
    await this.alertsCol().createIndex({ assetId: 1, raisedAtDate: -1 });
  }

  async init(): Promise<void> {
    await this.client.connect();
    this.db = this.client.db(this.dbName);
    await this.ensureRunCollectionsAndIndexes();
  }

  async close(): Promise<void> {
    if (this.ownsClient) {
      await this.client.close();
    }
    this.db = null;
  }

  async ping(): Promise<boolean> {
    try {
      if (!this.db) return false;
      const res = await this.db.admin().command({ ping: 1 });
      return res['ok'] === 1;
    } catch {
      return false;
    }
  }

  async upsertAsset(config: AssetConfig): Promise<void> {
    const clean = stripUndefined(config);
    await this.assetsCol().updateOne(
      { _id: clean.assetId },
      { $set: { config: clean } },
      { upsert: true },
    );
  }

  async listAssets(): Promise<Array<{ assetId: string; name: string }>> {
    const docs = await this.assetsCol()
      .find({}, { projection: { _id: 0, 'config.assetId': 1, 'config.name': 1 } })
      .sort({ _id: 1 })
      .toArray();
    return docs.map((d) => ({ assetId: d.config.assetId, name: d.config.name }));
  }

  async getAsset(assetId: string): Promise<AssetConfig | null> {
    const doc = await this.assetsCol().findOne({ _id: assetId });
    return doc ? doc.config : null;
  }

  async hasReading(assetId: string, ts: string): Promise<boolean> {
    const tsDate = new Date(normalizeTs(ts));
    const doc = await this.readingsCol().findOne({ assetId, tsDate }, { projection: { _id: 1 } });
    return doc !== null;
  }

  async getLatestTick(assetId: string): Promise<Tick | null> {
    const doc = await this.twinStatesCol().findOne(
      { assetId },
      { sort: { tsDate: -1 }, projection: { _id: 0, reading: 1, output: 1 } },
    );
    return doc ? { reading: doc.reading, output: doc.output } : null;
  }

  async getTickAt(assetId: string, atIso: string): Promise<Tick | null> {
    const atDate = new Date(normalizeTs(atIso));
    const doc = await this.twinStatesCol().findOne(
      { assetId, tsDate: { $lte: atDate } },
      { sort: { tsDate: -1 }, projection: { _id: 0, reading: 1, output: 1 } },
    );
    return doc ? { reading: doc.reading, output: doc.output } : null;
  }

  async persistTickStep(params: PersistTickParams): Promise<void> {
    const normalizedTs = normalizeTs(params.reading.ts);
    const tsDate = new Date(normalizedTs);
    const cleanReading = stripUndefined({ ...params.reading, ts: normalizedTs });
    const cleanOutput = stripUndefined({ ...params.output, ts: normalizedTs });

    await this.readingsCol().insertOne({
      assetId: params.assetId,
      ts: normalizedTs,
      tsDate,
      reading: cleanReading,
    });

    await this.twinStatesCol().insertOne({
      assetId: params.assetId,
      ts: normalizedTs,
      tsDate,
      reading: cleanReading,
      output: cleanOutput,
    });

    const changedAlerts = [...params.raisedAlerts, ...params.clearedAlerts];
    if (changedAlerts.length > 0) {
      await this.alertsCol().bulkWrite(
        changedAlerts.map((alert) => ({
          replaceOne: {
            filter: { _id: alert.id },
            replacement: toAlertDoc(alert),
            upsert: true,
          },
        })),
      );
    }

    await this.saveSnapshot(params.snapshot);
  }

  async getSnapshot(assetId: string): Promise<AssetSnapshotRecord | null> {
    const doc = await this.snapshotsCol().findOne({ _id: assetId });
    if (!doc) return null;
    return {
      assetId: doc.assetId,
      ts: doc.ts,
      twinSnapshot: doc.twinSnapshot,
      alertState: doc.alertState,
    };
  }

  async saveSnapshot(snapshot: AssetSnapshotRecord): Promise<void> {
    const clean = stripUndefined(snapshot);
    await this.snapshotsCol().updateOne({ _id: clean.assetId }, { $set: clean }, { upsert: true });
  }

  async getAlerts(assetId: string, query: AlertStoreQuery = {}): Promise<AlertEvent[]> {
    const filter: Record<string, unknown> = { assetId };
    if (query.at !== undefined) {
      filter['raisedAtDate'] = { $lte: new Date(normalizeTs(query.at)) };
    }
    const docs = await this.alertsCol().find(filter).toArray();
    return filterAndSortAlerts(docs.map(fromAlertDoc), query);
  }

  async getAlertById(alertId: string): Promise<AlertEvent | null> {
    const doc = await this.alertsCol().findOne({ _id: alertId });
    return doc ? fromAlertDoc(doc) : null;
  }

  async upsertAlert(alert: AlertEvent): Promise<void> {
    const doc = toAlertDoc(alert);
    await this.alertsCol().replaceOne({ _id: doc._id }, doc, { upsert: true });
  }

  async getHistory(assetId: string, query: HistoryStoreQuery): Promise<HistoryResponse> {
    const from = normalizeTs(query.from);
    const to = normalizeTs(query.to);
    const fromMs = Date.parse(from);
    const toMs = Date.parse(to);
    const fromDate = new Date(fromMs);
    const toDate = new Date(toMs);
    const match = { assetId, tsDate: { $gte: fromDate, $lte: toDate } };

    const targetPoints = resolveTargetHistoryPoints(query.points);
    const count = await this.twinStatesCol().countDocuments(match);

    let points: HistoryPoint[];
    if (count === 0) {
      points = [];
    } else if (count <= targetPoints) {
      const docs = await this.twinStatesCol()
        .find(match, { sort: { tsDate: 1 }, projection: { _id: 0, reading: 1, output: 1 } })
        .toArray();
      points = docs.map((d) => tickToHistoryPoint({ reading: d.reading, output: d.output }));
    } else {
      const [firstDoc, lastDoc] = await Promise.all([
        this.twinStatesCol().findOne(match, {
          sort: { tsDate: 1 },
          projection: { _id: 0, tsDate: 1 },
        }),
        this.twinStatesCol().findOne(match, {
          sort: { tsDate: -1 },
          projection: { _id: 0, tsDate: 1 },
        }),
      ]);
      const dataFromMs = firstDoc ? Math.max(fromMs, firstDoc.tsDate.getTime()) : fromMs;
      const dataToMs = lastDoc ? Math.min(toMs, lastDoc.tsDate.getTime()) : toMs;
      const effectiveFromMs = dataFromMs <= dataToMs ? dataFromMs : fromMs;
      const effectiveToMs = dataFromMs <= dataToMs ? dataToMs : toMs;
      const bucketMs = computeBucketWidthMs(effectiveFromMs, effectiveToMs, targetPoints);
      const groupStage: Record<string, unknown> = {
        _id: {
          $floor: {
            $divide: [{ $subtract: [{ $toLong: '$tsDate' }, effectiveFromMs] }, bucketMs],
          },
        },
        ts: { $max: '$ts' },
        loadK: { $avg: '$reading.loadK' },
        ambientC: { $avg: '$reading.ambientC' },
        topOilC: { $avg: '$reading.topOilC' },
        topOilModelC: { $avg: '$output.thermal.topOilModelC' },
        hotSpotC: { $max: '$output.thermal.hotSpotC' },
        faa: { $max: '$output.aging.faa' },
        lolPct: { $max: '$output.aging.lolPct' },
        healthScore: { $min: '$output.health.score' },
        dgaStatus: { $max: '$output.dga.overallStatus' },
        pdQPc: { $max: '$output.pd.qPc' },
      };
      for (const key of GAS_KEYS) {
        groupStage[`gas_${key}`] = { $max: `$output.dga.perGas.${key}.ppm` };
      }

      const rows = await this.twinStatesCol()
        .aggregate<Document>([{ $match: match }, { $group: groupStage }, { $sort: { _id: 1 } }])
        .toArray();

      points = rows.map((row) => {
        const gas: Partial<Record<GasKey, number | null>> = {};
        for (const key of GAS_KEYS) {
          const v = row[`gas_${key}`];
          if (typeof v === 'number') {
            gas[key] = v;
          }
        }
        const rawStatus = row['dgaStatus'];
        const dgaStatus = rawStatus === 1 || rawStatus === 2 || rawStatus === 3 ? rawStatus : null;
        return {
          ts: String(row['ts']),
          loadK: Number(row['loadK']),
          ambientC: Number(row['ambientC']),
          topOilC: typeof row['topOilC'] === 'number' ? row['topOilC'] : null,
          topOilModelC: Number(row['topOilModelC']),
          hotSpotC: Number(row['hotSpotC']),
          faa: Number(row['faa']),
          lolPct: Number(row['lolPct']),
          healthScore: Number(row['healthScore']),
          dgaStatus,
          gas,
          pdQPc: typeof row['pdQPc'] === 'number' ? row['pdQPc'] : null,
        };
      });
    }

    const alertDocs = await this.alertsCol()
      .find({ assetId, raisedAtDate: { $gte: fromDate, $lte: toDate } })
      .sort({ raisedAtDate: 1 })
      .toArray();

    return {
      assetId,
      from,
      to,
      points,
      alerts: alertDocs.map(fromAlertDoc),
    };
  }

  async resetRunState(): Promise<void> {
    const db = this.getDb();
    await Promise.all([
      db
        .collection(COLLECTIONS.readings)
        .drop()
        .catch(() => false),
      db
        .collection(COLLECTIONS.twinStates)
        .drop()
        .catch(() => false),
      this.alertsCol().deleteMany({}),
      this.snapshotsCol().deleteMany({}),
    ]);
    await this.ensureRunCollectionsAndIndexes();
  }
}

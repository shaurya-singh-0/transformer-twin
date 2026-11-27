import { createSimulator } from '../../simulator/src/index';
import { HistoryResponseSchema, StateResponseSchema } from '@twin/shared';
import { MongoClient } from 'mongodb';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApiApp } from './app';
import { DEFAULT_MONGO_URL } from './config';
import { MongoStore } from './store/mongo';

const MONGO_URL = process.env.MONGO_URL?.trim() || DEFAULT_MONGO_URL;

async function canUseMongo(): Promise<boolean> {
  const client = new MongoClient(MONGO_URL, {
    serverSelectionTimeoutMS: 1000,
    connectTimeoutMS: 1000,
  });
  try {
    await client.connect();
    await client.db('admin').command({ ping: 1 });
    return true;
  } catch {
    return false;
  } finally {
    await client.close().catch(() => {});
  }
}

const mongoAvailable = await canUseMongo();
const testDbName = `twin_w6_test_${Date.now()}`;

describe.runIf(mongoAvailable)(
  'MongoStore integration (time-series, aggregation, snapshot)',
  () => {
    const storesToClose: MongoStore[] = [];

    afterAll(async () => {
      for (const s of storesToClose) {
        await s.close().catch(() => {});
      }
      if (mongoAvailable) {
        const cleanup = new MongoClient(MONGO_URL);
        await cleanup.connect();
        await cleanup.db(testDbName).dropDatabase();
        await cleanup.close();
      }
    });

    it('creates time-series collections, persists ticks/alerts, downsamples via aggregation, and resumes from snapshot', async () => {
      const store1 = new MongoStore({ mongoUrl: MONGO_URL, dbName: testDbName });
      storesToClose.push(store1);
      const api1 = createApiApp({ store: store1, heartbeatMs: 0 });
      await api1.init();

      // Verify MongoDB time-series collections exist
      const verifyClient = new MongoClient(MONGO_URL);
      await verifyClient.connect();
      const cols = await verifyClient.db(testDbName).listCollections().toArray();
      await verifyClient.close();
      const colTypes = new Map(cols.map((c) => [c.name, c.type]));
      expect(colTypes.get('readings')).toBe('timeseries');
      expect(colTypes.get('twin_states')).toBe('timeseries');

      const sim = createSimulator({ scenario: 'thermal_fault', seed: 4 });
      const { readings } = sim.stepBatch(120);

      // Ingest first 80 ticks
      const batch1 = await request(api1.app)
        .post('/api/ingest/batch')
        .send({ readings: readings.slice(0, 80) });
      expect(batch1.status).toBe(200);
      expect(batch1.body).toEqual({ accepted: 80, duplicates: 0 });

      // Re-ingest overlapping slice to verify duplicate detection in Mongo
      const dupRes = await request(api1.app).post('/api/ingest').send(readings[10]!);
      expect(dupRes.status).toBe(200);
      expect(dupRes.body).toEqual({ accepted: false, duplicate: true, ts: readings[10]!.ts });

      // Close api1 and resume from MongoStore in api2
      await api1.close();

      const store2 = new MongoStore({ mongoUrl: MONGO_URL, dbName: testDbName });
      storesToClose.push(store2);
      const api2 = createApiApp({ store: store2, heartbeatMs: 0 });
      await api2.init();

      const batch2 = await request(api2.app)
        .post('/api/ingest/batch')
        .send({ readings: readings.slice(80) });
      expect(batch2.status).toBe(200);
      expect(batch2.body).toEqual({ accepted: 40, duplicates: 0 });

      // Verify replay at tick 45
      const replayRes = await request(api2.app)
        .get('/api/assets/TR-01/state')
        .query({ at: readings[45]!.ts });
      expect(replayRes.status).toBe(200);
      expect(StateResponseSchema.parse(replayRes.body).reading.ts).toBe(readings[45]!.ts);

      // Verify server-side MongoDB aggregation downsampling (120 ticks -> <= 20 points)
      const histRes = await request(api2.app)
        .get('/api/assets/TR-01/history')
        .query({ from: readings[0]!.ts, to: readings[119]!.ts, points: 20 });
      expect(histRes.status).toBe(200);
      const history = HistoryResponseSchema.parse(histRes.body);
      expect(history.points.length).toBeGreaterThan(5);
      expect(history.points.length).toBeLessThanOrEqual(20);
      expect(history.alerts.length).toBeGreaterThan(0);

      // Small range (count <= points) returns raw ticks without aggregation loss
      const smallHistRes = await request(api2.app)
        .get('/api/assets/TR-01/history')
        .query({ from: readings[0]!.ts, to: readings[9]!.ts, points: 50 });
      expect(smallHistRes.status).toBe(200);
      expect(HistoryResponseSchema.parse(smallHistRes.body).points).toHaveLength(10);

      // Ack alert and verify persistence
      const alertId = history.alerts[0]!.id;
      const ackRes = await request(api2.app).post(`/api/alerts/${alertId}/ack`);
      expect(ackRes.status).toBe(200);
      expect(ackRes.body.alert.ackedAt).toBe(readings[119]!.ts);

      // Reset run state and confirm ticks cleared while asset TR-01 stays registered
      await api2.service.resetRunState();
      expect((await request(api2.app).get('/api/assets/TR-01')).status).toBe(200);
      expect((await request(api2.app).get('/api/assets/TR-01/state')).status).toBe(404);
      await api2.close();
    });
  },
);

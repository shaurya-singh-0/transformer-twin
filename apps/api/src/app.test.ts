import { type AddressInfo, connect, createServer } from 'node:net';
import type { Server } from 'node:http';
import { createSimulator, createSimulatorController } from '../../simulator/src/index';
import {
  AckResponseSchema,
  AlertsResponseSchema,
  ApiErrorSchema,
  AssetListResponseSchema,
  AssetResponseSchema,
  ExplainEntrySchema,
  HealthResponseSchema,
  HistoryResponseSchema,
  IngestBatchResponseSchema,
  IngestResponseSchema,
  parseStreamEvent,
  SimStatusSchema,
  StateResponseSchema,
  WhatIfResultSchema,
} from '@twin/shared';
import { makeReading } from '@twin/shared/mocks';
import { buildAssetConfig } from '@twin/twin-core';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApiApp, type ApiAppHandle } from './app';
import { loadApiConfig } from './config';
import { createLogger } from './logger';
import { createSimProxy } from './sim-proxy';
import { InMemoryStore } from './store/memory';

async function canUseLoopback(): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once('error', () => resolve(false));
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as AddressInfo;
      const sock = connect(port, '127.0.0.1');
      const finish = (ok: boolean): void => {
        sock.destroy();
        srv.close(() => resolve(ok));
      };
      sock.once('connect', () => finish(true));
      sock.once('error', () => finish(false));
    });
  });
}

const loopbackAvailable = await canUseLoopback();

const handlesToClose: ApiAppHandle[] = [];
const serversToClose: Server[] = [];

async function makeApp(opts: Parameters<typeof createApiApp>[0] = {}): Promise<ApiAppHandle> {
  const handle = createApiApp({ heartbeatMs: 0, ...opts });
  await handle.init();
  handlesToClose.push(handle);
  return handle;
}

afterEach(async () => {
  await Promise.all(
    serversToClose.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))),
  );
  await Promise.all(handlesToClose.splice(0).map((h) => h.close()));
});

describe.runIf(loopbackAvailable)('API health, assets, CORS, and error handling', () => {
  it('returns ok on /health and degraded (503) when store ping fails', async () => {
    const store = new InMemoryStore();
    const { app } = await makeApp({ store });

    const okRes = await request(app).get('/health');
    expect(okRes.status).toBe(200);
    expect(HealthResponseSchema.parse(okRes.body).status).toBe('ok');

    store.ping = async () => false;
    const degRes = await request(app).get('/health');
    expect(degRes.status).toBe(503);
    expect(HealthResponseSchema.parse(degRes.body).status).toBe('degraded');
  });

  it('lists and retrieves TR-01 config with provenance, and returns 404 for unknown assets', async () => {
    const { app } = await makeApp();

    const listRes = await request(app).get('/api/assets');
    expect(listRes.status).toBe(200);
    const list = AssetListResponseSchema.parse(listRes.body);
    expect(list.assets).toHaveLength(1);
    expect(list.assets[0]?.assetId).toBe('TR-01');

    const assetRes = await request(app).get('/api/assets/TR-01');
    expect(assetRes.status).toBe(200);
    const asset = AssetResponseSchema.parse(assetRes.body);
    expect(asset.config.params['thermal.dthetaOrK']?.tag).toBe('verified');

    const missingRes = await request(app).get('/api/assets/TR-99');
    expect(missingRes.status).toBe(404);
    expect(ApiErrorSchema.parse(missingRes.body).error.code).toBe('not_found');
  });

  it('locks CORS to configured origin and formats malformed JSON / unknown routes as ApiError', async () => {
    const { app } = await makeApp({ corsOrigin: 'http://localhost:5173' });

    const allowed = await request(app).get('/health').set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const blocked = await request(app).get('/health').set('Origin', 'https://evil.example.com');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();

    const badJson = await request(app)
      .post('/api/ingest')
      .set('Content-Type', 'application/json')
      .send('{not-json');
    expect(badJson.status).toBe(400);
    expect(ApiErrorSchema.parse(badJson.body).error.code).toBe('validation_error');

    const notFound = await request(app).get('/api/does-not-exist');
    expect(notFound.status).toBe(404);
    expect(ApiErrorSchema.parse(notFound.body).error.code).toBe('not_found');
  });

  it('rejects blank thermal/aging parameters with 422 unavailable_parameter (CC-002)', async () => {
    const { service } = await makeApp();
    const blankThermalAsset = buildAssetConfig({ assetId: 'TR-ONAN', cooling: 'ONAN' });
    await expect(service.registerAsset(blankThermalAsset)).rejects.toMatchObject({
      code: 'unavailable_parameter',
      status: 422,
    });
  });
});

describe.runIf(loopbackAvailable)(
  'Ingestion, idempotency, out-of-order handling, and snapshot resume',
  () => {
    it('ingests readings idempotently across timezone offsets and rejects out-of-order new ticks', async () => {
      const { app } = await makeApp();

      const r1 = makeReading({ ts: '2026-01-15T00:00:00.000Z' });
      const r2 = makeReading({ ts: '2026-01-15T00:05:00.000Z', loadK: 0.9 });

      const res1 = await request(app).post('/api/ingest').send(r1);
      expect(res1.status).toBe(200);
      expect(IngestResponseSchema.parse(res1.body)).toEqual({
        accepted: true,
        duplicate: false,
        ts: '2026-01-15T00:00:00.000Z',
      });

      // Same instant in +05:30 offset is treated as duplicate
      const dupOffset = await request(app)
        .post('/api/ingest')
        .send({ ...r1, ts: '2026-01-15T05:30:00.000+05:30' });
      expect(dupOffset.status).toBe(200);
      expect(IngestResponseSchema.parse(dupOffset.body)).toEqual({
        accepted: false,
        duplicate: true,
        ts: '2026-01-15T00:00:00.000Z',
      });

      const res2 = await request(app).post('/api/ingest').send(r2);
      expect(res2.status).toBe(200);
      expect(res2.body.accepted).toBe(true);

      // Re-posting an earlier already-ingested ts is still idempotent
      const dupEarlier = await request(app).post('/api/ingest').send(r1);
      expect(dupEarlier.status).toBe(200);
      expect(dupEarlier.body.duplicate).toBe(true);

      // Out-of-order unseen timestamp is rejected with 400
      const ooo = await request(app)
        .post('/api/ingest')
        .send(makeReading({ ts: '2026-01-15T00:02:00.000Z' }));
      expect(ooo.status).toBe(400);
      expect(ApiErrorSchema.parse(ooo.body).error.code).toBe('validation_error');
    });

    it('validates batch size limits and reports accepted + duplicate counts', async () => {
      const { app } = await makeApp({ maxBatchSize: 10 });
      const r1 = makeReading({ ts: '2026-01-15T00:00:00.000Z' });
      const r2 = makeReading({ ts: '2026-01-15T00:05:00.000Z' });
      const r3 = makeReading({ ts: '2026-01-15T00:10:00.000Z' });

      const emptyRes = await request(app).post('/api/ingest/batch').send({ readings: [] });
      expect(emptyRes.status).toBe(400);

      const tooBig = Array.from({ length: 11 }, (_, i) =>
        makeReading({ ts: new Date(Date.UTC(2026, 0, 15, 0, i * 5)).toISOString() }),
      );
      const tooBigRes = await request(app).post('/api/ingest/batch').send({ readings: tooBig });
      expect(tooBigRes.status).toBe(400);
      expect(ApiErrorSchema.parse(tooBigRes.body).error.code).toBe('validation_error');

      await request(app).post('/api/ingest').send(r1);
      const batchRes = await request(app)
        .post('/api/ingest/batch')
        .send({ readings: [r1, r2, r3] });
      expect(batchRes.status).toBe(200);
      expect(IngestBatchResponseSchema.parse(batchRes.body)).toEqual({
        accepted: 2,
        duplicates: 1,
      });
    });

    it('resumes identically from persisted TwinSnapshot and AlertEngineState after restart', async () => {
      const sharedStore = new InMemoryStore();
      const sim = createSimulator({ scenario: 'heatwave', seed: 7 });
      const { readings } = sim.stepBatch(30);

      const api1 = await makeApp({ store: sharedStore });
      await request(api1.app)
        .post('/api/ingest/batch')
        .send({ readings: readings.slice(0, 15) });

      // Simulate process restart with fresh TwinService reading from sharedStore
      const api2 = await makeApp({ store: sharedStore });
      await request(api2.app)
        .post('/api/ingest/batch')
        .send({ readings: readings.slice(15) });
      const resumedFinal = await request(api2.app).get('/api/assets/TR-01/state');

      // Compare against continuous single-instance run
      const continuous = await makeApp();
      await request(continuous.app).post('/api/ingest/batch').send({ readings });
      const continuousFinal = await request(continuous.app).get('/api/assets/TR-01/state');

      expect(resumedFinal.body).toEqual(continuousFinal.body);
    });
  },
);

describe.runIf(loopbackAvailable)(
  'State replay (AT6), history downsampling, what-if (AT7), explain, and alerts',
  () => {
    it('downsamples history server-side while preserving peaks and alert markers', async () => {
      const { app } = await makeApp();
      const sim = createSimulator({ scenario: 'heatwave', seed: 3 });
      // 288 ticks = 24 hours of 5-minute simulated ticks
      const { readings } = sim.stepBatch(288);

      const ingest = await request(app).post('/api/ingest/batch').send({ readings });
      expect(ingest.status).toBe(200);
      expect(ingest.body.accepted).toBe(288);

      const from = readings[0]!.ts;
      const to = readings[readings.length - 1]!.ts;
      const histRes = await request(app)
        .get('/api/assets/TR-01/history')
        .query({ from, to, points: 48 });
      expect(histRes.status).toBe(200);
      const history = HistoryResponseSchema.parse(histRes.body);
      expect(history.points.length).toBeGreaterThan(10);
      expect(history.points.length).toBeLessThanOrEqual(48);
      expect(history.alerts.length).toBeGreaterThan(0);

      // Wide range spanning years must still clamp bucket sizing to actual data timestamps
      const wideRes = await request(app)
        .get('/api/assets/TR-01/history')
        .query({ from: '2000-01-01T00:00:00.000Z', to: '2100-01-01T00:00:00.000Z', points: 48 });
      expect(wideRes.status).toBe(200);
      const wideHistory = HistoryResponseSchema.parse(wideRes.body);
      expect(wideHistory.points.length).toBe(48);

      const badRange = await request(app)
        .get('/api/assets/TR-01/history')
        .query({ from: to, to: from });
      expect(badRange.status).toBe(400);
    });

    it('supports replay (?at=ISO) for state, explain, and alert states including ack/clear', async () => {
      const { app } = await makeApp();
      const sim = createSimulator({ scenario: 'arcing', seed: 11 });
      const { readings } = sim.stepBatch(40);
      await request(app).post('/api/ingest/batch').send({ readings });

      // State replay at tick 10
      const targetTs = readings[10]!.ts;
      const stateAtRes = await request(app).get('/api/assets/TR-01/state').query({ at: targetTs });
      expect(stateAtRes.status).toBe(200);
      const stateAt = StateResponseSchema.parse(stateAtRes.body);
      expect(stateAt.reading.ts).toBe(targetTs);
      expect(stateAt.output.ts).toBe(targetTs);

      // Explain at historical timestamp
      const explainRes = await request(app)
        .get('/api/assets/TR-01/explain/thermal.hotSpotC')
        .query({ at: targetTs });
      expect(explainRes.status).toBe(200);
      const explained = ExplainEntrySchema.parse(explainRes.body);
      expect(explained.value).toBe(stateAt.output.thermal.hotSpotC);

      // Unknown metricId -> 404
      const badExplain = await request(app).get('/api/assets/TR-01/explain/no.such.metric');
      expect(badExplain.status).toBe(404);

      // Alerts raised during arcing
      const alertsRes = await request(app).get('/api/assets/TR-01/alerts');
      expect(alertsRes.status).toBe(200);
      const alerts = AlertsResponseSchema.parse(alertsRes.body).alerts;
      expect(alerts.length).toBeGreaterThan(0);

      const firstAlert = alerts[0]!;
      const ackRes = await request(app).post(`/api/alerts/${firstAlert.id}/ack`);
      expect(ackRes.status).toBe(200);
      const acked = AckResponseSchema.parse(ackRes.body).alert;
      expect(acked.ackedAt).toBe(readings[readings.length - 1]!.ts);

      // Idempotent second ack
      const ackRes2 = await request(app).post(`/api/alerts/${firstAlert.id}/ack`);
      expect(ackRes2.status).toBe(200);
      expect(ackRes2.body.alert.ackedAt).toBe(acked.ackedAt);

      // Replay alerts right when firstAlert was raised -> ackedAt should NOT exist yet as-of raisedAt
      const replayAlertsRes = await request(app)
        .get('/api/assets/TR-01/alerts')
        .query({ at: firstAlert.raisedAt, state: 'raised' });
      expect(replayAlertsRes.status).toBe(200);
      const replayed = AlertsResponseSchema.parse(replayAlertsRes.body).alerts;
      const match = replayed.find((a) => a.id === firstAlert.id);
      expect(match).toBeDefined();
      expect(match?.ackedAt).toBeUndefined();

      // Unknown alert ack -> 404
      const missingAck = await request(app).post('/api/alerts/alr-9999/ack');
      expect(missingAck.status).toBe(404);
    });

    it('returns 409 conflict when acknowledging a cleared alert', async () => {
      const { app } = await makeApp();
      // Heatwave rises >120C then recovers so warning clears
      const sim = createSimulator({ scenario: 'heatwave', seed: 2 });
      const { readings } = sim.stepBatch(144);
      await request(app).post('/api/ingest/batch').send({ readings });

      const clearedRes = await request(app)
        .get('/api/assets/TR-01/alerts')
        .query({ state: 'cleared' });
      expect(clearedRes.status).toBe(200);
      const cleared = AlertsResponseSchema.parse(clearedRes.body).alerts;
      expect(cleared.length).toBeGreaterThan(0);

      const ackCleared = await request(app).post(`/api/alerts/${cleared[0]!.id}/ack`);
      expect(ackCleared.status).toBe(409);
      expect(ApiErrorSchema.parse(ackCleared.body).error.code).toBe('conflict');
    });

    it('computes what-if (AT7: K=1.2, 30 C ambient approaches ~127.5 C)', async () => {
      const { app } = await makeApp();
      const res = await request(app)
        .post('/api/assets/TR-01/whatif')
        .send({ loadK: 1.2, ambientC: 30, durationMin: 240 });
      expect(res.status).toBe(200);
      const result = WhatIfResultSchema.parse(res.body);
      expect(result.steady.hotSpotC).toBeCloseTo(127.49, 1);
      for (let i = 1; i < result.trace.length; i += 1) {
        expect(result.trace[i]!.hotSpotC).toBeGreaterThanOrEqual(result.trace[i - 1]!.hotSpotC);
      }
    });
  },
);

describe.runIf(loopbackAvailable)('Simulator control proxy and reset', () => {
  it('proxies status, scenario, speed, and reset to simulator controller and resets API run state', async () => {
    const simCtrl = createSimulatorController({ logLevel: 'silent', seed: 1 });
    const simProxy = createSimProxy('http://sim.local', async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      let status = 200;
      let body = '';
      const reqHeaders = new Headers(init?.headers);
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      const req = {
        method: init?.method ?? 'GET',
        url: url.pathname + url.search,
        headers: Object.fromEntries(reqHeaders.entries()),
        async *[Symbol.asyncIterator]() {
          if (bodyStr.length > 0) yield Buffer.from(bodyStr);
        },
      };
      const res = {
        writeHead(code: number) {
          status = code;
          return this;
        },
        end(chunk?: string) {
          if (chunk !== undefined) body += String(chunk);
          return this;
        },
      };
      await simCtrl.handler(req as never, res as never);
      return new Response(body, { status, headers: { 'content-type': 'application/json' } });
    });

    const { app } = await makeApp({ simProxy, logger: createLogger('silent') });

    const statusRes = await request(app).get('/api/sim/status');
    expect(statusRes.status).toBe(200);
    expect(SimStatusSchema.parse(statusRes.body).scenario).toBe('normal');

    const scenRes = await request(app)
      .post('/api/sim/scenario')
      .send({ scenario: 'arcing', seed: 5 });
    expect(scenRes.status).toBe(200);
    expect(SimStatusSchema.parse(scenRes.body)).toMatchObject({ scenario: 'arcing', seed: 5 });

    const speedRes = await request(app).post('/api/sim/speed').send({ ticksPerSecond: 10 });
    expect(speedRes.status).toBe(200);
    expect(SimStatusSchema.parse(speedRes.body).ticksPerSecond).toBe(10);

    // Step simulator -> ingest into API
    const { reading } = simCtrl.sim.step();
    await request(app).post('/api/ingest').send(reading);
    expect((await request(app).get('/api/assets/TR-01/state')).status).toBe(200);

    // Reset via API clears API state so re-ingesting tick 0 succeeds cleanly
    const resetRes = await request(app).post('/api/sim/reset').send({ seed: 5 });
    expect(resetRes.status).toBe(200);
    expect((await request(app).get('/api/assets/TR-01/state')).status).toBe(404);

    const tick0AfterReset = simCtrl.sim.step().reading;
    const reingest = await request(app).post('/api/ingest').send(tick0AfterReset);
    expect(reingest.status).toBe(200);
    expect(reingest.body.accepted).toBe(true);

    // CC-004: start, stop, step, fast-forward proxy routes
    const startRes = await request(app).post('/api/sim/start');
    expect(startRes.status).toBe(200);
    expect(SimStatusSchema.parse(startRes.body).running).toBe(true);

    const stopRes = await request(app).post('/api/sim/stop');
    expect(stopRes.status).toBe(200);
    expect(SimStatusSchema.parse(stopRes.body).running).toBe(false);

    const stepRes = await request(app).post('/api/sim/step').send({ count: 2, post: false });
    expect(stepRes.status).toBe(200);
    expect(stepRes.body.readings).toHaveLength(2);
    expect(stepRes.body.posted).toBe(false);
    expect(SimStatusSchema.parse(stepRes.body.status).scenario).toBe('arcing');

    const badStep = await request(app).post('/api/sim/step').send({ count: 0 });
    expect(badStep.status).toBe(400);

    const ffRes = await request(app).post('/api/sim/fast-forward').send({ ticks: 5, post: false });
    expect(ffRes.status).toBe(200);
    expect(ffRes.body.count).toBe(5);
    expect(ffRes.body.accepted).toBe(0);
    expect(SimStatusSchema.parse(ffRes.body.status).scenario).toBe('arcing');

    const badFf = await request(app).post('/api/sim/fast-forward').send({ ticks: -1 });
    expect(badFf.status).toBe(400);

    await simCtrl.close();
  });

  it('returns 502 upstream_unavailable when simulator URL is unconfigured or unreachable', async () => {
    const { app } = await makeApp({ simulatorUrl: null });
    const res = await request(app).get('/api/sim/status');
    expect(res.status).toBe(502);
    expect(ApiErrorSchema.parse(res.body).error.code).toBe('upstream_unavailable');
  });
});

describe.runIf(loopbackAvailable)('Live SSE streaming, latency, and AT6 replay determinism', () => {
  it('streams tick/alert/sim over SSE under 200 ms and replay matches streamed ticks', async () => {
    const simCtrl = createSimulatorController({ logLevel: 'silent', seed: 9 });
    const simProxy = createSimProxy('http://sim.local', async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      let status = 200;
      let body = '';
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      const req = {
        method: init?.method ?? 'GET',
        url: url.pathname + url.search,
        async *[Symbol.asyncIterator]() {
          if (bodyStr.length > 0) yield Buffer.from(bodyStr);
        },
      };
      const res = {
        writeHead(code: number) {
          status = code;
          return this;
        },
        end(chunk?: string) {
          if (chunk !== undefined) body += String(chunk);
          return this;
        },
      };
      await simCtrl.handler(req as never, res as never);
      return new Response(body, { status, headers: { 'content-type': 'application/json' } });
    });

    const handle = await makeApp({ simProxy });
    const server = await new Promise<Server>((resolve) => {
      const srv = handle.app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    serversToClose.push(server);
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Connect SSE stream
    const ac = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/assets/TR-01/stream`, { signal: ac.signal });
    expect(sseRes.status).toBe(200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    const events: ReturnType<typeof parseStreamEvent>[] = [];
    let buffer = '';
    const pumpPromise = (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let sep = buffer.indexOf('\n\n');
          while (sep !== -1) {
            const rawFrame = buffer.slice(0, sep);
            buffer = buffer.slice(sep + 2);
            const lines = rawFrame.split('\n');
            const eventLine = lines.find((l) => l.startsWith('event: '));
            const dataLine = lines.find((l) => l.startsWith('data: '));
            if (eventLine && dataLine) {
              events.push(parseStreamEvent(eventLine.slice(7), dataLine.slice(6)));
            }
            sep = buffer.indexOf('\n\n');
          }
        }
      } catch {
        // Expected on AbortController abort
      }
    })();

    // Wait briefly for subscription to register
    await new Promise((r) => setTimeout(r, 20));

    // Switch to arcing scenario (emits sim event) and post 15 ticks measuring ingest->SSE latency
    await fetch(`${baseUrl}/api/sim/scenario`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: 'arcing', seed: 9 }),
    });

    const latenciesMs: number[] = [];
    for (let i = 0; i < 15; i += 1) {
      const { reading } = simCtrl.sim.step();
      const countBefore = events.filter((e) => e.type === 'tick').length;
      const t0 = performance.now();
      const ingestRes = await fetch(`${baseUrl}/api/ingest`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(reading),
      });
      expect(ingestRes.status).toBe(200);
      while (events.filter((e) => e.type === 'tick').length === countBefore) {
        await new Promise((r) => setTimeout(r, 2));
      }
      latenciesMs.push(performance.now() - t0);
    }

    const maxLatency = Math.max(...latenciesMs);
    expect(maxLatency).toBeLessThan(200);

    const tickEvents = events.filter((e) => e.type === 'tick');
    const simEvents = events.filter((e) => e.type === 'sim');
    const alertEvents = events.filter((e) => e.type === 'alert');
    expect(tickEvents).toHaveLength(15);
    expect(simEvents.length).toBeGreaterThanOrEqual(1);
    expect(alertEvents.length).toBeGreaterThanOrEqual(1);

    // AT6: Replay at every streamed tick's timestamp equals the streamed Tick byte-for-byte
    for (const ev of tickEvents) {
      const stateRes = await fetch(
        `${baseUrl}/api/assets/TR-01/state?at=${encodeURIComponent(ev.data.reading.ts)}`,
      );
      expect(stateRes.status).toBe(200);
      const replayed = StateResponseSchema.parse(await stateRes.json());
      expect(replayed).toEqual(ev.data);
    }

    ac.abort();
    await pumpPromise;
    await simCtrl.close();
  });

  it('ingests live ticks and fast-forward batches directly from SimulatorController over HTTP', async () => {
    const handle = await makeApp();
    const server = await new Promise<Server>((resolve) => {
      const srv = handle.app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    serversToClose.push(server);
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    const simCtrl = createSimulatorController({
      apiUrl: baseUrl,
      scenario: 'normal',
      seed: 12,
      logLevel: 'silent',
    });

    const single = await simCtrl.tickOnce();
    expect(single.posted).toBe(true);

    const ff = await simCtrl.fastForward(12, true);
    expect(ff).toEqual({ count: 12, accepted: 12, duplicates: 0 });

    const stateRes = await fetch(`${baseUrl}/api/assets/TR-01/state`);
    expect(stateRes.status).toBe(200);
    const state = StateResponseSchema.parse(await stateRes.json());
    expect(state.reading.ts).toBe('2026-01-15T01:00:00.000Z');

    await simCtrl.close();
  });
});

describe('API config loader', () => {
  it('loads defaults and parses environment overrides', () => {
    const defaults = loadApiConfig({});
    expect(defaults.port).toBe(4000);
    expect(defaults.mongoDb).toBe('twin');
    expect(defaults.simulatorUrl).toBeNull();
    expect(defaults.maxIngestBatchSize).toBe(1000);

    const custom = loadApiConfig({
      PORT: '4100',
      MONGO_URL: 'mongodb://mongo:27017',
      MONGO_DB: 'custom_twin',
      SIMULATOR_URL: 'http://simulator:4001',
      CORS_ORIGIN: 'http://localhost:5173,http://127.0.0.1:5173',
      LOG_LEVEL: 'debug',
      DEFAULT_TICK_MINUTES: '5',
      MAX_INGEST_BATCH_SIZE: '500',
    });
    expect(custom).toEqual({
      port: 4100,
      mongoUrl: 'mongodb://mongo:27017',
      mongoDb: 'custom_twin',
      simulatorUrl: 'http://simulator:4001',
      corsOrigin: 'http://localhost:5173,http://127.0.0.1:5173',
      logLevel: 'debug',
      defaultTickMinutes: 5,
      maxIngestBatchSize: 500,
    });
  });
});

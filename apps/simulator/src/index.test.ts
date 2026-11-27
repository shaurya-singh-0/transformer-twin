import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type AddressInfo, connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import {
  ApiErrorSchema,
  apiPaths,
  HealthResponseSchema,
  type IngestBatchRequest,
  IngestBatchRequestSchema,
  type Reading,
  ReadingSchema,
  SimStatusSchema,
  UpstreamUnavailableError,
  ValidationError,
} from '@twin/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createIngestClient,
  createLogger,
  createSeededRng,
  createSimulator,
  createSimulatorController,
  SimClock,
  type SimulatorController,
} from './index';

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

async function invokeHandler(
  controller: SimulatorController,
  method: string,
  url: string,
  body?: unknown,
): Promise<{ status: number; body: string }> {
  let status = 200;
  let responseBody = '';
  const payload = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  const req = Readable.from(payload ? [Buffer.from(payload)] : []) as unknown as IncomingMessage;
  req.method = method;
  req.url = url;
  const res = {
    writeHead(code: number) {
      status = code;
      return this;
    },
    end(chunk?: string) {
      if (chunk !== undefined) responseBody += String(chunk);
      return this;
    },
  } as unknown as ServerResponse;

  await controller.handler(req, res);
  return { status, body: responseBody };
}

const loopbackAvailable = await canUseLoopback();
const controllers: SimulatorController[] = [];

function track(c: SimulatorController): SimulatorController {
  controllers.push(c);
  return c;
}

afterEach(async () => {
  await Promise.all(controllers.splice(0).map((c) => c.close()));
});

describe('simulator HTTP control (in-process handler)', () => {
  it('answers /health and /api/sim/status with valid contract schemas', async () => {
    const ctrl = track(createSimulatorController({ seed: 7, logLevel: 'silent' }));

    const healthRes = await invokeHandler(ctrl, 'GET', apiPaths.health);
    expect(healthRes.status).toBe(200);
    const health = HealthResponseSchema.parse(JSON.parse(healthRes.body));
    expect(health.service).toBe('simulator');

    const statusRes = await invokeHandler(ctrl, 'GET', apiPaths.simStatus);
    expect(statusRes.status).toBe(200);
    const status = SimStatusSchema.parse(JSON.parse(statusRes.body));
    expect(status).toEqual({
      scenario: 'normal',
      seed: 7,
      ticksPerSecond: 1,
      tickMinutes: 5,
      simTime: '2026-01-15T00:00:00.000Z',
      running: false,
    });
  });

  it('controls scenario, speed, step, fast-forward, truth, and reset', async () => {
    const postedSingles: Reading[] = [];
    const postedBatches: IngestBatchRequest[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const parsed = JSON.parse(String(init?.body ?? '{}')) as unknown;
      if (url.endsWith(apiPaths.ingest)) {
        const r = ReadingSchema.parse(parsed);
        postedSingles.push(r);
        return new Response(JSON.stringify({ accepted: true, duplicate: false, ts: r.ts }), {
          status: 200,
        });
      }
      if (url.endsWith(apiPaths.ingestBatch)) {
        const b = IngestBatchRequestSchema.parse(parsed);
        postedBatches.push(b);
        return new Response(JSON.stringify({ accepted: b.readings.length, duplicates: 0 }), {
          status: 200,
        });
      }
      return new Response('not found', { status: 404 });
    };

    const ctrl = track(
      createSimulatorController({
        seed: 1,
        ingestClient: createIngestClient('http://api.local:4000', mockFetch),
        logLevel: 'silent',
      }),
    );

    const scRes = await invokeHandler(ctrl, 'POST', apiPaths.simScenario, {
      scenario: 'arcing',
      seed: 11,
    });
    expect(scRes.status).toBe(200);
    expect(SimStatusSchema.parse(JSON.parse(scRes.body)).scenario).toBe('arcing');

    const spRes = await invokeHandler(ctrl, 'POST', apiPaths.simSpeed, { ticksPerSecond: 30 });
    expect(spRes.status).toBe(200);
    expect(SimStatusSchema.parse(JSON.parse(spRes.body)).ticksPerSecond).toBe(30);

    const stepRes = await invokeHandler(ctrl, 'POST', apiPaths.simStep, { count: 1 });
    expect(stepRes.status).toBe(200);
    expect(postedSingles).toHaveLength(1);

    const ffRes = await invokeHandler(ctrl, 'POST', apiPaths.simFastForward, { ticks: 12 });
    expect(ffRes.status).toBe(200);
    const ffBody = JSON.parse(ffRes.body) as {
      count: number;
      accepted: number;
      duplicates: number;
    };
    expect(ffBody.count).toBe(12);
    expect(ffBody.accepted).toBe(12);
    expect(postedBatches[0]?.readings).toHaveLength(12);

    const truthRes = await invokeHandler(ctrl, 'GET', `${apiPaths.simTruth}?limit=5`);
    expect(truthRes.status).toBe(200);
    const truthBody = JSON.parse(truthRes.body) as {
      latest: { trueHotSpotC: number };
      history: Array<{ trueHotSpotC: number }>;
    };
    expect(typeof truthBody.latest.trueHotSpotC).toBe('number');
    expect(truthBody.history).toHaveLength(5);
    // Ensure hotSpotC is absent from Reading payloads
    expect('hotSpotC' in (postedSingles[0] as unknown as Record<string, unknown>)).toBe(false);

    const resetRes = await invokeHandler(ctrl, 'POST', apiPaths.simReset, {});
    expect(resetRes.status).toBe(200);
    const resetStatus = SimStatusSchema.parse(JSON.parse(resetRes.body));
    expect(resetStatus.simTime).toBe('2026-01-15T00:00:00.000Z');
  });

  it('starts/stops the playback loop and returns ApiError for invalid requests', async () => {
    const posted: Reading[] = [];
    const ctrl = track(
      createSimulatorController({
        seed: 3,
        ticksPerSecond: 100,
        ingestClient: {
          async postReading(r) {
            posted.push(r);
            return { accepted: true, duplicate: false, ts: r.ts };
          },
          async postBatch(rs) {
            return { accepted: rs.length, duplicates: 0 };
          },
        },
        logLevel: 'silent',
      }),
    );

    const startRes = await invokeHandler(ctrl, 'POST', apiPaths.simStart);
    expect(startRes.status).toBe(200);
    expect(SimStatusSchema.parse(JSON.parse(startRes.body)).running).toBe(true);

    await new Promise((r) => setTimeout(r, 60));
    const stopRes = await invokeHandler(ctrl, 'POST', apiPaths.simStop);
    expect(stopRes.status).toBe(200);
    expect(SimStatusSchema.parse(JSON.parse(stopRes.body)).running).toBe(false);
    expect(posted.length).toBeGreaterThanOrEqual(1);

    const badJson = await invokeHandler(ctrl, 'POST', apiPaths.simScenario, '{bad');
    expect(badJson.status).toBe(400);
    expect(ApiErrorSchema.safeParse(JSON.parse(badJson.body)).success).toBe(true);

    const badScenario = await invokeHandler(ctrl, 'POST', apiPaths.simScenario, {
      scenario: 'meltdown',
    });
    expect(badScenario.status).toBe(400);
    expect(ApiErrorSchema.safeParse(JSON.parse(badScenario.body)).success).toBe(true);

    const badSpeed = await invokeHandler(ctrl, 'POST', apiPaths.simSpeed, { ticksPerSecond: -5 });
    expect(badSpeed.status).toBe(400);

    const badTruth = await invokeHandler(ctrl, 'GET', `${apiPaths.simTruth}?limit=9999`);
    expect(badTruth.status).toBe(400);

    const notFound = await invokeHandler(ctrl, 'GET', '/scenario');
    expect(notFound.status).toBe(404);
    expect(ApiErrorSchema.safeParse(JSON.parse(notFound.body)).success).toBe(true);
  });

  it('handles ingest client chunking and upstream errors gracefully', async () => {
    const chunkSizes: number[] = [];
    const client = createIngestClient('http://api.local:4000/', async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as IngestBatchRequest;
      chunkSizes.push(payload.readings.length);
      return new Response(JSON.stringify({ accepted: payload.readings.length, duplicates: 0 }), {
        status: 200,
      });
    });

    const sim = track(createSimulatorController({ seed: 1, logLevel: 'silent' })).sim;
    const { readings } = sim.stepBatch(5);
    const emptyRes = await client.postBatch([]);
    expect(emptyRes).toEqual({ accepted: 0, duplicates: 0 });

    const chunkedRes = await client.postBatch(readings, 2);
    expect(chunkedRes).toEqual({ accepted: 5, duplicates: 0 });
    expect(chunkSizes).toEqual([2, 2, 1]);

    const failingClient = createIngestClient('http://api.local:4000', async () => {
      throw new Error('ECONNREFUSED');
    });
    await expect(failingClient.postReading(readings[0]!)).rejects.toThrow(UpstreamUnavailableError);

    const httpErrClient = createIngestClient('http://api.local:4000', async () => {
      return new Response('internal error', { status: 500 });
    });
    await expect(httpErrClient.postReading(readings[0]!)).rejects.toThrow(UpstreamUnavailableError);
  });

  it('writes dev-only PlantTruth NDJSON log when truthLogPath is configured and validates edge inputs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sim-truth-'));
    const truthLogPath = join(dir, 'truth.ndjson');
    try {
      const ctrl = track(
        createSimulatorController({
          seed: 9,
          truthLogPath,
          logLevel: 'silent',
        }),
      );
      await ctrl.fastForward(3, false);
      const lines = readFileSync(truthLogPath, 'utf8').trim().split('\n');
      expect(lines).toHaveLength(3);
      const parsed = JSON.parse(lines[0]!) as { trueHotSpotC: number };
      expect(typeof parsed.trueHotSpotC).toBe('number');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    expect(() => new SimClock({ tickMinutes: 0 })).toThrow(RangeError);
    expect(() => new SimClock({ ticksPerSecond: -1 })).toThrow(RangeError);
    const clock = new SimClock();
    expect(() => clock.setSpeed(0)).toThrow(RangeError);
    expect(clock.snapshot().tickIndex).toBe(0);

    expect(() => createSeededRng(1.5)).toThrow(RangeError);
    const rng = createSeededRng(4);
    expect(rng.chance(0)).toBe(false);
    expect(rng.chance(1)).toBe(true);
    const r = rng.range(10, 20);
    expect(r).toBeGreaterThanOrEqual(10);
    expect(r).toBeLessThan(20);
    expect(typeof rng.snapshot().state).toBe('number');

    const sim = createSimulator({ seed: 2 });
    expect(() => sim.stepBatch(0)).toThrow(ValidationError);
    expect(sim.truthHistory(0)).toEqual([]);
    const log = createLogger('silent');
    log.debug('ignored');
    log.info('ignored');
    log.warn('ignored');
    log.error('ignored');
  });
});

describe.runIf(loopbackAvailable)('simulator HTTP control (loopback HTTP)', () => {
  it('serves /health, /api/sim/status, and /api/sim/scenario over HTTP', async () => {
    const ctrl = track(createSimulatorController({ seed: 5, logLevel: 'silent' }));
    const srv = ctrl.createHttpServer();
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const { port } = srv.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    const health = await fetch(`${base}${apiPaths.health}`);
    expect(health.status).toBe(200);
    expect(HealthResponseSchema.safeParse(await health.json()).success).toBe(true);

    const scenario = await fetch(`${base}${apiPaths.simScenario}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: 'heatwave' }),
    });
    expect(scenario.status).toBe(200);
    expect(SimStatusSchema.parse(await scenario.json()).scenario).toBe('heatwave');
  });
});

/**
 * Simulator HTTP control server, background playback loop, batch fast-forward,
 * and dev-only ground-truth channel.
 */
import { appendFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  apiPaths,
  fromZodError,
  HealthResponseSchema,
  type Reading,
  SimResetRequestSchema,
  SimScenarioRequestSchema,
  SimSpeedRequestSchema,
  SimStatusSchema,
  toApiError,
  ValidationError,
} from '@twin/shared';
import { createSimulator, type Simulator, type SimulatorOptions } from './engine';
import { createIngestClient, type IngestClient } from './ingest';
import type { PlantTruth } from './plant';

const SERVICE = 'simulator';
const MAX_BATCH_TICKS = 10_000;

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

export interface SimLogger {
  debug(msg: string, meta?: Record<string, unknown>): void;
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

const LOG_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

export function createLogger(level: LogLevel = 'info'): SimLogger {
  const min = LOG_PRIORITY[level];
  const emit = (lvl: Exclude<LogLevel, 'silent'>, msg: string, meta?: Record<string, unknown>) => {
    if (LOG_PRIORITY[lvl] < min) return;
    const entry = JSON.stringify({
      ts: new Date().toISOString(),
      service: SERVICE,
      level: lvl,
      msg,
      ...(meta ?? {}),
    });
    if (lvl === 'error' || lvl === 'warn') {
      console.error(entry);
    } else {
      console.log(entry);
    }
  };
  return {
    debug: (m, meta) => emit('debug', m, meta),
    info: (m, meta) => emit('info', m, meta),
    warn: (m, meta) => emit('warn', m, meta),
    error: (m, meta) => emit('error', m, meta),
  };
}

function parseStepRequest(raw: unknown): { count: number; post: boolean } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ValidationError('Invalid step request');
  }
  const rec = raw as Record<string, unknown>;
  const count = rec['count'] === undefined ? 1 : rec['count'];
  const post = rec['post'] === undefined ? true : rec['post'];
  if (
    typeof count !== 'number' ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > MAX_BATCH_TICKS
  ) {
    throw new ValidationError(`count must be an integer between 1 and ${MAX_BATCH_TICKS}`);
  }
  if (typeof post !== 'boolean') {
    throw new ValidationError('post must be a boolean');
  }
  return { count, post };
}

function parseFastForwardRequest(raw: unknown): { ticks: number; post: boolean } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ValidationError('Invalid fast-forward request');
  }
  const rec = raw as Record<string, unknown>;
  const ticks = rec['ticks'];
  const post = rec['post'] === undefined ? true : rec['post'];
  if (
    typeof ticks !== 'number' ||
    !Number.isInteger(ticks) ||
    ticks < 1 ||
    ticks > MAX_BATCH_TICKS
  ) {
    throw new ValidationError(`ticks must be an integer between 1 and ${MAX_BATCH_TICKS}`);
  }
  if (typeof post !== 'boolean') {
    throw new ValidationError('post must be a boolean');
  }
  return { ticks, post };
}

export interface SimulatorServiceOptions extends SimulatorOptions {
  /** Base URL of the twin API (e.g. `http://api:4000`). Omit to disable posting. */
  apiUrl?: string;
  /** Custom ingest client (useful in tests). */
  ingestClient?: IngestClient;
  /** Start background tick loop immediately when `startLoop()` is called (default: false). */
  autoStart?: boolean;
  /** Optional path to append dev-only `PlantTruth` NDJSON lines. */
  truthLogPath?: string;
  logLevel?: LogLevel;
}

export interface SimulatorController {
  readonly sim: Simulator;
  readonly ingestClient: IngestClient | null;
  handler(req: IncomingMessage, res: ServerResponse): Promise<void>;
  createHttpServer(): Server;
  startLoop(): void;
  stopLoop(): void;
  tickOnce(): Promise<{ reading: Reading; truth: PlantTruth; posted: boolean }>;
  fastForward(
    ticks: number,
    post?: boolean,
  ): Promise<{ count: number; accepted: number; duplicates: number }>;
  close(): Promise<void>;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (raw.length === 0) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new ValidationError('Invalid JSON request body');
  }
}

export function createSimulatorController(
  options: SimulatorServiceOptions = {},
): SimulatorController {
  const logger = createLogger(options.logLevel ?? 'info');
  const truthLogPath = options.truthLogPath;
  const userOnTruth = options.onTruth;

  const sim = createSimulator({
    ...options,
    onTruth(truth) {
      if (truthLogPath) {
        try {
          appendFileSync(truthLogPath, `${JSON.stringify(truth)}\n`, 'utf8');
        } catch (err) {
          logger.warn('Failed to write dev truth log', {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      userOnTruth?.(truth);
    },
  });

  const ingestClient =
    options.ingestClient ?? (options.apiUrl ? createIngestClient(options.apiUrl) : null);

  let timer: ReturnType<typeof setTimeout> | null = null;
  let loopRunning = false;
  let tickInFlight = false;

  const scheduleNext = (): void => {
    if (!loopRunning) return;
    const delayMs = Math.max(5, Math.round(1000 / sim.status().ticksPerSecond));
    timer = setTimeout(() => {
      void runScheduledTick();
    }, delayMs);
    // Do not prevent clean Node exit if tests forget to stop, though close() clears it too.
    timer.unref?.();
  };

  const tickOnce = async (): Promise<{
    reading: Reading;
    truth: PlantTruth;
    posted: boolean;
  }> => {
    const { reading, truth } = sim.step();
    let posted = false;
    if (ingestClient !== null) {
      try {
        await ingestClient.postReading(reading);
        posted = true;
      } catch (err) {
        logger.warn('Failed to post reading to API', {
          ts: reading.ts,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return { reading, truth, posted };
  };

  const runScheduledTick = async (): Promise<void> => {
    if (!loopRunning) return;
    if (tickInFlight) {
      scheduleNext();
      return;
    }
    tickInFlight = true;
    try {
      await tickOnce();
    } finally {
      tickInFlight = false;
      scheduleNext();
    }
  };

  const startLoop = (): void => {
    if (loopRunning) return;
    loopRunning = true;
    sim.setRunning(true);
    scheduleNext();
  };

  const stopLoop = (): void => {
    loopRunning = false;
    sim.setRunning(false);
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const fastForward = async (
    ticks: number,
    post: boolean = true,
  ): Promise<{ count: number; accepted: number; duplicates: number }> => {
    const { readings } = sim.stepBatch(ticks);
    if (!post || ingestClient === null) {
      return { count: readings.length, accepted: 0, duplicates: 0 };
    }
    const res = await ingestClient.postBatch(readings);
    return { count: readings.length, accepted: res.accepted, duplicates: res.duplicates };
  };

  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = req.method ?? 'GET';
    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = parsedUrl.pathname;

    try {
      if (method === 'GET' && path === apiPaths.health) {
        const body = HealthResponseSchema.parse({
          status: 'ok',
          service: SERVICE,
          time: new Date().toISOString(),
        });
        sendJson(res, 200, body);
        return;
      }

      if (method === 'GET' && path === apiPaths.simStatus) {
        sendJson(res, 200, SimStatusSchema.parse(sim.status()));
        return;
      }

      if (method === 'POST' && path === apiPaths.simScenario) {
        const raw = await readJsonBody(req);
        const parsed = SimScenarioRequestSchema.safeParse(raw);
        if (!parsed.success) throw fromZodError(parsed.error, 'Invalid scenario request');
        const nextStatus = sim.setScenario(parsed.data.scenario, parsed.data.seed);
        logger.info('Scenario changed', { scenario: nextStatus.scenario, seed: nextStatus.seed });
        sendJson(res, 200, nextStatus);
        return;
      }

      if (method === 'POST' && path === apiPaths.simReset) {
        const raw = await readJsonBody(req);
        const parsed = SimResetRequestSchema.safeParse(raw);
        if (!parsed.success) throw fromZodError(parsed.error, 'Invalid reset request');
        const nextStatus = sim.reset(parsed.data.seed);
        logger.info('Simulator reset', { scenario: nextStatus.scenario, seed: nextStatus.seed });
        sendJson(res, 200, nextStatus);
        return;
      }

      if (method === 'POST' && path === apiPaths.simSpeed) {
        const raw = await readJsonBody(req);
        const parsed = SimSpeedRequestSchema.safeParse(raw);
        if (!parsed.success) throw fromZodError(parsed.error, 'Invalid speed request');
        const nextStatus = sim.setSpeed(parsed.data.ticksPerSecond);
        if (loopRunning) {
          if (timer !== null) clearTimeout(timer);
          scheduleNext();
        }
        logger.info('Simulator speed updated', { ticksPerSecond: nextStatus.ticksPerSecond });
        sendJson(res, 200, nextStatus);
        return;
      }

      if (method === 'POST' && path === apiPaths.simStart) {
        startLoop();
        sendJson(res, 200, sim.status());
        return;
      }

      if (method === 'POST' && path === apiPaths.simStop) {
        stopLoop();
        sendJson(res, 200, sim.status());
        return;
      }

      if (method === 'POST' && path === apiPaths.simStep) {
        const raw = await readJsonBody(req);
        const { count, post } = parseStepRequest(raw);
        const { readings } = sim.stepBatch(count);
        let posted = false;
        if (post && ingestClient !== null) {
          if (readings.length === 1) {
            await ingestClient.postReading(readings[0]!);
          } else {
            await ingestClient.postBatch(readings);
          }
          posted = true;
        }
        sendJson(res, 200, { readings, posted, status: sim.status() });
        return;
      }

      if (method === 'POST' && path === apiPaths.simFastForward) {
        const raw = await readJsonBody(req);
        const { ticks, post } = parseFastForwardRequest(raw);
        const result = await fastForward(ticks, post);
        sendJson(res, 200, { ...result, status: sim.status() });
        return;
      }

      if (method === 'GET' && path === apiPaths.simTruth) {
        const rawLimit = parsedUrl.searchParams.get('limit');
        const limit = rawLimit === null ? 50 : Number(rawLimit);
        if (!Number.isInteger(limit) || limit < 0 || limit > 1000) {
          throw new ValidationError('Query param limit must be an integer between 0 and 1000');
        }
        sendJson(res, 200, {
          latest: sim.latestTruth(),
          history: sim.truthHistory(limit),
        });
        return;
      }

      sendJson(res, 404, {
        error: { code: 'not_found', message: `Unknown route: ${method} ${path}` },
      });
    } catch (err) {
      const mapped = toApiError(err);
      sendJson(res, mapped.status, mapped.body);
    }
  };

  let activeServer: Server | null = null;

  const createHttpServer = (): Server => {
    const srv = createServer((req, res) => {
      void handler(req, res);
    });
    activeServer = srv;
    return srv;
  };

  const close = async (): Promise<void> => {
    stopLoop();
    if (activeServer !== null) {
      const srv = activeServer;
      activeServer = null;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  };

  if (options.autoStart) {
    startLoop();
  }

  return {
    sim,
    ingestClient,
    handler,
    createHttpServer,
    startLoop,
    stopLoop,
    tickOnce,
    fastForward,
    close,
  };
}

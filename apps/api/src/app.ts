import {
  type AckResponse,
  AlertsQuerySchema,
  type AlertsResponse,
  apiRoutePatterns,
  type AssetListResponse,
  type AssetResponse,
  fromZodError,
  HealthResponseSchema,
  HistoryQuerySchema,
  type IngestBatchResponse,
  IngestBatchRequestSchema,
  type IngestResponse,
  IngestRequestSchema,
  NotFoundError,
  SimResetRequestSchema,
  SimScenarioRequestSchema,
  SimSpeedRequestSchema,
  StateQuerySchema,
  toApiError,
  ValidationError,
  WhatIfScenarioSchema,
} from '@twin/shared';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { Logger } from 'pino';
import { DEFAULT_CORS_ORIGIN } from './config';
import { createLogger } from './logger';
import {
  createSimProxy,
  SimFastForwardBodySchema,
  type SimProxy,
  SimStepBodySchema,
} from './sim-proxy';
import { SseHub } from './sse';
import { InMemoryStore } from './store/memory';
import type { TwinStore } from './store/types';
import { TwinService } from './twin-service';

export interface CreateApiAppOptions {
  store?: TwinStore;
  simProxy?: SimProxy;
  simulatorUrl?: string | null;
  corsOrigin?: string;
  logger?: Logger;
  sseHub?: SseHub;
  defaultTickMinutes?: number;
  maxBatchSize?: number;
  heartbeatMs?: number;
}

export interface ApiAppHandle {
  app: Express;
  store: TwinStore;
  service: TwinService;
  sseHub: SseHub;
  simProxy: SimProxy;
  logger: Logger;
  init(): Promise<void>;
  close(): Promise<void>;
}

function paramStr(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

function parseCorsOrigins(raw: string): string[] {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return parts.length > 0 ? parts : [DEFAULT_CORS_ORIGIN];
}

export function createApiApp(options: CreateApiAppOptions = {}): ApiAppHandle {
  const logger = options.logger ?? createLogger('silent');
  const store = options.store ?? new InMemoryStore();
  const sseHub = options.sseHub ?? new SseHub(options.heartbeatMs);
  const simProxy = options.simProxy ?? createSimProxy(options.simulatorUrl ?? null);
  const service = new TwinService({
    store,
    sseHub,
    logger,
    ...(options.defaultTickMinutes !== undefined
      ? { defaultTickMinutes: options.defaultTickMinutes }
      : {}),
    ...(options.maxBatchSize !== undefined ? { maxBatchSize: options.maxBatchSize } : {}),
  });

  const app = express();
  app.disable('x-powered-by');

  const corsOrigin = parseCorsOrigins(options.corsOrigin ?? DEFAULT_CORS_ORIGIN);
  app.use(cors({ origin: corsOrigin }));
  app.use(express.json({ limit: '5mb' }));

  app.get(apiRoutePatterns.health, async (_req: Request, res: Response) => {
    const dbOk = await store.ping();
    const body = HealthResponseSchema.parse({
      status: dbOk ? 'ok' : 'degraded',
      service: 'api',
      time: new Date().toISOString(),
    });
    res.status(dbOk ? 200 : 503).json(body);
  });

  app.post(apiRoutePatterns.ingest, async (req: Request, res: Response) => {
    const parsed = IngestRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid reading payload');
    }
    const result: IngestResponse = await service.ingestReading(parsed.data);
    res.status(200).json(result);
  });

  app.post(apiRoutePatterns.ingestBatch, async (req: Request, res: Response) => {
    const parsed = IngestBatchRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid batch ingest payload');
    }
    const result: IngestBatchResponse = await service.ingestBatch(parsed.data.readings);
    res.status(200).json(result);
  });

  app.get(apiRoutePatterns.assets, async (_req: Request, res: Response) => {
    const assets = await service.listAssets();
    const body: AssetListResponse = { assets };
    res.status(200).json(body);
  });

  app.get(apiRoutePatterns.asset, async (req: Request, res: Response) => {
    const config = await service.getAsset(paramStr(req.params['id']));
    const body: AssetResponse = { config };
    res.status(200).json(body);
  });

  app.get(apiRoutePatterns.state, async (req: Request, res: Response) => {
    const parsed = StateQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid state query');
    }
    const tick = await service.getState(paramStr(req.params['id']), parsed.data.at);
    res.status(200).json(tick);
  });

  app.get(apiRoutePatterns.history, async (req: Request, res: Response) => {
    const parsed = HistoryQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid history query');
    }
    const history = await service.getHistory(paramStr(req.params['id']), parsed.data);
    res.status(200).json(history);
  });

  app.get(apiRoutePatterns.stream, async (req: Request, res: Response) => {
    const assetId = paramStr(req.params['id']);
    await service.getAsset(assetId);

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    sseHub.subscribe(assetId, res);
  });

  app.get(apiRoutePatterns.alerts, async (req: Request, res: Response) => {
    const parsed = AlertsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid alerts query');
    }
    const alerts = await service.getAlerts(paramStr(req.params['id']), parsed.data);
    const body: AlertsResponse = { alerts };
    res.status(200).json(body);
  });

  app.post(apiRoutePatterns.ackAlert, async (req: Request, res: Response) => {
    const alert = await service.ackAlert(paramStr(req.params['id']));
    const body: AckResponse = { alert };
    res.status(200).json(body);
  });

  app.post(apiRoutePatterns.whatIf, async (req: Request, res: Response) => {
    const parsed = WhatIfScenarioSchema.safeParse(req.body);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid what-if scenario');
    }
    const result = await service.runWhatIf(paramStr(req.params['id']), parsed.data);
    res.status(200).json(result);
  });

  app.get(apiRoutePatterns.explain, async (req: Request, res: Response) => {
    const parsed = StateQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid explain query');
    }
    const entry = await service.explainMetric(
      paramStr(req.params['id']),
      paramStr(req.params['metricId']),
      parsed.data.at,
    );
    res.status(200).json(entry);
  });

  app.get(apiRoutePatterns.simStatus, async (_req: Request, res: Response) => {
    const status = await simProxy.getStatus();
    res.status(200).json(status);
  });

  app.post(apiRoutePatterns.simScenario, async (req: Request, res: Response) => {
    const parsed = SimScenarioRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid scenario request');
    }
    const status = await simProxy.setScenario(parsed.data);
    sseHub.broadcastSim(status);
    res.status(200).json(status);
  });

  app.post(apiRoutePatterns.simReset, async (req: Request, res: Response) => {
    const bodyObj = req.body === undefined ? {} : req.body;
    const parsed = SimResetRequestSchema.safeParse(bodyObj);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid reset request');
    }
    const status = await simProxy.reset(parsed.data);
    await service.resetRunState();
    sseHub.broadcastSim(status);
    res.status(200).json(status);
  });

  app.post(apiRoutePatterns.simSpeed, async (req: Request, res: Response) => {
    const parsed = SimSpeedRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid speed request');
    }
    const status = await simProxy.setSpeed(parsed.data);
    sseHub.broadcastSim(status);
    res.status(200).json(status);
  });

  app.post(apiRoutePatterns.simStart, async (_req: Request, res: Response) => {
    const status = await simProxy.start();
    sseHub.broadcastSim(status);
    res.status(200).json(status);
  });

  app.post(apiRoutePatterns.simStop, async (_req: Request, res: Response) => {
    const status = await simProxy.stop();
    sseHub.broadcastSim(status);
    res.status(200).json(status);
  });

  app.post(apiRoutePatterns.simStep, async (req: Request, res: Response) => {
    const bodyObj = req.body === undefined ? {} : req.body;
    const parsed = SimStepBodySchema.safeParse(bodyObj);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid step request');
    }
    const result = await simProxy.step(parsed.data);
    sseHub.broadcastSim(result.status);
    res.status(200).json(result);
  });

  app.post(apiRoutePatterns.simFastForward, async (req: Request, res: Response) => {
    const parsed = SimFastForwardBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Invalid fast-forward request');
    }
    const result = await simProxy.fastForward(parsed.data);
    sseHub.broadcastSim(result.status);
    res.status(200).json(result);
  });

  app.use((req: Request, _res: Response, next: NextFunction) => {
    next(new NotFoundError(`Unknown route: ${req.method} ${req.path}`));
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    let mappedInput = err;
    if (err instanceof SyntaxError && 'body' in err) {
      mappedInput = new ValidationError('Invalid JSON request body');
    }
    const { status, body } = toApiError(mappedInput);
    if (status >= 500) {
      logger.error(
        {
          method: req.method,
          path: req.path,
          status,
          err: err instanceof Error ? err.message : String(err),
        },
        'Request failed',
      );
    }
    res.status(status).json(body);
  });

  return {
    app,
    store,
    service,
    sseHub,
    simProxy,
    logger,
    init: () => service.init(),
    close: async () => {
      sseHub.closeAll();
      await store.close();
    },
  };
}

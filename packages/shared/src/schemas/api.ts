import { z } from 'zod';
import { AlertEventSchema, AlertStateSchema } from './alert';
import {
  AssetIdSchema,
  DgaStatusSchema,
  GasKeySchema,
  IsoTimestampSchema,
  LevelSchema,
  ScenarioIdSchema,
} from './common';
import { AssetConfigSchema } from './config';
import { ReadingSchema } from './reading';
import { TwinOutputSchema } from './twin-output';

/**
 * Request and response bodies for the REST API (build plan section 3). Paths are
 * in `paths.ts`; the live feed is in `sse.ts`.
 */

// --- Health -----------------------------------------------------------------

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string().min(1),
  version: z.string().optional(),
  time: IsoTimestampSchema,
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

// --- Ingest -----------------------------------------------------------------

/** POST /api/ingest */
export const IngestRequestSchema = ReadingSchema;
export type IngestRequest = z.infer<typeof IngestRequestSchema>;

export const IngestResponseSchema = z.object({
  accepted: z.boolean(),
  /** True when a reading with the same `ts` already exists (ingestion is idempotent). */
  duplicate: z.boolean(),
  ts: IsoTimestampSchema,
});
export type IngestResponse = z.infer<typeof IngestResponseSchema>;

/** POST /api/ingest/batch (fast-forward) */
export const IngestBatchRequestSchema = z.object({
  readings: z.array(ReadingSchema).min(1),
});
export type IngestBatchRequest = z.infer<typeof IngestBatchRequestSchema>;

export const IngestBatchResponseSchema = z.object({
  accepted: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
});
export type IngestBatchResponse = z.infer<typeof IngestBatchResponseSchema>;

// --- Assets -----------------------------------------------------------------

/** GET /api/assets */
export const AssetListResponseSchema = z.object({
  assets: z.array(z.object({ assetId: AssetIdSchema, name: z.string().min(1) })),
});
export type AssetListResponse = z.infer<typeof AssetListResponseSchema>;

/** GET /api/assets/:id (config includes parameter provenance) */
export const AssetResponseSchema = z.object({ config: AssetConfigSchema });
export type AssetResponse = z.infer<typeof AssetResponseSchema>;

// --- State (live and replay) ---------------------------------------------------

/** One tick: the sensor reading and what the twin computed from it. */
export const TickSchema = z.object({
  reading: ReadingSchema,
  output: TwinOutputSchema,
});
export type Tick = z.infer<typeof TickSchema>;

/** GET /api/assets/:id/state?at=ISO. Without `at`, the latest tick. */
export const StateQuerySchema = z.object({ at: IsoTimestampSchema.optional() });
export type StateQuery = z.infer<typeof StateQuerySchema>;
export const StateResponseSchema = TickSchema;
export type StateResponse = z.infer<typeof StateResponseSchema>;

// --- History ------------------------------------------------------------------

/** Upper bound on points per history response (build plan section 9 target). */
export const MAX_HISTORY_POINTS = 1000;

/** GET /api/assets/:id/history?from&to&points */
export const HistoryQuerySchema = z
  .object({
    from: IsoTimestampSchema,
    to: IsoTimestampSchema,
    points: z.coerce.number().int().positive().max(MAX_HISTORY_POINTS).optional(),
  })
  .refine((q) => Date.parse(q.from) <= Date.parse(q.to), {
    message: 'from must not be after to',
    path: ['from'],
  });
export type HistoryQuery = z.infer<typeof HistoryQuerySchema>;

/** One downsampled bucket. The server decides the aggregation per field. */
export const HistoryPointSchema = z.object({
  ts: IsoTimestampSchema,
  loadK: z.number(),
  ambientC: z.number(),
  topOilC: z.number().nullable(),
  topOilModelC: z.number(),
  hotSpotC: z.number(),
  faa: z.number(),
  lolPct: z.number(),
  healthScore: z.number(),
  dgaStatus: DgaStatusSchema.nullable(),
  gas: z.partialRecord(GasKeySchema, z.number().nullable()),
  pdQPc: z.number().nullable(),
});
export type HistoryPoint = z.infer<typeof HistoryPointSchema>;

export const HistoryResponseSchema = z.object({
  assetId: AssetIdSchema,
  from: IsoTimestampSchema,
  to: IsoTimestampSchema,
  points: z.array(HistoryPointSchema),
  /** Alerts raised inside the range, for chart markers. */
  alerts: z.array(AlertEventSchema),
});
export type HistoryResponse = z.infer<typeof HistoryResponseSchema>;

// --- Alerts -------------------------------------------------------------------

/** `open` = raised or acknowledged (not yet cleared). */
export const ALERT_FILTERS = ['open', ...AlertStateSchema.options] as const;
export const AlertFilterSchema = z.enum(ALERT_FILTERS);
export type AlertFilter = z.infer<typeof AlertFilterSchema>;

/** GET /api/assets/:id/alerts. With `at`, alert states are evaluated as of that moment (replay). */
export const AlertsQuerySchema = z.object({
  state: AlertFilterSchema.optional(),
  level: LevelSchema.optional(),
  at: IsoTimestampSchema.optional(),
});
export type AlertsQuery = z.infer<typeof AlertsQuerySchema>;

export const AlertsResponseSchema = z.object({ alerts: z.array(AlertEventSchema) });
export type AlertsResponse = z.infer<typeof AlertsResponseSchema>;

/** POST /api/alerts/:id/ack (no body) */
export const AckResponseSchema = z.object({ alert: AlertEventSchema });
export type AckResponse = z.infer<typeof AckResponseSchema>;

// --- Simulator control (proxied by the API) ---------------------------------------

/** POST /api/sim/scenario */
export const SimScenarioRequestSchema = z.object({
  scenario: ScenarioIdSchema,
  seed: z.number().int().optional(),
});
export type SimScenarioRequest = z.infer<typeof SimScenarioRequestSchema>;

/** POST /api/sim/reset */
export const SimResetRequestSchema = z.object({ seed: z.number().int().optional() });
export type SimResetRequest = z.infer<typeof SimResetRequestSchema>;

/** POST /api/sim/speed. One tick is `tickMinutes` simulated minutes. */
export const SimSpeedRequestSchema = z.object({ ticksPerSecond: z.number().positive() });
export type SimSpeedRequest = z.infer<typeof SimSpeedRequestSchema>;

/** GET /api/sim/status, and the `sim` event on the live feed. */
export const SimStatusSchema = z.object({
  scenario: ScenarioIdSchema,
  seed: z.number().int(),
  ticksPerSecond: z.number().positive(),
  tickMinutes: z.number().positive(),
  simTime: IsoTimestampSchema,
  running: z.boolean(),
});
export type SimStatus = z.infer<typeof SimStatusSchema>;

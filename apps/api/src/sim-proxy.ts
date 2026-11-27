import {
  apiPaths,
  type Reading,
  ReadingSchema,
  type SimResetRequest,
  type SimScenarioRequest,
  type SimSpeedRequest,
  type SimStatus,
  SimStatusSchema,
  UpstreamUnavailableError,
} from '@twin/shared';
import { z } from 'zod';

export type FetchLike = typeof fetch;

const MAX_SIM_BATCH_TICKS = 10_000;

export const SimStepBodySchema = z.object({
  count: z.number().int().min(1).max(MAX_SIM_BATCH_TICKS).default(1),
  post: z.boolean().default(true),
});
export type SimStepBody = z.infer<typeof SimStepBodySchema>;

export const SimStepResponseSchema = z.object({
  readings: z.array(ReadingSchema),
  posted: z.boolean(),
  status: SimStatusSchema,
});
export type SimStepResponse = z.infer<typeof SimStepResponseSchema>;

export const SimFastForwardBodySchema = z.object({
  ticks: z.number().int().min(1).max(MAX_SIM_BATCH_TICKS),
  post: z.boolean().default(true),
});
export type SimFastForwardBody = z.infer<typeof SimFastForwardBodySchema>;

export const SimFastForwardResponseSchema = z.object({
  count: z.number().int().nonnegative(),
  accepted: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  status: SimStatusSchema,
});
export type SimFastForwardResponse = z.infer<typeof SimFastForwardResponseSchema>;

export interface SimProxy {
  getStatus(): Promise<SimStatus>;
  setScenario(body: SimScenarioRequest): Promise<SimStatus>;
  reset(body: SimResetRequest): Promise<SimStatus>;
  setSpeed(body: SimSpeedRequest): Promise<SimStatus>;
  start(): Promise<SimStatus>;
  stop(): Promise<SimStatus>;
  step(body: { count?: number; post?: boolean }): Promise<SimStepResponse>;
  fastForward(body: { ticks: number; post?: boolean }): Promise<SimFastForwardResponse>;
}

/**
 * HTTP proxy client for forwarding simulator control commands (`status`,
 * `scenario`, `reset`, `speed`, `start`, `stop`, `step`, `fast-forward`) to `SIMULATOR_URL`.
 */
export function createSimProxy(simulatorUrl: string | null, fetchFn: FetchLike = fetch): SimProxy {
  const baseUrl = simulatorUrl ? simulatorUrl.replace(/\/+$/, '') : null;

  async function request<T>(
    method: 'GET' | 'POST',
    path: string,
    schema: z.ZodType<T>,
    body?: unknown,
  ): Promise<T> {
    if (baseUrl === null) {
      throw new UpstreamUnavailableError('Simulator URL is not configured');
    }
    const url = `${baseUrl}${path}`;
    let res: Response;
    try {
      res = await fetchFn(url, {
        method,
        ...(body !== undefined
          ? {
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body),
            }
          : {}),
      });
    } catch (err) {
      throw new UpstreamUnavailableError(`Failed to reach simulator at ${url}`, {
        cause: err instanceof Error ? err.message : String(err),
      });
    }

    const text = await res.text();
    let parsedJson: unknown = null;
    if (text.length > 0) {
      try {
        parsedJson = JSON.parse(text);
      } catch {
        parsedJson = text;
      }
    }

    if (!res.ok) {
      throw new UpstreamUnavailableError(`Simulator returned ${res.status} for ${path}`, {
        status: res.status,
        body: parsedJson,
      });
    }

    const validated = schema.safeParse(parsedJson);
    if (!validated.success) {
      throw new UpstreamUnavailableError(`Simulator returned invalid payload for ${path}`, {
        issues: validated.error.issues,
      });
    }
    return validated.data;
  }

  return {
    getStatus: () => request('GET', apiPaths.simStatus, SimStatusSchema),
    setScenario: (body) => request('POST', apiPaths.simScenario, SimStatusSchema, body),
    reset: (body) => request('POST', apiPaths.simReset, SimStatusSchema, body),
    setSpeed: (body) => request('POST', apiPaths.simSpeed, SimStatusSchema, body),
    start: () => request('POST', apiPaths.simStart, SimStatusSchema),
    stop: () => request('POST', apiPaths.simStop, SimStatusSchema),
    step: (body) => request('POST', apiPaths.simStep, SimStepResponseSchema, body),
    fastForward: (body) =>
      request('POST', apiPaths.simFastForward, SimFastForwardResponseSchema, body),
  };
}

export type { Reading };

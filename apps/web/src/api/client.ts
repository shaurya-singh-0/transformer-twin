import {
  AckResponseSchema,
  type AlertsQuery,
  AlertsResponseSchema,
  ApiErrorSchema,
  apiPaths,
  AssetListResponseSchema,
  AssetResponseSchema,
  type ErrorCode,
  ExplainEntrySchema,
  HealthResponseSchema,
  type HistoryQuery,
  HistoryResponseSchema,
  type MetricId,
  parseStreamEvent,
  type SimResetRequest,
  type SimScenarioRequest,
  type SimSpeedRequest,
  SimStatusSchema,
  StateResponseSchema,
  WhatIfResultSchema,
  type WhatIfScenario,
} from '@twin/shared';
import type {
  SimFastForwardRequest,
  SimFastForwardResponse,
  SimStepRequest,
  SimStepResponse,
  StreamCallbacks,
  TwinApiClient,
} from './types';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ErrorCode | 'network_error';
  readonly details: unknown;

  constructor(
    message: string,
    status: number,
    code: ErrorCode | 'network_error',
    details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function withQuery(path: string, params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) qs.set(k, String(v));
  }
  const encoded = qs.toString();
  return encoded.length > 0 ? `${path}?${encoded}` : path;
}

export function createApiClient(
  baseUrl: string,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): TwinApiClient {
  const root = baseUrl.replace(/\/+$/, '');

  async function request<T>(
    method: 'GET' | 'POST',
    path: string,
    parse: (data: unknown) => T,
    body?: unknown,
  ): Promise<T> {
    const url = `${root}${path}`;
    let res: Response;
    try {
      res = await fetchFn(url, {
        method,
        ...(body !== undefined
          ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            }
          : {}),
      });
    } catch (err) {
      throw new ApiClientError(
        err instanceof Error ? err.message : 'Network error reaching Twin API',
        0,
        'network_error',
      );
    }

    const text = await res.text();
    let json: unknown = null;
    if (text.length > 0) {
      try {
        json = JSON.parse(text) as unknown;
      } catch {
        json = text;
      }
    }

    if (!res.ok) {
      const parsedErr = ApiErrorSchema.safeParse(json);
      if (parsedErr.success) {
        throw new ApiClientError(
          parsedErr.data.error.message,
          res.status,
          parsedErr.data.error.code,
          parsedErr.data.error.details,
        );
      }
      throw new ApiClientError(
        `API request failed (${res.status}) for ${path}`,
        res.status,
        'internal_error',
        json,
      );
    }

    return parse(json);
  }

  return {
    mode: 'live',
    baseUrl: root,

    getHealth: () => request('GET', apiPaths.health, (d) => HealthResponseSchema.parse(d)),

    listAssets: async () => {
      const res = await request('GET', apiPaths.assets, (d) => AssetListResponseSchema.parse(d));
      return res.assets;
    },

    getAsset: async (assetId) => {
      const res = await request('GET', apiPaths.asset(assetId), (d) =>
        AssetResponseSchema.parse(d),
      );
      return res.config;
    },

    getState: async (assetId, at) => {
      try {
        return await request('GET', withQuery(apiPaths.state(assetId), { at }), (d) =>
          StateResponseSchema.parse(d),
        );
      } catch (err) {
        // Fresh API returns 404 until the simulator posts the first tick.
        if (err instanceof ApiClientError && err.status === 404 && at === undefined) {
          return null;
        }
        throw err;
      }
    },

    getHistory: (assetId, query: HistoryQuery) =>
      request(
        'GET',
        withQuery(apiPaths.history(assetId), {
          from: query.from,
          to: query.to,
          points: query.points,
        }),
        (d) => HistoryResponseSchema.parse(d),
      ),

    getAlerts: async (assetId, query: AlertsQuery = {}) => {
      const res = await request(
        'GET',
        withQuery(apiPaths.alerts(assetId), {
          state: query.state,
          level: query.level,
          at: query.at,
        }),
        (d) => AlertsResponseSchema.parse(d),
      );
      return res.alerts;
    },

    ackAlert: (alertId) =>
      request('POST', apiPaths.ackAlert(alertId), (d) => AckResponseSchema.parse(d)),

    runWhatIf: (assetId, scenario: WhatIfScenario) =>
      request('POST', apiPaths.whatIf(assetId), (d) => WhatIfResultSchema.parse(d), scenario),

    getExplain: (assetId, metricId: MetricId, at) =>
      request('GET', withQuery(apiPaths.explain(assetId, metricId), { at }), (d) =>
        ExplainEntrySchema.parse(d),
      ),

    getSimStatus: () => request('GET', apiPaths.simStatus, (d) => SimStatusSchema.parse(d)),

    setSimScenario: (req: SimScenarioRequest) =>
      request('POST', apiPaths.simScenario, (d) => SimStatusSchema.parse(d), req),

    resetSim: (req: SimResetRequest = {}) =>
      request('POST', apiPaths.simReset, (d) => SimStatusSchema.parse(d), req),

    setSimSpeed: (req: SimSpeedRequest) =>
      request('POST', apiPaths.simSpeed, (d) => SimStatusSchema.parse(d), req),

    startSim: () => request('POST', apiPaths.simStart, (d) => SimStatusSchema.parse(d)),

    stopSim: () => request('POST', apiPaths.simStop, (d) => SimStatusSchema.parse(d)),

    stepSim: (req: SimStepRequest = {}) =>
      request('POST', apiPaths.simStep, (d) => d as SimStepResponse, req),

    fastForwardSim: (req: SimFastForwardRequest) =>
      request('POST', apiPaths.simFastForward, (d) => d as SimFastForwardResponse, req),

    subscribeStream: (assetId: string, callbacks: StreamCallbacks): (() => void) => {
      if (typeof EventSource === 'undefined') {
        callbacks.onStateChange?.('offline');
        return () => undefined;
      }

      callbacks.onStateChange?.('connecting');
      const es = new EventSource(`${root}${apiPaths.stream(assetId)}`);

      const handleEvent = (event: MessageEvent<string>): void => {
        try {
          const parsed = parseStreamEvent(event.type, event.data);
          if (parsed.type === 'tick') callbacks.onTick(parsed.data);
          else if (parsed.type === 'alert') callbacks.onAlert(parsed.data);
          else if (parsed.type === 'sim') callbacks.onSim(parsed.data);
        } catch (err) {
          callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      };

      es.addEventListener('open', () => {
        callbacks.onStateChange?.('live');
      });

      es.addEventListener('tick', handleEvent);
      es.addEventListener('alert', handleEvent);
      es.addEventListener('sim', handleEvent);

      es.addEventListener('error', () => {
        if (es.readyState === EventSource.CLOSED) {
          callbacks.onStateChange?.('offline');
        } else {
          callbacks.onStateChange?.('reconnecting');
        }
      });

      return () => {
        es.close();
        callbacks.onStateChange?.('offline');
      };
    },
  };
}

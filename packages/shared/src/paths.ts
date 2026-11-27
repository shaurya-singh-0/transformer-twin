/**
 * REST paths (build plan section 3), shared so the API, simulator and web never
 * hand-write a URL. Path parameters are URL-encoded.
 */
const seg = encodeURIComponent;

export const apiPaths = {
  health: '/health',
  ingest: '/api/ingest',
  ingestBatch: '/api/ingest/batch',
  assets: '/api/assets',
  asset: (assetId: string) => `/api/assets/${seg(assetId)}`,
  state: (assetId: string) => `/api/assets/${seg(assetId)}/state`,
  history: (assetId: string) => `/api/assets/${seg(assetId)}/history`,
  stream: (assetId: string) => `/api/assets/${seg(assetId)}/stream`,
  alerts: (assetId: string) => `/api/assets/${seg(assetId)}/alerts`,
  ackAlert: (alertId: string) => `/api/alerts/${seg(alertId)}/ack`,
  whatIf: (assetId: string) => `/api/assets/${seg(assetId)}/whatif`,
  explain: (assetId: string, metricId: string) =>
    `/api/assets/${seg(assetId)}/explain/${seg(metricId)}`,
  simScenario: '/api/sim/scenario',
  simReset: '/api/sim/reset',
  simSpeed: '/api/sim/speed',
  simStatus: '/api/sim/status',
  simStart: '/api/sim/start',
  simStop: '/api/sim/stop',
  simStep: '/api/sim/step',
  simFastForward: '/api/sim/fast-forward',
  simTruth: '/api/sim/truth',
} as const;

/** Express-style route patterns for the same paths, used when registering routes. */
export const apiRoutePatterns = {
  health: '/health',
  ingest: '/api/ingest',
  ingestBatch: '/api/ingest/batch',
  assets: '/api/assets',
  asset: '/api/assets/:id',
  state: '/api/assets/:id/state',
  history: '/api/assets/:id/history',
  stream: '/api/assets/:id/stream',
  alerts: '/api/assets/:id/alerts',
  ackAlert: '/api/alerts/:id/ack',
  whatIf: '/api/assets/:id/whatif',
  explain: '/api/assets/:id/explain/:metricId',
  simScenario: '/api/sim/scenario',
  simReset: '/api/sim/reset',
  simSpeed: '/api/sim/speed',
  simStatus: '/api/sim/status',
  simStart: '/api/sim/start',
  simStop: '/api/sim/stop',
  simStep: '/api/sim/step',
  simFastForward: '/api/sim/fast-forward',
  simTruth: '/api/sim/truth',
} as const;

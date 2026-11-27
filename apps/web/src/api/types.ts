import type {
  AckResponse,
  AlertEvent,
  AlertsQuery,
  AssetConfig,
  ExplainEntry,
  HealthResponse,
  HistoryQuery,
  HistoryResponse,
  MetricId,
  Reading,
  SimResetRequest,
  SimScenarioRequest,
  SimSpeedRequest,
  SimStatus,
  Tick,
  WhatIfResult,
  WhatIfScenario,
} from '@twin/shared';

export type StreamConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface StreamCallbacks {
  onTick: (tick: Tick) => void;
  onAlert: (alert: AlertEvent) => void;
  onSim: (sim: SimStatus) => void;
  onStateChange?: (state: StreamConnectionState) => void;
  onError?: (err: Error) => void;
}

export interface SimStepRequest {
  count?: number;
  post?: boolean;
}

export interface SimStepResponse {
  readings: Reading[];
  posted: boolean;
  status: SimStatus;
}

export interface SimFastForwardRequest {
  ticks: number;
  post?: boolean;
}

export interface SimFastForwardResponse {
  count: number;
  accepted: number;
  duplicates: number;
  status: SimStatus;
}

export interface TwinApiClient {
  readonly mode: 'live' | 'mock';
  readonly baseUrl: string;
  getHealth(): Promise<HealthResponse>;
  listAssets(): Promise<Array<{ assetId: string; name: string }>>;
  getAsset(assetId: string): Promise<AssetConfig>;
  getState(assetId: string, at?: string): Promise<Tick | null>;
  getHistory(assetId: string, query: HistoryQuery): Promise<HistoryResponse>;
  getAlerts(assetId: string, query?: AlertsQuery): Promise<AlertEvent[]>;
  ackAlert(alertId: string): Promise<AckResponse>;
  runWhatIf(assetId: string, scenario: WhatIfScenario): Promise<WhatIfResult>;
  getExplain(assetId: string, metricId: MetricId, at?: string): Promise<ExplainEntry>;
  getSimStatus(): Promise<SimStatus>;
  setSimScenario(req: SimScenarioRequest): Promise<SimStatus>;
  resetSim(req?: SimResetRequest): Promise<SimStatus>;
  setSimSpeed(req: SimSpeedRequest): Promise<SimStatus>;
  startSim(): Promise<SimStatus>;
  stopSim(): Promise<SimStatus>;
  stepSim(req?: SimStepRequest): Promise<SimStepResponse>;
  fastForwardSim(req: SimFastForwardRequest): Promise<SimFastForwardResponse>;
  subscribeStream(assetId: string, callbacks: StreamCallbacks): () => void;
}

export function resolveApiBaseUrl(): string {
  const fromWindow =
    typeof window !== 'undefined' ? window.__TWIN_CONFIG__?.apiBaseUrl?.trim() : undefined;
  const fromVite = import.meta.env.VITE_API_URL?.trim();
  const raw = fromWindow || fromVite || 'http://localhost:4000';
  return raw.replace(/\/+$/, '');
}

export function isMockModeEnabled(): boolean {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('mock');
    if (q === '1' || q === 'true') return true;
    if (q === '0' || q === 'false') return false;
  }
  return import.meta.env.VITE_USE_MOCK === 'true';
}

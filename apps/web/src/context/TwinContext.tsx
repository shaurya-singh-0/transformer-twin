import {
  type AlertEvent,
  type AssetConfig,
  type HistoryPoint,
  type ScenarioId,
  type SimStatus,
  type Tick,
} from '@twin/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createApiClient } from '../api/client';
import { createMockApiClient } from '../api/mock-client';
import {
  isMockModeEnabled,
  resolveApiBaseUrl,
  type StreamConnectionState,
  type TwinApiClient,
} from '../api/types';

export interface LiveSeriesPoint {
  ts: string;
  loadK: number;
  ambientC: number;
  topOilC: number | null;
  topOilModelC: number;
  hotSpotC: number;
  healthScore: number;
}

const DEFAULT_ASSET_ID = 'TR-01';
const MAX_SERIES_POINTS = 144;

function tickToSeriesPoint(tick: Tick): LiveSeriesPoint {
  return {
    ts: tick.output.ts,
    loadK: tick.reading.loadK,
    ambientC: tick.reading.ambientC,
    topOilC: tick.reading.topOilC,
    topOilModelC: tick.output.thermal.topOilModelC,
    hotSpotC: tick.output.thermal.hotSpotC,
    healthScore: tick.output.health.score,
  };
}

function historyToSeriesPoint(pt: HistoryPoint): LiveSeriesPoint {
  return {
    ts: pt.ts,
    loadK: pt.loadK,
    ambientC: pt.ambientC,
    topOilC: pt.topOilC,
    topOilModelC: pt.topOilModelC,
    hotSpotC: pt.hotSpotC,
    healthScore: pt.healthScore,
  };
}

function appendSeriesPoint(
  prev: readonly LiveSeriesPoint[],
  next: LiveSeriesPoint,
): LiveSeriesPoint[] {
  const existingIdx = prev.findIndex((p) => p.ts === next.ts);
  if (existingIdx !== -1) {
    const updated = [...prev];
    updated[existingIdx] = next;
    return updated;
  }
  const merged = [...prev, next];
  if (merged.length > MAX_SERIES_POINTS) {
    return merged.slice(merged.length - MAX_SERIES_POINTS);
  }
  return merged;
}

function upsertAlert(prev: readonly AlertEvent[], incoming: AlertEvent): AlertEvent[] {
  const idx = prev.findIndex((a) => a.id === incoming.id);
  if (idx !== -1) {
    const next = [...prev];
    next[idx] = incoming;
    return next;
  }
  return [incoming, ...prev];
}

export interface TwinContextValue {
  client: TwinApiClient;
  mode: 'live' | 'mock';
  assetId: string;
  assetConfig: AssetConfig | null;
  streamState: StreamConnectionState;
  loading: boolean;
  error: string | null;
  simUnavailable: boolean;
  simStatus: SimStatus | null;
  simBusy: boolean;
  liveTick: Tick | null;
  liveSeries: LiveSeriesPoint[];
  liveAlerts: AlertEvent[];
  replayAsOf: string | null;
  replayTick: Tick | null;
  replaySeries: LiveSeriesPoint[] | null;
  replayAlerts: AlertEvent[] | null;
  activeTick: Tick | null;
  activeSeries: LiveSeriesPoint[];
  activeAlerts: AlertEvent[];
  setReplayAsOf: (iso: string | null) => void;
  setScenario: (scenario: ScenarioId) => Promise<void>;
  setSpeed: (ticksPerSecond: number) => Promise<void>;
  startSim: () => Promise<void>;
  stopSim: () => Promise<void>;
  stepSim: (count?: number) => Promise<void>;
  resetSim: () => Promise<void>;
  ackAlert: (alertId: string) => Promise<void>;
  switchToMockMode: () => void;
  clearError: () => void;
}

const TwinContext = createContext<TwinContextValue | null>(null);

export interface TwinProviderProps {
  children: ReactNode;
  client?: TwinApiClient;
  assetId?: string;
}

export function TwinProvider({
  children,
  client: injectedClient,
  assetId = DEFAULT_ASSET_ID,
}: TwinProviderProps) {
  const [useMockFallback, setUseMockFallback] = useState<boolean>(() => isMockModeEnabled());

  const client = useMemo<TwinApiClient>(() => {
    if (injectedClient) return injectedClient;
    if (useMockFallback) return createMockApiClient();
    return createApiClient(resolveApiBaseUrl());
  }, [injectedClient, useMockFallback]);

  const [assetConfig, setAssetConfig] = useState<AssetConfig | null>(null);
  const [streamState, setStreamState] = useState<StreamConnectionState>('connecting');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [simUnavailable, setSimUnavailable] = useState<boolean>(false);
  const [simStatus, setSimStatus] = useState<SimStatus | null>(null);
  const [simBusy, setSimBusy] = useState<boolean>(false);

  const [liveTick, setLiveTick] = useState<Tick | null>(null);
  const [liveSeries, setLiveSeries] = useState<LiveSeriesPoint[]>([]);
  const [liveAlerts, setLiveAlerts] = useState<AlertEvent[]>([]);

  // Shared replay state (consumed by W8 replay slider; all panels read activeTick / activeSeries / activeAlerts).
  const [replayAsOf, setReplayAsOf] = useState<string | null>(null);
  const [replayTick, setReplayTick] = useState<Tick | null>(null);
  const [replaySeries, setReplaySeries] = useState<LiveSeriesPoint[] | null>(null);
  const [replayAlerts, setReplayAlerts] = useState<AlertEvent[] | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setSimUnavailable(false);

    async function bootstrap(): Promise<void> {
      try {
        const [config, latestTick, alerts] = await Promise.all([
          client.getAsset(assetId),
          client.getState(assetId),
          client.getAlerts(assetId),
        ]);
        if (!active) return;

        setAssetConfig(config);
        setLiveTick(latestTick);
        setLiveAlerts(alerts);

        if (latestTick) {
          const toIso = latestTick.output.ts;
          const fromIso = new Date(Date.parse(toIso) - 6 * 3_600_000).toISOString();
          try {
            const history = await client.getHistory(assetId, {
              from: fromIso,
              to: toIso,
              points: MAX_SERIES_POINTS,
            });
            if (active && history.points.length > 0) {
              setLiveSeries(history.points.map(historyToSeriesPoint));
            } else if (active) {
              setLiveSeries([tickToSeriesPoint(latestTick)]);
            }
          } catch {
            if (active) setLiveSeries([tickToSeriesPoint(latestTick)]);
          }
        } else {
          setLiveSeries([]);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load twin state');
      } finally {
        if (active) setLoading(false);
      }

      try {
        const status = await client.getSimStatus();
        if (active) {
          setSimStatus(status);
          setSimUnavailable(false);
        }
      } catch {
        if (active) setSimUnavailable(true);
      }
    }

    void bootstrap();

    const unsubscribe = client.subscribeStream(assetId, {
      onStateChange: (state) => {
        if (active) setStreamState(state);
      },
      onTick: (tick) => {
        if (!active) return;
        setLiveTick(tick);
        setLiveSeries((prev) => appendSeriesPoint(prev, tickToSeriesPoint(tick)));
        setError(null);
      },
      onAlert: (alert) => {
        if (!active) return;
        setLiveAlerts((prev) => upsertAlert(prev, alert));
      },
      onSim: (status) => {
        if (!active) return;
        setSimStatus(status);
        setSimUnavailable(false);
      },
      onError: () => {
        // Handled via streamState updates.
      },
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [assetId, client]);

  useEffect(() => {
    if (replayAsOf === null) {
      setReplayTick(null);
      setReplaySeries(null);
      setReplayAlerts(null);
      return;
    }
    const targetIso = replayAsOf;
    let active = true;
    async function loadReplay(): Promise<void> {
      try {
        const fromIso = new Date(Date.parse(targetIso) - 6 * 3_600_000).toISOString();
        const [tick, alerts, history] = await Promise.all([
          client.getState(assetId, targetIso),
          client.getAlerts(assetId, { at: targetIso }),
          client
            .getHistory(assetId, {
              from: fromIso,
              to: targetIso,
              points: MAX_SERIES_POINTS,
            })
            .catch(() => null),
        ]);
        if (!active) return;
        setReplayTick(tick);
        setReplayAlerts(alerts);
        if (history && history.points.length > 0) {
          setReplaySeries(history.points.map(historyToSeriesPoint));
        } else if (tick) {
          setReplaySeries([tickToSeriesPoint(tick)]);
        } else {
          setReplaySeries([]);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load replay snapshot');
      }
    }
    void loadReplay();
    return () => {
      active = false;
    };
  }, [assetId, client, replayAsOf]);

  const runSimAction = useCallback(async (action: () => Promise<SimStatus>) => {
    setSimBusy(true);
    try {
      const next = await action();
      if (mountedRef.current) {
        setSimStatus(next);
        setSimUnavailable(false);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Simulator command failed');
      }
    } finally {
      if (mountedRef.current) setSimBusy(false);
    }
  }, []);

  const setScenario = useCallback(
    (scenario: ScenarioId) => runSimAction(() => client.setSimScenario({ scenario })),
    [client, runSimAction],
  );

  const setSpeed = useCallback(
    (ticksPerSecond: number) => runSimAction(() => client.setSimSpeed({ ticksPerSecond })),
    [client, runSimAction],
  );

  const startSim = useCallback(() => runSimAction(() => client.startSim()), [client, runSimAction]);
  const stopSim = useCallback(() => runSimAction(() => client.stopSim()), [client, runSimAction]);

  const stepSim = useCallback(
    async (count = 1) => {
      setSimBusy(true);
      try {
        const res = await client.stepSim({ count, post: true });
        if (mountedRef.current) {
          setSimStatus(res.status);
          setSimUnavailable(false);
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err.message : 'Simulator step failed');
        }
      } finally {
        if (mountedRef.current) setSimBusy(false);
      }
    },
    [client],
  );

  const resetSim = useCallback(async () => {
    setSimBusy(true);
    try {
      const next = await client.resetSim();
      if (mountedRef.current) {
        setSimStatus(next);
        setSimUnavailable(false);
        setReplayAsOf(null);
        if (client.mode === 'live') {
          setLiveTick(null);
          setLiveSeries([]);
          setLiveAlerts([]);
        } else {
          const alerts = await client.getAlerts(assetId);
          setLiveAlerts(alerts);
        }
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Simulator reset failed');
      }
    } finally {
      if (mountedRef.current) setSimBusy(false);
    }
  }, [assetId, client]);

  const ackAlert = useCallback(
    async (alertId: string) => {
      try {
        const { alert } = await client.ackAlert(alertId);
        if (mountedRef.current) {
          setLiveAlerts((prev) => upsertAlert(prev, alert));
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err.message : 'Failed to acknowledge alert');
        }
      }
    },
    [client],
  );

  const switchToMockMode = useCallback(() => {
    setUseMockFallback(true);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const activeTick = replayAsOf !== null ? replayTick : liveTick;
  const activeSeries = replayAsOf !== null && replaySeries !== null ? replaySeries : liveSeries;
  const activeAlerts = replayAsOf !== null && replayAlerts !== null ? replayAlerts : liveAlerts;

  const value: TwinContextValue = {
    client,
    mode: client.mode,
    assetId,
    assetConfig,
    streamState,
    loading,
    error,
    simUnavailable,
    simStatus,
    simBusy,
    liveTick,
    liveSeries,
    liveAlerts,
    replayAsOf,
    replayTick,
    replaySeries,
    replayAlerts,
    activeTick,
    activeSeries,
    activeAlerts,
    setReplayAsOf,
    setScenario,
    setSpeed,
    startSim,
    stopSim,
    stepSim,
    resetSim,
    ackAlert,
    switchToMockMode,
    clearError,
  };

  return <TwinContext.Provider value={value}>{children}</TwinContext.Provider>;
}

export function useTwin(): TwinContextValue {
  const ctx = useContext(TwinContext);
  if (!ctx) throw new Error('useTwin must be used within TwinProvider');
  return ctx;
}

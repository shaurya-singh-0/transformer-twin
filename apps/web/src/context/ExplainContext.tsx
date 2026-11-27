import type { ExplainEntry, MetricId } from '@twin/shared';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useTwin } from './TwinContext';

interface ExplainContextValue {
  metricId: MetricId | null;
  entry: ExplainEntry | null;
  loading: boolean;
  error: string | null;
  openExplain: (metricId: MetricId) => void;
  closeExplain: () => void;
}

const ExplainContext = createContext<ExplainContextValue | null>(null);

export function ExplainProvider({ children }: { children: ReactNode }) {
  const { client, assetId, replayAsOf } = useTwin();
  const [metricId, setMetricId] = useState<MetricId | null>(null);
  const [entry, setEntry] = useState<ExplainEntry | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (metricId === null) {
      setEntry(null);
      setError(null);
      return;
    }
    const targetMetric = metricId;
    let active = true;
    setLoading(true);
    setError(null);

    client
      .getExplain(assetId, targetMetric, replayAsOf ?? undefined)
      .then((res) => {
        if (active) setEntry(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load explanation');
          setEntry(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [assetId, client, metricId, replayAsOf]);

  const openExplain = useCallback((id: MetricId) => {
    setMetricId(id);
  }, []);

  const closeExplain = useCallback(() => {
    setMetricId(null);
  }, []);

  return (
    <ExplainContext.Provider value={{ metricId, entry, loading, error, openExplain, closeExplain }}>
      {children}
    </ExplainContext.Provider>
  );
}

export function useExplain(): ExplainContextValue {
  const ctx = useContext(ExplainContext);
  if (!ctx) throw new Error('useExplain must be used within ExplainProvider');
  return ctx;
}

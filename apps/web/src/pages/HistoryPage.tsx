import { alertState, type AlertEvent, type HistoryPoint, type HistoryResponse } from '@twin/shared';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Radio,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTwin } from '../context/TwinContext';
import { formatNumber, formatUtcClock, formatUtcTimestamp } from '../utils/format';

type HistoryRangeId = '2h' | '8h' | '24h' | '7d';

const RANGE_OPTIONS: ReadonlyArray<{ id: HistoryRangeId; label: string; hours: number }> = [
  { id: '2h', label: '2 h', hours: 2 },
  { id: '8h', label: '8 h', hours: 8 },
  { id: '24h', label: '24 h', hours: 24 },
  { id: '7d', label: '7 d', hours: 24 * 7 },
];

type SecondaryChartMode = 'load_health' | 'aging_pd';

function findNearestPointIndex(points: readonly HistoryPoint[], targetIso: string): number {
  if (points.length === 0) return -1;
  const targetMs = Date.parse(targetIso);
  let bestIdx = 0;
  let bestDiff = Math.abs(Date.parse(points[0]!.ts) - targetMs);
  for (let i = 1; i < points.length; i += 1) {
    const diff = Math.abs(Date.parse(points[i]!.ts) - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function HistoryPage() {
  const { client, assetId, liveTick, simStatus, activeTick, replayAsOf, setReplayAsOf } = useTwin();

  const [range, setRange] = useState<HistoryRangeId>('8h');
  const [secondaryMode, setSecondaryMode] = useState<SecondaryChartMode>('load_health');
  const [showAmbient, setShowAmbient] = useState<boolean>(true);
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [anchorIso, setAnchorIso] = useState<string | null>(null);

  const latestKnownIso = liveTick?.output.ts ?? simStatus?.simTime ?? null;

  // Initialize anchor once liveTick/simTime is known, and re-sync if simTime resets backward.
  useEffect(() => {
    if (latestKnownIso === null) return;
    if (anchorIso === null || Date.parse(latestKnownIso) < Date.parse(anchorIso)) {
      setAnchorIso(latestKnownIso);
    }
  }, [anchorIso, latestKnownIso]);

  const loadHistory = useCallback(
    async (overrideToIso?: string) => {
      const toIso = overrideToIso ?? anchorIso ?? latestKnownIso ?? new Date().toISOString();
      const rangeMeta = RANGE_OPTIONS.find((r) => r.id === range) ?? RANGE_OPTIONS[1]!;
      const fromIso = new Date(Date.parse(toIso) - rangeMeta.hours * 3_600_000).toISOString();

      setLoading(true);
      setFetchError(null);
      try {
        const res = await client.getHistory(assetId, {
          from: fromIso,
          to: toIso,
          points: 500,
        });
        setHistory(res);
      } catch (err) {
        setFetchError(err instanceof Error ? err.message : 'Failed to load history');
      } finally {
        setLoading(false);
      }
    },
    [anchorIso, assetId, client, latestKnownIso, range],
  );

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, simStatus?.scenario, simStatus?.seed]);

  const points = useMemo(() => history?.points ?? [], [history]);
  const alertsInRange = useMemo(() => history?.alerts ?? [], [history]);

  const chartData = useMemo(
    () =>
      points.map((pt) => ({
        ...pt,
        timeLabel: formatUtcClock(pt.ts),
      })),
    [points],
  );

  const selectedIndex = useMemo(() => {
    if (points.length === 0) return -1;
    if (replayAsOf === null) return points.length - 1;
    return findNearestPointIndex(points, replayAsOf);
  }, [points, replayAsOf]);

  const selectedPoint = selectedIndex >= 0 ? (points[selectedIndex] ?? null) : null;

  const alertMarkers = useMemo(() => {
    if (chartData.length === 0) return [];
    const seen = new Map<string, { timeLabel: string; alert: AlertEvent }>();
    for (const alert of alertsInRange) {
      const idx = findNearestPointIndex(points, alert.raisedAt);
      if (idx < 0) continue;
      const pt = chartData[idx];
      if (!pt) continue;
      // Preserve highest severity if two alerts land on the same downsampled bucket.
      const prev = seen.get(pt.timeLabel);
      if (
        !prev ||
        (alert.level === 'critical' && prev.alert.level !== 'critical') ||
        (alert.level === 'warning' && prev.alert.level === 'info')
      ) {
        seen.set(pt.timeLabel, { timeLabel: pt.timeLabel, alert });
      }
    }
    return [...seen.values()];
  }, [alertsInRange, chartData, points]);

  const handleRangeChange = (nextRange: HistoryRangeId) => {
    setRange(nextRange);
    if (latestKnownIso) {
      setAnchorIso(latestKnownIso);
    }
  };

  const handleSyncLatest = () => {
    const nextAnchor = latestKnownIso ?? new Date().toISOString();
    setAnchorIso(nextAnchor);
    void loadHistory(nextAnchor);
  };

  const handleSliderChange = (idx: number) => {
    const pt = points[idx];
    if (!pt) return;
    setReplayAsOf(pt.ts);
  };

  const stepReplay = (delta: number) => {
    if (points.length === 0) return;
    const baseIdx = selectedIndex >= 0 ? selectedIndex : points.length - 1;
    const nextIdx = Math.min(points.length - 1, Math.max(0, baseIdx + delta));
    const pt = points[nextIdx];
    if (pt) setReplayAsOf(pt.ts);
  };

  const activeTimeLabel =
    replayAsOf !== null && selectedIndex >= 0 ? chartData[selectedIndex]?.timeLabel : undefined;

  return (
    <div className="page-stack">
      <div className="page-head">
        <div>
          <h1 className="page-title">History &amp; Time-Travel Replay</h1>
          <p className="page-subtitle">
            Downsampled telemetry history (2 h – 7 d), alert markers, and as-of replay across all
            panels
          </p>
        </div>

        <div className="toolbar-group" role="group" aria-label="History time range">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`btn btn--sm ${range === opt.id ? 'btn--active' : ''}`}
              aria-pressed={range === opt.id}
              data-testid={`range-${opt.id}`}
              onClick={() => handleRangeChange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            className="btn btn--sm"
            onClick={handleSyncLatest}
            disabled={loading}
            aria-label="Refresh history"
          >
            <RefreshCw size={13} aria-hidden="true" /> Refresh
          </button>
        </div>
      </div>

      {/* Replay Slider Card */}
      <section className="card" aria-labelledby="replay-heading">
        <div className="card__header">
          <div>
            <h2 id="replay-heading" className="card__title">
              <Clock size={16} aria-hidden="true" /> Replay As-Of Time
            </h2>
            <p className="card__subtitle">
              Scrub to any recorded point to inspect exact twin state, DGA, and alert status at that
              moment (AT6)
            </p>
          </div>
          <div className="btn-group">
            {replayAsOf !== null ? (
              <button
                type="button"
                className="btn btn--sm btn--active"
                onClick={() => setReplayAsOf(null)}
                data-testid="replay-return-live"
              >
                <Radio size={13} aria-hidden="true" /> Return to Live
              </button>
            ) : (
              <span className="badge badge--good" data-testid="replay-live-pill">
                LIVE STREAMING
              </span>
            )}
          </div>
        </div>

        {points.length === 0 ? (
          <div className="empty-state">
            {loading ? 'Loading recorded history…' : 'No history points in this window yet.'}
          </div>
        ) : (
          <div className="replay-controls">
            <div className="replay-slider-row">
              <button
                type="button"
                className="icon-btn"
                aria-label="Step replay backward"
                disabled={selectedIndex <= 0}
                onClick={() => stepReplay(-1)}
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <input
                type="range"
                className="replay-slider"
                aria-label="Replay as-of time"
                data-testid="replay-slider"
                min={0}
                max={Math.max(0, points.length - 1)}
                value={Math.max(0, selectedIndex)}
                onChange={(e) => handleSliderChange(Number(e.target.value))}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label="Step replay forward"
                disabled={selectedIndex >= points.length - 1}
                onClick={() => stepReplay(1)}
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="replay-summary">
              <div className="replay-stat">
                <span className="muted">Selected timestamp</span>
                <strong className="tabular" data-testid="replay-selected-ts">
                  {formatUtcTimestamp(replayAsOf ?? selectedPoint?.ts)}
                </strong>
              </div>
              <div className="replay-stat">
                <span className="muted">Virtual hot-spot</span>
                <strong className="tabular" data-testid="replay-hotspot-val">
                  {formatNumber(activeTick?.output.thermal.hotSpotC ?? selectedPoint?.hotSpotC, 1)}{' '}
                  °C
                </strong>
              </div>
              <div className="replay-stat">
                <span className="muted">Top-oil (meas / model)</span>
                <strong className="tabular">
                  {formatNumber(selectedPoint?.topOilC, 1)} /{' '}
                  {formatNumber(selectedPoint?.topOilModelC, 1)} °C
                </strong>
              </div>
              <div className="replay-stat">
                <span className="muted">Load K</span>
                <strong className="tabular">{formatNumber(selectedPoint?.loadK, 2)} pu</strong>
              </div>
              <div className="replay-stat">
                <span className="muted">Health Index</span>
                <strong className="tabular">
                  {formatNumber(activeTick?.output.health.score ?? selectedPoint?.healthScore, 1)} /
                  100
                </strong>
              </div>
            </div>
          </div>
        )}
      </section>

      {fetchError && (
        <div className="banner-inline banner-inline--critical" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div className="banner-inline__body">{fetchError}</div>
        </div>
      )}

      {/* Multi-series charts */}
      <section className="card" aria-labelledby="history-chart-heading">
        <div className="card__header">
          <div>
            <h2 id="history-chart-heading" className="card__title">
              <TrendingUp size={16} aria-hidden="true" /> Multi-series telemetry ({points.length}{' '}
              points)
            </h2>
            <p className="card__subtitle">
              {history
                ? `${formatUtcTimestamp(history.from)} → ${formatUtcTimestamp(history.to)}`
                : 'Select range above'}
            </p>
          </div>
          <div className="toolbar-group">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={showAmbient}
                onChange={(e) => setShowAmbient(e.target.checked)}
              />
              <span>Show ambient °C</span>
            </label>
            <select
              aria-label="Secondary history chart series"
              value={secondaryMode}
              onChange={(e) => setSecondaryMode(e.target.value as SecondaryChartMode)}
            >
              <option value="load_health">Load K &amp; Health Index</option>
              <option value="aging_pd">Aging F_AA &amp; PD (pC)</option>
            </select>
          </div>
        </div>

        {chartData.length === 0 ? (
          <div className="empty-state">
            {loading ? 'Loading chart series…' : 'No telemetry recorded in the selected range.'}
          </div>
        ) : (
          <div className="charts-stack">
            <div className="chart-box" aria-label="Historical temperatures chart">
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                  <XAxis
                    dataKey="timeLabel"
                    stroke="var(--text-muted)"
                    tick={{ fontSize: 11 }}
                    minTickGap={28}
                  />
                  <YAxis
                    stroke="var(--text-muted)"
                    tick={{ fontSize: 11 }}
                    unit=" °C"
                    domain={['auto', 'auto']}
                    width={56}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-strong)',
                      borderRadius: 8,
                      color: 'var(--text-primary)',
                    }}
                  />
                  <Legend />
                  <ReferenceLine
                    y={120}
                    stroke="var(--tone-warning)"
                    strokeDasharray="4 4"
                    label={{
                      value: '120 °C Limit',
                      position: 'insideTopRight',
                      fill: 'var(--tone-warning)',
                      fontSize: 10,
                    }}
                  />
                  {alertMarkers.map(({ timeLabel, alert }) => (
                    <ReferenceLine
                      key={alert.id}
                      x={timeLabel}
                      stroke={
                        alert.level === 'critical'
                          ? 'var(--tone-critical)'
                          : alert.level === 'warning'
                            ? 'var(--tone-warning)'
                            : 'var(--tone-info)'
                      }
                      strokeDasharray="3 3"
                      label={{
                        value: alert.level === 'critical' ? 'CRIT' : 'ALRT',
                        position: 'top',
                        fill:
                          alert.level === 'critical'
                            ? 'var(--tone-critical)'
                            : 'var(--tone-warning)',
                        fontSize: 10,
                      }}
                    />
                  ))}
                  {activeTimeLabel && (
                    <ReferenceLine
                      x={activeTimeLabel}
                      stroke="var(--accent)"
                      strokeWidth={2}
                      label={{
                        value: 'AS OF',
                        position: 'insideTopLeft',
                        fill: 'var(--accent)',
                        fontSize: 10,
                      }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="hotSpotC"
                    name="Virtual hot-spot (°C)"
                    stroke="var(--series-hotspot)"
                    strokeWidth={2.3}
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="topOilModelC"
                    name="Top-oil model (°C)"
                    stroke="var(--series-topoil-model)"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="topOilC"
                    name="Top-oil measured (°C)"
                    stroke="var(--series-topoil-measured)"
                    strokeWidth={2}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  {showAmbient && (
                    <Line
                      type="monotone"
                      dataKey="ambientC"
                      name="Ambient (°C)"
                      stroke="var(--text-muted)"
                      strokeWidth={1.5}
                      dot={false}
                      isAnimationActive={false}
                    />
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="chart-box" aria-label="Secondary history chart">
              <ResponsiveContainer width="100%" height={200}>
                {secondaryMode === 'load_health' ? (
                  <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                    <XAxis
                      dataKey="timeLabel"
                      stroke="var(--text-muted)"
                      tick={{ fontSize: 11 }}
                      minTickGap={28}
                    />
                    <YAxis
                      yAxisId="load"
                      stroke="var(--series-load)"
                      tick={{ fontSize: 11 }}
                      domain={[0, 1.6]}
                      width={46}
                    />
                    <YAxis
                      yAxisId="health"
                      orientation="right"
                      stroke="var(--tone-good)"
                      tick={{ fontSize: 11 }}
                      domain={[0, 100]}
                      width={46}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-strong)',
                        borderRadius: 8,
                        color: 'var(--text-primary)',
                      }}
                    />
                    <Legend />
                    {activeTimeLabel && (
                      <ReferenceLine yAxisId="load" x={activeTimeLabel} stroke="var(--accent)" />
                    )}
                    <Line
                      yAxisId="load"
                      type="monotone"
                      dataKey="loadK"
                      name="Load K (pu)"
                      stroke="var(--series-load)"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="health"
                      type="monotone"
                      dataKey="healthScore"
                      name="Health Index (/100)"
                      stroke="var(--tone-good)"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                ) : (
                  <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                    <XAxis
                      dataKey="timeLabel"
                      stroke="var(--text-muted)"
                      tick={{ fontSize: 11 }}
                      minTickGap={28}
                    />
                    <YAxis
                      yAxisId="faa"
                      stroke="var(--tone-warning)"
                      tick={{ fontSize: 11 }}
                      domain={[0, 'auto']}
                      width={46}
                    />
                    <YAxis
                      yAxisId="pd"
                      orientation="right"
                      stroke="var(--accent)"
                      tick={{ fontSize: 11 }}
                      domain={[0, 'auto']}
                      width={52}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-strong)',
                        borderRadius: 8,
                        color: 'var(--text-primary)',
                      }}
                    />
                    <Legend />
                    <Line
                      yAxisId="faa"
                      type="monotone"
                      dataKey="faa"
                      name="Aging F_AA (×)"
                      stroke="var(--tone-warning)"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="pd"
                      type="monotone"
                      dataKey="pdQPc"
                      name="Partial discharge (pC)"
                      stroke="var(--accent)"
                      strokeWidth={2}
                      dot={false}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </section>

      {/* Alert Markers list */}
      <section className="card" aria-labelledby="history-alerts-heading">
        <div className="card__header">
          <div>
            <h2 id="history-alerts-heading" className="card__title">
              Alert markers in window ({alertsInRange.length})
            </h2>
            <p className="card__subtitle">
              Click any marker to jump the replay slider to the exact moment the alert was raised
            </p>
          </div>
        </div>

        {alertsInRange.length === 0 ? (
          <div className="empty-state">No alerts raised inside this time range.</div>
        ) : (
          <ul className="alerts-list">
            {alertsInRange.map((alert) => {
              const st = alertState(alert);
              return (
                <li
                  key={alert.id}
                  className={`alert-item alert-item--${alert.level}`}
                  data-testid={`history-alert-${alert.id}`}
                >
                  <div className="alert-item__top">
                    <div className="alert-item__badges">
                      <span className={`badge badge--${alert.level}`}>
                        {alert.level.toUpperCase()}
                      </span>
                      <span className="badge badge--neutral">{st}</span>
                      <code className="alert-rule">{alert.ruleId}</code>
                    </div>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => setReplayAsOf(alert.raisedAt)}
                    >
                      Inspect as of {formatUtcClock(alert.raisedAt)}
                    </button>
                  </div>
                  <p className="alert-item__msg">{alert.message}</p>
                  <div className="alert-item__meta">
                    <span className="muted tabular">
                      Raised: {formatUtcTimestamp(alert.raisedAt)}
                    </span>
                    <span className="muted tabular">
                      {alert.evidence.metric}: {formatNumber(alert.evidence.value, 2)} (limit{' '}
                      {formatNumber(alert.evidence.threshold, 2)})
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

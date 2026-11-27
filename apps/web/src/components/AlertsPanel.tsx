import {
  type AlertEvent,
  type AlertFilter,
  alertState,
  type Level,
  type MetricId,
  MetricIdSchema,
} from '@twin/shared';
import { Bell, CheckCircle2, ShieldAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatNumber, formatUtcTimestamp } from '../utils/format';
import { ExplainTrigger } from './ExplainTrigger';

interface AlertsPanelProps {
  alerts: readonly AlertEvent[];
  onAck: (alertId: string) => Promise<void>;
  compact?: boolean;
  readOnly?: boolean;
}

const STATE_OPTIONS: ReadonlyArray<{ value: 'all' | AlertFilter; label: string }> = [
  { value: 'all', label: 'All states' },
  { value: 'open', label: 'Open' },
  { value: 'raised', label: 'Raised' },
  { value: 'acknowledged', label: 'Acknowledged' },
  { value: 'cleared', label: 'Cleared' },
];

const LEVEL_OPTIONS: ReadonlyArray<{ value: 'all' | Level; label: string }> = [
  { value: 'all', label: 'All severities' },
  { value: 'critical', label: 'Critical' },
  { value: 'warning', label: 'Warning' },
  { value: 'info', label: 'Info' },
];

function levelTone(level: Level): 'critical' | 'warning' | 'info' {
  return level;
}

export function AlertsPanel({
  alerts,
  onAck,
  compact = false,
  readOnly = false,
}: AlertsPanelProps) {
  const [stateFilter, setStateFilter] = useState<'all' | AlertFilter>(compact ? 'open' : 'all');
  const [levelFilter, setLevelFilter] = useState<'all' | Level>('all');
  const [ackingId, setAckingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return alerts.filter((a) => {
      if (levelFilter !== 'all' && a.level !== levelFilter) return false;
      if (stateFilter !== 'all') {
        const st = alertState(a);
        if (stateFilter === 'open') {
          if (st === 'cleared') return false;
        } else if (st !== stateFilter) {
          return false;
        }
      }
      return true;
    });
  }, [alerts, levelFilter, stateFilter]);

  const visibleAlerts = compact ? filtered.slice(0, 5) : filtered;

  const handleAck = async (id: string) => {
    setAckingId(id);
    try {
      await onAck(id);
    } finally {
      setAckingId(null);
    }
  };

  return (
    <section className="card" aria-labelledby="alerts-panel-heading">
      <div className="card__header">
        <div>
          <h2 id="alerts-panel-heading" className="card__title">
            <Bell size={16} aria-hidden="true" /> Alerts
          </h2>
          <p className="card__subtitle">
            EWMA + hysteresis + on-delay rules (spec 7.1, 7.3 &amp; ADR-9)
          </p>
        </div>
        {compact && (
          <Link to="/alerts" className="link-btn">
            View all ({alerts.length})
          </Link>
        )}
      </div>

      <div className="filter-bar" role="group" aria-label="Filter alerts">
        <label className="filter-field">
          <span className="sr-only">Filter by alert state</span>
          <select
            aria-label="Filter alerts by state"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value as 'all' | AlertFilter)}
          >
            {STATE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="filter-field">
          <span className="sr-only">Filter by severity</span>
          <select
            aria-label="Filter alerts by severity"
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value as 'all' | Level)}
          >
            {LEVEL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {visibleAlerts.length === 0 ? (
        <div className="empty-state">
          <CheckCircle2 size={18} aria-hidden="true" />
          <span>No matching alerts.</span>
        </div>
      ) : (
        <ul className="alerts-list">
          {visibleAlerts.map((alert) => {
            const st = alertState(alert);
            const parsedMetric = MetricIdSchema.safeParse(alert.evidence.metric);
            const metricLabel = parsedMetric.success ? (
              <ExplainTrigger
                metricId={parsedMetric.data as MetricId}
                label={`alert evidence ${alert.evidence.metric}`}
              >
                <span className="tabular">
                  {alert.evidence.metric}: {formatNumber(alert.evidence.value, 2)} (limit{' '}
                  {formatNumber(alert.evidence.threshold, 2)})
                </span>
              </ExplainTrigger>
            ) : (
              <span className="tabular">
                {alert.evidence.metric}: {formatNumber(alert.evidence.value, 2)} (limit{' '}
                {formatNumber(alert.evidence.threshold, 2)})
              </span>
            );

            return (
              <li
                key={alert.id}
                className={`alert-item alert-item--${levelTone(alert.level)}`}
                data-testid={`alert-item-${alert.id}`}
              >
                <div className="alert-item__top">
                  <div className="alert-item__badges">
                    <span className={`badge badge--${levelTone(alert.level)}`}>
                      <ShieldAlert size={12} aria-hidden="true" /> {alert.level.toUpperCase()}
                    </span>
                    <span
                      className={`badge badge--${st === 'cleared' ? 'neutral' : st === 'acknowledged' ? 'info' : 'warning'}`}
                    >
                      {st}
                    </span>
                    <code className="alert-rule">{alert.ruleId}</code>
                  </div>

                  {st === 'raised' && !readOnly && (
                    <button
                      type="button"
                      className="btn btn--sm"
                      disabled={ackingId === alert.id}
                      onClick={() => void handleAck(alert.id)}
                    >
                      {ackingId === alert.id ? 'Acknowledging…' : 'Acknowledge'}
                    </button>
                  )}
                </div>

                <p className="alert-item__msg">{alert.message}</p>

                <div className="alert-item__meta">
                  {metricLabel}
                  {alert.evidence.sourceRef && (
                    <span className="muted">Ref: {alert.evidence.sourceRef}</span>
                  )}
                  <span className="muted tabular">
                    Raised: {formatUtcTimestamp(alert.raisedAt)}
                  </span>
                  {alert.ackedAt && (
                    <span className="muted tabular">
                      Acked: {formatUtcTimestamp(alert.ackedAt)}
                    </span>
                  )}
                  {alert.clearedAt && (
                    <span className="muted tabular">
                      Cleared: {formatUtcTimestamp(alert.clearedAt)}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

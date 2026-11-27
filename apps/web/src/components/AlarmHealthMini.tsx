import type { AlertEvent } from '@twin/shared';
import { computeAlarmHealthSummary } from '../utils/format';

interface AlarmHealthMiniProps {
  alerts: readonly AlertEvent[];
  simTimeIso: string | null | undefined;
}

/**
 * Compact ISA-18.2 / EEMUA 191 alarm-fatigue indicator panel (physics-spec.md 7.2).
 */
export function AlarmHealthMini({ alerts, simTimeIso }: AlarmHealthMiniProps) {
  const summary = computeAlarmHealthSummary(alerts, simTimeIso);

  return (
    <section className="card" aria-labelledby="alarm-health-heading">
      <div className="card__header">
        <div>
          <h2 id="alarm-health-heading" className="card__title">
            Alarm health (ISA-18.2 / EEMUA 191)
          </h2>
          <p className="card__subtitle">Spec 7.2 targets: ≤ 1–2 / 10 min, no flood (&gt; 10)</p>
        </div>
        <span className={`badge badge--${summary.floodActive ? 'critical' : 'good'}`}>
          {summary.floodActive ? 'Flood detected' : 'Normal rate'}
        </span>
      </div>

      <div className="alarm-kpis-grid">
        <div className="mini-stat">
          <span className="mini-stat__label">Open alerts</span>
          <strong className="mini-stat__val tabular" data-testid="alarm-open-count">
            {summary.openCount}
          </strong>
          <span className="muted">
            {summary.raisedCount} raised · {summary.acknowledgedCount} acked
          </span>
        </div>

        <div className="mini-stat">
          <span className="mini-stat__label">Last 10 min</span>
          <strong className="mini-stat__val tabular">{summary.last10MinCount}</strong>
          <span className="muted">Target ≤ 1–2 / 10 min</span>
        </div>

        <div className="mini-stat">
          <span className="mini-stat__label">Stale (&gt; 24 h)</span>
          <strong className="mini-stat__val tabular">{summary.staleCount}</strong>
          <span className="muted">Target &lt; 5 stale</span>
        </div>

        <div className="mini-stat">
          <span className="mini-stat__label">Severity split</span>
          <strong className="mini-stat__val tabular">
            {summary.prioritySplit.critical}C / {summary.prioritySplit.warning}W /{' '}
            {summary.prioritySplit.info}I
          </strong>
          <span className="muted">{summary.clearedCount} cleared</span>
        </div>
      </div>
    </section>
  );
}

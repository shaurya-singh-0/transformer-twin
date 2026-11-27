import { AlertsPanel } from '../components/AlertsPanel';
import { GasBars } from '../components/GasBars';
import { HealthGauge } from '../components/HealthGauge';
import { KpiTiles } from '../components/KpiTiles';
import { LiveCharts } from '../components/LiveCharts';
import { useTwin } from '../context/TwinContext';
import { SCENARIO_META } from '../utils/format';

export function OverviewPage() {
  const { loading, activeTick, activeSeries, activeAlerts, replayAsOf, simStatus, ackAlert } =
    useTwin();

  const output = activeTick?.output ?? null;
  const scenarioMeta = simStatus ? SCENARIO_META[simStatus.scenario] : null;

  return (
    <div className="page-stack">
      <div className="page-head">
        <div>
          <h1 className="page-title">Live Condition Overview</h1>
          <p className="page-subtitle">
            {scenarioMeta
              ? `${scenarioMeta.badge} · ${scenarioMeta.label} — ${scenarioMeta.summary}`
              : 'Real-time thermal, aging, DGA, and partial discharge monitoring'}
          </p>
        </div>
        {loading && !activeTick && (
          <span className="badge badge--info">Loading initial state…</span>
        )}
      </div>

      {!loading && !activeTick && (
        <div className="card empty-state" data-testid="waiting-first-tick">
          Waiting for the first simulated telemetry tick. Press <strong>Play</strong> or{' '}
          <strong>Step</strong> above to start streaming.
        </div>
      )}

      <KpiTiles tick={activeTick} />

      <div className="overview-grid">
        <div className="overview-grid__left">
          <HealthGauge output={output} />
          <LiveCharts series={activeSeries} />
        </div>

        <div className="overview-grid__right">
          <GasBars output={output} />
          <AlertsPanel
            alerts={activeAlerts}
            onAck={ackAlert}
            compact
            readOnly={replayAsOf !== null}
          />
        </div>
      </div>
    </div>
  );
}

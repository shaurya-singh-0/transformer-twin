import { AlarmHealthMini } from '../components/AlarmHealthMini';
import { AlertsPanel } from '../components/AlertsPanel';
import { useTwin } from '../context/TwinContext';

export function AlertsPage() {
  const { activeAlerts, activeTick, simStatus, replayAsOf, ackAlert } = useTwin();
  const simTime = activeTick?.output.ts ?? simStatus?.simTime ?? null;

  return (
    <div className="page-stack">
      <div className="page-head">
        <div>
          <h1 className="page-title">Alerts &amp; Alarm Health</h1>
          <p className="page-subtitle">
            Filterable alert log, acknowledgment workflow, and ISA-18.2 / EEMUA 191 KPIs
          </p>
        </div>
      </div>

      <AlarmHealthMini alerts={activeAlerts} simTimeIso={simTime} />

      <AlertsPanel
        alerts={activeAlerts}
        onAck={ackAlert}
        compact={false}
        readOnly={replayAsOf !== null}
      />
    </div>
  );
}

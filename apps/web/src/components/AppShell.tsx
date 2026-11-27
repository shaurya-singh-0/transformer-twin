import { SCENARIO_IDS, type ScenarioId, alertState } from '@twin/shared';
import {
  Activity,
  AlertTriangle,
  Bell,
  Clock,
  FlaskConical,
  Menu,
  Moon,
  Pause,
  Play,
  RotateCcw,
  StepForward,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';
import { useTwin } from '../context/TwinContext';
import { formatUtcTimestamp, SCENARIO_META } from '../utils/format';
import { ExplainDrawer } from './ExplainDrawer';

const SPEED_OPTIONS = [0.5, 1, 2, 5, 10, 30] as const;

const STREAM_LABELS = {
  live: { text: 'SSE LIVE', tone: 'good' },
  connecting: { text: 'CONNECTING', tone: 'info' },
  reconnecting: { text: 'RECONNECTING', tone: 'warning' },
  offline: { text: 'OFFLINE', tone: 'critical' },
} as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const {
    mode,
    assetId,
    assetConfig,
    streamState,
    error,
    simUnavailable,
    simStatus,
    simBusy,
    activeTick,
    activeAlerts,
    replayAsOf,
    setReplayAsOf,
    setScenario,
    setSpeed,
    startSim,
    stopSim,
    stepSim,
    resetSim,
    switchToMockMode,
    clearError,
  } = useTwin();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const openAlertCount = activeAlerts.filter((a) => alertState(a) !== 'cleared').length;
  const streamMeta = STREAM_LABELS[streamState];
  const simTime = activeTick?.output.ts ?? simStatus?.simTime ?? null;

  return (
    <div className="app-shell">
      {/* Persistent Simulated Data banner (W7 deliverable) */}
      <div className="sim-banner" role="region" aria-label="Simulation notice">
        <div className="sim-banner__left">
          <span className="sim-pill">SIMULATED DATA</span>
          <span className="sim-banner__text">
            {assetConfig?.name ?? `Asset ${assetId}`} · Physics-based digital twin (not field
            telemetry)
          </span>
          {mode === 'mock' && <span className="badge badge--info">MOCK API</span>}
          {replayAsOf !== null && (
            <span className="badge badge--warning">
              REPLAY AS OF {formatUtcTimestamp(replayAsOf)}
            </span>
          )}
        </div>
        <div className="sim-banner__right">
          <span className="sim-clock tabular" title="Simulated clock timestamp">
            <Clock size={14} aria-hidden="true" />
            {formatUtcTimestamp(simTime)}
          </span>
          <span className={`badge badge--${streamMeta.tone}`} data-testid="stream-badge">
            <span className={`dot dot--${streamMeta.tone}`} aria-hidden="true" />
            {streamMeta.text}
          </span>
        </div>
      </div>

      {/* Header with navigation + simulator controls */}
      <header className="topbar">
        <div className="topbar__brand">
          <button
            type="button"
            className="icon-btn mobile-menu-btn"
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((prev) => !prev)}
          >
            {mobileNavOpen ? (
              <X size={18} aria-hidden="true" />
            ) : (
              <Menu size={18} aria-hidden="true" />
            )}
          </button>

          <div className="brand-mark">
            <Activity size={20} aria-hidden="true" />
            <div>
              <div className="brand-title">Transformer Twin</div>
              <div className="brand-sub">{assetId} · IEC 60076-7 / C57.104</div>
            </div>
          </div>
        </div>

        <nav
          className={`main-nav ${mobileNavOpen ? 'main-nav--open' : ''}`}
          aria-label="Main navigation"
        >
          <NavLink
            to="/"
            end
            className={({ isActive }) => `nav-link ${isActive ? 'nav-link--active' : ''}`}
            onClick={() => setMobileNavOpen(false)}
          >
            Overview
          </NavLink>
          <NavLink
            to="/alerts"
            className={({ isActive }) => `nav-link ${isActive ? 'nav-link--active' : ''}`}
            onClick={() => setMobileNavOpen(false)}
          >
            <Bell size={14} aria-hidden="true" />
            Alerts
            {openAlertCount > 0 && (
              <span className="nav-count" data-testid="nav-alert-count">
                {openAlertCount}
              </span>
            )}
          </NavLink>
          <NavLink
            to="/history"
            className={({ isActive }) => `nav-link ${isActive ? 'nav-link--active' : ''}`}
            onClick={() => setMobileNavOpen(false)}
          >
            <TrendingUp size={14} aria-hidden="true" />
            History
          </NavLink>
          <NavLink
            to="/gas"
            className={({ isActive }) => `nav-link ${isActive ? 'nav-link--active' : ''}`}
            onClick={() => setMobileNavOpen(false)}
          >
            <FlaskConical size={14} aria-hidden="true" />
            Gas &amp; Duval
          </NavLink>
          <NavLink
            to="/whatif"
            className={({ isActive }) => `nav-link ${isActive ? 'nav-link--active' : ''}`}
            onClick={() => setMobileNavOpen(false)}
          >
            What-if
          </NavLink>
        </nav>

        <div className="controls-bar" role="region" aria-label="Simulator controls">
          <label className="control-group">
            <span className="control-label">Scenario</span>
            <select
              aria-label="Simulation scenario"
              disabled={simUnavailable || simBusy || !simStatus}
              value={simStatus?.scenario ?? 'normal'}
              onChange={(e) => void setScenario(e.target.value as ScenarioId)}
            >
              {SCENARIO_IDS.map((id) => (
                <option key={id} value={id}>
                  {SCENARIO_META[id].badge}: {SCENARIO_META[id].label}
                </option>
              ))}
            </select>
          </label>

          <label className="control-group">
            <span className="control-label">Speed</span>
            <select
              aria-label="Simulation speed"
              disabled={simUnavailable || simBusy || !simStatus}
              value={simStatus?.ticksPerSecond ?? 1}
              onChange={(e) => void setSpeed(Number(e.target.value))}
            >
              {SPEED_OPTIONS.map((spd) => (
                <option key={spd} value={spd}>
                  {spd}× ({spd} tick/s)
                </option>
              ))}
            </select>
          </label>

          <div className="btn-group">
            <button
              type="button"
              className="btn"
              disabled={simUnavailable || simBusy || !simStatus}
              onClick={() => void (simStatus?.running ? stopSim() : startSim())}
              aria-label={simStatus?.running ? 'Pause simulation' : 'Start simulation'}
              title={simStatus?.running ? 'Pause simulation' : 'Start simulation'}
            >
              {simStatus?.running ? (
                <>
                  <Pause size={14} aria-hidden="true" /> Pause
                </>
              ) : (
                <>
                  <Play size={14} aria-hidden="true" /> Play
                </>
              )}
            </button>

            <button
              type="button"
              className="btn"
              disabled={simUnavailable || simBusy || !simStatus}
              onClick={() => void stepSim(1)}
              aria-label="Step one tick"
              title="Advance 1 tick (5 simulated min)"
            >
              <StepForward size={14} aria-hidden="true" /> Step
            </button>

            <button
              type="button"
              className="btn"
              disabled={simUnavailable || simBusy || !simStatus}
              onClick={() => void resetSim()}
              aria-label="Reset simulation"
              title="Reset simulation & clear run history"
            >
              <RotateCcw size={14} aria-hidden="true" /> Reset
            </button>
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            data-testid="theme-toggle"
          >
            {theme === 'dark' ? (
              <Sun size={18} aria-hidden="true" />
            ) : (
              <Moon size={18} aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {error && (
        <div className="app-alert-bar" role="alert">
          <div className="app-alert-bar__content">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{error}</span>
          </div>
          <div className="app-alert-bar__actions">
            {mode === 'live' && (
              <button type="button" className="btn btn--sm" onClick={switchToMockMode}>
                Switch to Mock API
              </button>
            )}
            <button type="button" className="btn btn--sm" onClick={clearError}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {simUnavailable && mode === 'live' && !error && (
        <div className="app-alert-bar app-alert-bar--info" role="status">
          <div className="app-alert-bar__content">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>
              Simulator control endpoint unreachable (live telemetry display still active).
            </span>
          </div>
        </div>
      )}

      {replayAsOf !== null && (
        <div
          className="app-alert-bar app-alert-bar--warning"
          role="region"
          aria-label="Replay mode active"
          data-testid="replay-banner"
        >
          <div className="app-alert-bar__content">
            <Clock size={16} aria-hidden="true" />
            <span>
              <strong>Replay mode:</strong> showing historical snapshot as of{' '}
              <span className="tabular">{formatUtcTimestamp(replayAsOf)}</span> across all panels.
            </span>
          </div>
          <div className="app-alert-bar__actions">
            <NavLink to="/history" className="btn btn--sm">
              Adjust time
            </NavLink>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => setReplayAsOf(null)}
              data-testid="exit-replay-btn"
            >
              Return to live
            </button>
          </div>
        </div>
      )}

      <main className="main-content">{children}</main>

      <ExplainDrawer />
    </div>
  );
}

import { Clock, Info, X } from 'lucide-react';
import { useEffect } from 'react';
import { useExplain } from '../context/ExplainContext';
import { useTwin } from '../context/TwinContext';
import { formatUtcTimestamp } from '../utils/format';

/**
 * "Explain this number" drawer (W8): renders formula, inputs, thresholds,
 * and sources with `verified` vs `ours` badges.
 */
export function ExplainDrawer() {
  const { metricId, entry, loading, error, closeExplain } = useExplain();
  const { replayAsOf } = useTwin();

  useEffect(() => {
    if (metricId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeExplain();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeExplain, metricId]);

  if (metricId === null) return null;

  const isForecast = metricId.startsWith('forecast.');

  return (
    <div className="drawer-backdrop" role="presentation" onClick={closeExplain}>
      <aside
        className="explain-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Explain metric"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="explain-drawer__header">
          <div>
            <p className="eyebrow">Explain this number</p>
            <h2 className="explain-drawer__title">{entry?.label ?? metricId}</h2>
            <code className="explain-drawer__id">{metricId}</code>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={closeExplain}
            aria-label="Close explain drawer"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="explain-drawer__body">
          {replayAsOf !== null && (
            <div className="banner-inline banner-inline--info">
              <Clock size={14} aria-hidden="true" />
              <div className="banner-inline__body tabular">
                Explaining snapshot as of {formatUtcTimestamp(replayAsOf)}
              </div>
            </div>
          )}

          {loading && <p className="muted">Loading explanation…</p>}
          {error && <p className="error-text">{error}</p>}

          {entry && !loading && (
            <>
              <div className="explain-section">
                <span className="explain-section__label">Current value</span>
                <div className="explain-value" data-testid="explain-value">
                  {typeof entry.value === 'number' ? entry.value.toLocaleString() : entry.value}
                  {entry.unit ? <span className="unit"> {entry.unit}</span> : null}
                </div>
              </div>

              <div className="explain-section">
                <span className="explain-section__label">Formula</span>
                <pre className="explain-formula" data-testid="explain-formula">
                  {entry.formula}
                </pre>
              </div>

              {isForecast && (
                <div className="banner-inline banner-inline--info">
                  <Info size={14} aria-hidden="true" />
                  <div className="banner-inline__body">
                    Projection under stated assumptions (recent trailing window / constant rate).
                  </div>
                </div>
              )}

              <div className="explain-section">
                <span className="explain-section__label">Inputs</span>
                <dl className="kv-list" data-testid="explain-inputs">
                  {Object.entries(entry.inputs).map(([k, v]) => (
                    <div key={k} className="kv-row">
                      <dt>{k}</dt>
                      <dd className="tabular">{String(v)}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              {entry.thresholds && Object.keys(entry.thresholds).length > 0 && (
                <div className="explain-section">
                  <span className="explain-section__label">Thresholds</span>
                  <dl className="kv-list" data-testid="explain-thresholds">
                    {Object.entries(entry.thresholds).map(([k, v]) => (
                      <div key={k} className="kv-row">
                        <dt>{k}</dt>
                        <dd className="tabular">{String(v)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              <div className="explain-section">
                <span className="explain-section__label">Sources</span>
                <ul className="source-list" data-testid="explain-sources">
                  {entry.sources.map((src, i) => (
                    <li key={`${src.ref}-${i}`} className="source-item">
                      <span
                        className={`badge badge--${src.tag === 'verified' ? 'good' : 'info'}`}
                        title={
                          src.tag === 'verified'
                            ? 'Verified against published standard or reference in physics-spec.md'
                            : 'Engineering assumption / adaptation (ours), documented in spec or ADR'
                        }
                      >
                        {src.tag}
                      </span>
                      <span>{src.ref}</span>
                    </li>
                  ))}
                </ul>
                <p className="muted">
                  <code>verified</code> = standard / published ref · <code>ours</code> = documented
                  engineering assumption
                </p>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

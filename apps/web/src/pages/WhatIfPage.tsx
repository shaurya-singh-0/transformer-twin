import type { WhatIfResult } from '@twin/shared';
import { AlertTriangle, Flame, Gauge, Info, Sliders, Timer } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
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
import { ExplainTrigger } from '../components/ExplainTrigger';
import { useTwin } from '../context/TwinContext';
import { formatNumber } from '../utils/format';

const DURATION_OPTIONS = [
  { label: '1 h (60 min)', value: 60 },
  { label: '4 h (240 min)', value: 240 },
  { label: '8 h (480 min)', value: 480 },
  { label: '20 h (1200 min)', value: 1200 },
] as const;

export function WhatIfPage() {
  const { client, assetId, assetConfig, activeTick } = useTwin();

  const [loadK, setLoadK] = useState<number>(1.0);
  const [ambientC, setAmbientC] = useState<number>(25);
  const [durationMin, setDurationMin] = useState<number>(240);
  const [result, setResult] = useState<WhatIfResult | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const runSimulation = useCallback(
    async (nextLoadK: number, nextAmbientC: number, nextDurationMin: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await client.runWhatIf(assetId, {
          loadK: nextLoadK,
          ambientC: nextAmbientC,
          durationMin: nextDurationMin,
        });
        setResult(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'What-if simulation failed');
      } finally {
        setLoading(false);
      }
    },
    [assetId, client],
  );

  useEffect(() => {
    const handle = setTimeout(() => {
      void runSimulation(loadK, ambientC, durationMin);
    }, 100);
    return () => clearTimeout(handle);
  }, [ambientC, durationMin, loadK, runSimulation]);

  const currentFaa = activeTick?.output.aging.faa ?? null;
  const currentRul = activeTick?.output.aging.rulHours ?? null;

  const steadyHotSpot = result?.steady.hotSpotC ?? null;
  const steadyTone =
    steadyHotSpot === null
      ? 'neutral'
      : steadyHotSpot >= 140
        ? 'critical'
        : steadyHotSpot >= 120
          ? 'warning'
          : steadyHotSpot >= 110
            ? 'info'
            : 'good';

  const applySpecPreset = () => {
    setLoadK(1.2);
    setAmbientC(30);
    setDurationMin(1200);
  };

  const applyCurrentReading = () => {
    if (!activeTick) return;
    setLoadK(Number(activeTick.reading.loadK.toFixed(2)));
    setAmbientC(Math.round(activeTick.reading.ambientC));
  };

  return (
    <div className="page-stack">
      <div className="page-head">
        <div>
          <h1 className="page-title">What-If Thermal &amp; Aging Simulator</h1>
          <p className="page-subtitle">
            Project virtual hot-spot, aging speed, loading headroom, and remaining life under
            assumed load &amp; ambient conditions (spec section 8)
          </p>
        </div>

        <div className="btn-group">
          <button
            type="button"
            className="btn btn--sm"
            onClick={applySpecPreset}
            data-testid="whatif-preset-at7"
          >
            Spec 9.2 preset (K=1.2, 30 °C, 20 h)
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={!activeTick}
            onClick={applyCurrentReading}
          >
            Match current load
          </button>
        </div>
      </div>

      {/* Controls Card */}
      <section className="card" aria-labelledby="whatif-controls-heading">
        <div className="card__header">
          <div>
            <h2 id="whatif-controls-heading" className="card__title">
              <Sliders size={16} aria-hidden="true" /> Scenario Inputs
            </h2>
            <p className="card__subtitle">
              Adjust constant load factor (K), ambient temperature, and horizon
            </p>
          </div>
          {loading && <span className="badge badge--info">Computing…</span>}
        </div>

        <div className="whatif-controls-grid">
          <div className="slider-field">
            <div className="slider-field__top">
              <label htmlFor="whatif-load-slider">Load factor K (per-unit of rated)</label>
              <strong className="tabular" data-testid="whatif-load-value">
                {loadK.toFixed(2)} pu ({Math.round(loadK * 100)}%)
              </strong>
            </div>
            <input
              id="whatif-load-slider"
              type="range"
              min={0.2}
              max={1.8}
              step={0.05}
              value={loadK}
              aria-label="What-if load factor K"
              data-testid="whatif-load-slider"
              onChange={(e) => setLoadK(Number(e.target.value))}
            />
            <div className="slider-ticks">
              <span>0.20 pu</span>
              <span>1.00 pu (rated)</span>
              <span>1.80 pu</span>
            </div>
          </div>

          <div className="slider-field">
            <div className="slider-field__top">
              <label htmlFor="whatif-ambient-slider">Ambient temperature (°C)</label>
              <strong className="tabular" data-testid="whatif-ambient-value">
                {ambientC.toFixed(0)} °C
              </strong>
            </div>
            <input
              id="whatif-ambient-slider"
              type="range"
              min={-10}
              max={50}
              step={1}
              value={ambientC}
              aria-label="What-if ambient temperature"
              data-testid="whatif-ambient-slider"
              onChange={(e) => setAmbientC(Number(e.target.value))}
            />
            <div className="slider-ticks">
              <span>-10 °C</span>
              <span>20 °C</span>
              <span>50 °C</span>
            </div>
          </div>

          <div className="slider-field">
            <div className="slider-field__top">
              <label htmlFor="whatif-duration-select">Horizon duration</label>
              <strong className="tabular">{durationMin} min</strong>
            </div>
            <select
              id="whatif-duration-select"
              aria-label="What-if horizon duration"
              data-testid="whatif-duration-select"
              value={durationMin}
              onChange={(e) => setDurationMin(Number(e.target.value))}
            >
              {DURATION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="muted">Thermal model sub-steps internally at ≤ 1 min</span>
          </div>
        </div>
      </section>

      {error && (
        <div className="banner-inline banner-inline--critical" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div className="banner-inline__body">{error}</div>
        </div>
      )}

      {/* Results KPI Grid */}
      <section className="whatif-kpi-grid" aria-label="What-if projection results">
        <article className={`card kpi-card kpi-card--${steadyTone}`}>
          <span className="kpi-card__label">
            <Flame size={15} aria-hidden="true" /> Steady-state hot-spot
          </span>
          <div className="kpi-card__value">
            <ExplainTrigger metricId="thermal.hotSpotC" label="Hot-spot thermal limit">
              <span className="tabular" data-testid="whatif-steady-hotspot">
                {result ? `${formatNumber(result.steady.hotSpotC, 1)} °C` : '—'}
              </span>
            </ExplainTrigger>
          </div>
          <span className="muted tabular">
            Steady top-oil: {result ? `${formatNumber(result.steady.topOilC, 1)} °C` : '—'}
          </span>
        </article>

        <article className="card kpi-card">
          <span className="kpi-card__label">
            <Timer size={15} aria-hidden="true" /> Projected aging speed (F_AA)
          </span>
          <div className="kpi-card__value">
            <ExplainTrigger metricId="aging.faa" label="Aging acceleration factor">
              <span className="tabular" data-testid="whatif-steady-faa">
                {result ? `${formatNumber(result.steady.faa, 2)}×` : '—'}
              </span>
            </ExplainTrigger>
          </div>
          <span className="muted tabular">
            Current live F_AA: {currentFaa !== null ? `${formatNumber(currentFaa, 2)}×` : '—'}
          </span>
        </article>

        <article className="card kpi-card">
          <span className="kpi-card__label">
            <Gauge size={15} aria-hidden="true" /> Loading headroom (≤ 120 °C)
          </span>
          <div className="kpi-card__value">
            <span className="tabular" data-testid="whatif-headroom">
              {result
                ? result.headroomLoadK !== null
                  ? `${formatNumber(result.headroomLoadK, 2)} pu`
                  : 'Not available'
                : '—'}
            </span>
          </div>
          <span className="muted">
            {result?.headroomLoadK === null
              ? 'Even K = 0 exceeds 120 °C at this ambient'
              : `Max K at ${ambientC} °C keeping θ_h,ult ≤ 120 °C`}
          </span>
        </article>

        <article className="card kpi-card">
          <span className="kpi-card__label">Remaining life at scenario rate</span>
          <div className="kpi-card__value">
            <ExplainTrigger metricId="forecast.rulHoursProjected" label="Projected remaining life">
              <span className="tabular" data-testid="whatif-rul">
                {result && result.rulHoursAtRate !== null
                  ? `${Math.round(result.rulHoursAtRate).toLocaleString()} h`
                  : 'Not available'}
              </span>
            </ExplainTrigger>
          </div>
          <span className="muted tabular">
            {result?.rulHoursAtRate !== null && result?.rulHoursAtRate !== undefined
              ? `~${formatNumber(result.rulHoursAtRate / 8760, 1)} yr (current: ${currentRul !== null ? `${Math.round(currentRul).toLocaleString()} h` : '—'})`
              : 'Requires positive aging rate'}
          </span>
        </article>
      </section>

      {/* Trace Chart + Assumptions */}
      <div className="overview-grid">
        <section className="card" aria-labelledby="whatif-chart-heading">
          <div className="card__header">
            <div>
              <h2 id="whatif-chart-heading" className="card__title">
                Projected Hot-Spot &amp; Top-Oil Trace
              </h2>
              <p className="card__subtitle">
                Transient response from current twin state over {durationMin} min at K ={' '}
                {loadK.toFixed(2)}, ambient = {ambientC} °C
              </p>
            </div>
          </div>

          {!result || result.trace.length === 0 ? (
            <div className="empty-state">Adjust sliders above to project thermal trajectory.</div>
          ) : (
            <div className="chart-box" aria-label="What-if projected temperature chart">
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={result.trace} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                  <XAxis
                    dataKey="tMin"
                    stroke="var(--text-muted)"
                    tick={{ fontSize: 11 }}
                    unit=" m"
                    minTickGap={24}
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
                    y={110}
                    stroke="var(--tone-info)"
                    strokeDasharray="4 4"
                    label={{
                      value: '110 °C TUP',
                      position: 'insideTopRight',
                      fill: 'var(--tone-info)',
                      fontSize: 10,
                    }}
                  />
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
                  <Line
                    type="monotone"
                    dataKey="hotSpotC"
                    name="Projected hot-spot (°C)"
                    stroke="var(--series-hotspot)"
                    strokeWidth={2.5}
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="topOilC"
                    name="Projected top-oil (°C)"
                    stroke="var(--series-topoil-model)"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section
          className="card"
          aria-labelledby="whatif-assumptions-heading"
          data-testid="whatif-assumptions"
        >
          <div className="card__header">
            <div>
              <h2 id="whatif-assumptions-heading" className="card__title">
                <Info size={16} aria-hidden="true" /> Stated Projection Assumptions
              </h2>
              <p className="card__subtitle">Required disclosure (physics-spec.md section 8)</p>
            </div>
            <span className="badge badge--info" title="Forecast wrapper derived by us">
              ours
            </span>
          </div>

          <ul className="assumptions-list">
            <li>
              <strong>Constant forcing:</strong> load held at{' '}
              <span className="tabular">{loadK.toFixed(2)} pu</span> and ambient held at{' '}
              <span className="tabular">{ambientC} °C</span> for{' '}
              <span className="tabular">{durationMin} min</span>.
            </li>
            <li>
              <strong>Initial thermal &amp; life state:</strong> rolled forward from the latest twin
              snapshot (not reset to ambient).
            </li>
            <li>
              <strong>Asset thermal &amp; aging basis:</strong> {assetConfig?.paperType ?? 'TUP'}{' '}
              paper (110 °C reference, 273/383 formula), {assetConfig?.cooling ?? 'ONAF'} cooling,{' '}
              {assetConfig?.installation ?? 'outdoor'} (0 K surcharge).
            </li>
            <li>
              <strong>Headroom criterion:</strong> largest load K keeping steady-state and transient
              hot-spot ≤ 120 °C normal cyclic limit (bisection over [0, 2.0] pu).
            </li>
            <li>
              <strong>Remaining useful life:</strong> assumes the scenario steady-state aging rate{' '}
              <em>F_AA</em> persists continuously until 100% insulation life is consumed (180,000 h
              nominal reference).
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}

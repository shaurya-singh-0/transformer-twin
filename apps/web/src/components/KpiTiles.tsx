import type { Tick } from '@twin/shared';
import { Activity, Flame, Gauge, Thermometer, Zap } from 'lucide-react';
import { findFlagTooltip, formatNumber, getDgaStatusMeta } from '../utils/format';
import { ExplainTrigger } from './ExplainTrigger';

interface KpiTilesProps {
  tick: Tick | null;
}

export function KpiTiles({ tick }: KpiTilesProps) {
  const reading = tick?.reading ?? null;
  const output = tick?.output ?? null;
  const flags = output?.flags ?? [];

  const topOilMeasured = reading?.topOilC ?? null;
  const topOilModel = output?.thermal.topOilModelC ?? null;
  const residual = output?.thermal.topOilResidualC ?? null;
  const hotSpot = output?.thermal.hotSpotC ?? null;
  const faa = output?.aging.faa ?? null;
  const lolPct = output?.aging.lolPct ?? null;
  const rulHours = output?.aging.rulHours ?? null;
  const pdQPc = output?.pd.qPc ?? null;
  const pdRatio = output?.pd.baselineRatio ?? null;
  const dgaMeta = getDgaStatusMeta(output?.dga.overallStatus);

  const topOilTone = residual !== null && Math.abs(residual) >= 8 ? 'warning' : 'neutral';
  const hotSpotTone =
    hotSpot === null
      ? 'neutral'
      : hotSpot >= 140
        ? 'critical'
        : hotSpot >= 120
          ? 'warning'
          : hotSpot >= 110
            ? 'info'
            : 'good';

  const topOilDropoutHint = findFlagTooltip(
    flags,
    ['topOilC', 'dropout'],
    'Top-oil sensor reading not available for this tick',
  );
  const pdUnavailableHint = findFlagTooltip(
    flags,
    ['pd'],
    'Partial discharge sample not available for this tick',
  );
  const dgaUnavailableHint = findFlagTooltip(
    flags,
    ['dga'],
    'DGA table/status not available for this configuration or sample',
  );

  return (
    <section className="kpi-grid" aria-label="Key transformer telemetry">
      {/* Virtual Hot-Spot (always modelled, never sensed) */}
      <article className={`card kpi-card kpi-card--${hotSpotTone}`}>
        <div className="kpi-card__top">
          <span className="kpi-card__label">
            <Flame size={15} aria-hidden="true" />
            Hot-spot temperature
          </span>
          <span
            className="badge badge--info"
            title="Virtual sensing: computed from top-oil + load per IEC 60076-7 (never directly measured)"
          >
            VIRTUAL
          </span>
        </div>
        <div className="kpi-card__value">
          <ExplainTrigger metricId="thermal.hotSpotC" label="Virtual hot-spot temperature">
            <span className="tabular" data-testid="kpi-hotspot">
              {hotSpot !== null ? `${formatNumber(hotSpot, 1)} °C` : 'Not available'}
            </span>
          </ExplainTrigger>
        </div>
        <div className="kpi-card__meta">
          <ExplainTrigger metricId="aging.faa" label="Aging acceleration factor">
            <span className="tabular">
              F_AA: {faa !== null ? `${formatNumber(faa, 2)}×` : 'Not available'}
            </span>
          </ExplainTrigger>
          <ExplainTrigger metricId="aging.rulHours" label="Remaining useful life">
            <span className="tabular">
              RUL:{' '}
              {rulHours !== null ? `${Math.round(rulHours).toLocaleString()} h` : 'Not available'}
            </span>
          </ExplainTrigger>
          <ExplainTrigger metricId="aging.lolPct" label="Loss of life">
            <span className="tabular">
              LOL: {lolPct !== null ? `${formatNumber(lolPct, 3)}%` : 'Not available'}
            </span>
          </ExplainTrigger>
        </div>
      </article>

      {/* Top-oil measured + modelled + residual */}
      <article className={`card kpi-card kpi-card--${topOilTone}`}>
        <div className="kpi-card__top">
          <span className="kpi-card__label">
            <Thermometer size={15} aria-hidden="true" />
            Top-oil temperature
          </span>
          <span className="badge badge--neutral">SENSED + MODEL</span>
        </div>
        <div className="kpi-card__value">
          {topOilMeasured !== null ? (
            <span className="tabular" data-testid="kpi-topoil">
              {formatNumber(topOilMeasured, 1)} °C
            </span>
          ) : (
            <span className="unavailable-value" title={topOilDropoutHint} data-testid="kpi-topoil">
              Not available
            </span>
          )}
        </div>
        <div className="kpi-card__meta">
          <ExplainTrigger metricId="thermal.topOilModelC" label="Modelled top-oil temperature">
            <span className="tabular">
              Model: {topOilModel !== null ? `${formatNumber(topOilModel, 1)} °C` : 'Not available'}
            </span>
          </ExplainTrigger>
          <ExplainTrigger metricId="thermal.topOilResidualC" label="Top-oil residual">
            <span
              className="tabular"
              title={residual === null ? topOilDropoutHint : 'Measured minus modelled top-oil'}
            >
              Residual:{' '}
              {residual !== null
                ? `${residual >= 0 ? '+' : ''}${formatNumber(residual, 1)} K`
                : 'Not available'}
            </span>
          </ExplainTrigger>
        </div>
      </article>

      {/* Load & Ambient */}
      <article className="card kpi-card">
        <div className="kpi-card__top">
          <span className="kpi-card__label">
            <Gauge size={15} aria-hidden="true" />
            Load & ambient
          </span>
          <span className="badge badge--neutral">INPUT</span>
        </div>
        <div className="kpi-card__value">
          <span className="tabular" data-testid="kpi-load">
            {reading ? `${formatNumber(reading.loadK, 2)} pu` : 'Not available'}
          </span>
        </div>
        <div className="kpi-card__meta">
          <span className="tabular">
            Ambient: {reading ? `${formatNumber(reading.ambientC, 1)} °C` : 'Not available'}
          </span>
          <span className="muted">Rated K = 1.00</span>
        </div>
      </article>

      {/* Partial Discharge */}
      <article className="card kpi-card">
        <div className="kpi-card__top">
          <span className="kpi-card__label">
            <Zap size={15} aria-hidden="true" />
            Partial discharge
          </span>
          <span
            className="badge badge--neutral"
            title="No fixed pC in-service limit per physics-spec.md 5.2; tracked against unit baseline"
          >
            BASELINE RATIO
          </span>
        </div>
        <div className="kpi-card__value">
          <ExplainTrigger metricId="pd.qPc" label="Partial discharge charge">
            {pdQPc !== null ? (
              <span className="tabular" data-testid="kpi-pd">
                {Math.round(pdQPc).toLocaleString()} pC
              </span>
            ) : (
              <span className="unavailable-value" title={pdUnavailableHint} data-testid="kpi-pd">
                Not available
              </span>
            )}
          </ExplainTrigger>
        </div>
        <div className="kpi-card__meta">
          <ExplainTrigger metricId="pd.baselineRatio" label="PD baseline ratio">
            <span className="tabular" title={pdRatio === null ? pdUnavailableHint : undefined}>
              Ratio: {pdRatio !== null ? `${formatNumber(pdRatio, 2)}× base` : 'Not available'}
            </span>
          </ExplainTrigger>
          <span className="muted">No fixed pC limit</span>
        </div>
      </article>

      {/* DGA summary tile */}
      <article className={`card kpi-card kpi-card--${dgaMeta.tone}`}>
        <div className="kpi-card__top">
          <span className="kpi-card__label">
            <Activity size={15} aria-hidden="true" />
            DGA diagnostics
          </span>
          <ExplainTrigger metricId="dga.overallStatus" label="Overall DGA status">
            <span
              className={`badge badge--${dgaMeta.tone}`}
              title={output?.dga.overallStatus === null ? dgaUnavailableHint : dgaMeta.label}
              data-testid="kpi-dga-status"
            >
              {dgaMeta.shortLabel}
            </span>
          </ExplainTrigger>
        </div>
        <div className="kpi-card__value">
          <ExplainTrigger metricId="dga.tdcg" label="Total dissolved combustible gas">
            <span className="tabular">
              {output?.dga.tdcg !== null && output?.dga.tdcg !== undefined
                ? `${formatNumber(output.dga.tdcg, 0)} ppm`
                : 'Not available'}
            </span>
          </ExplainTrigger>
        </div>
        <div className="kpi-card__meta">
          <ExplainTrigger metricId="dga.duval" label="Duval Triangle 1 zone">
            <span>Duval: {output?.dga.duval ?? 'Normal / N/A'}</span>
          </ExplainTrigger>
          <ExplainTrigger metricId="dga.iec" label="IEC 60599 ratio cases">
            <span>
              IEC:{' '}
              {output && output.dga.iecCases.length > 0 ? output.dga.iecCases.join(', ') : 'None'}
            </span>
          </ExplainTrigger>
        </div>
      </article>
    </section>
  );
}

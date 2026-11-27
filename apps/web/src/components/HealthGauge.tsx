import type { MetricId, TwinOutput } from '@twin/shared';
import { AlertTriangle, Info } from 'lucide-react';
import { formatNumber, HEALTH_BAND_META } from '../utils/format';
import { ExplainTrigger } from './ExplainTrigger';

interface HealthGaugeProps {
  output: TwinOutput | null;
}

const SUB_SCORES: ReadonlyArray<{
  key: keyof TwinOutput['health']['sub'];
  label: string;
  weight: string;
  metricId: MetricId;
}> = [
  { key: 'gas', label: 'Gas (DGA)', weight: '40%', metricId: 'health.sub.gas' },
  { key: 'thermal', label: 'Thermal', weight: '20%', metricId: 'health.sub.thermal' },
  { key: 'life', label: 'Insulation life', weight: '20%', metricId: 'health.sub.life' },
  { key: 'pd', label: 'Partial discharge', weight: '20%', metricId: 'health.sub.pd' },
];

export function HealthGauge({ output }: HealthGaugeProps) {
  const health = output?.health ?? null;
  const score = health?.score ?? null;
  const bandMeta = health ? HEALTH_BAND_META[health.band] : null;
  const cap = health?.cap ?? null;
  const trend = output?.forecast?.healthTrend ?? null;
  const flags = output?.flags ?? [];

  // Semi-circular SVG arc geometry
  const radius = 72;
  const circumference = Math.PI * radius;
  const clampedScore = score !== null ? Math.min(100, Math.max(0, score)) : 0;
  const dashOffset = circumference * (1 - clampedScore / 100);

  return (
    <section className="card health-card" aria-labelledby="health-heading">
      <div className="card__header">
        <div>
          <h2 id="health-heading" className="card__title">
            Composite Health Index
          </h2>
          <p className="card__subtitle">Weighted sub-scores + hard safety cap (spec 6.1, 6.3)</p>
        </div>
        {bandMeta && (
          <span className={`badge badge--${bandMeta.tone}`} data-testid="health-band">
            {bandMeta.label} ({bandMeta.range})
          </span>
        )}
      </div>

      <div className="health-layout">
        <div className="gauge-wrap">
          <svg
            viewBox="0 0 180 110"
            className="gauge-svg"
            role="img"
            aria-label={
              score !== null
                ? `Health score ${formatNumber(score, 1)} out of 100`
                : 'Health score not available'
            }
          >
            <path
              d="M 18 96 A 72 72 0 0 1 162 96"
              fill="none"
              className="gauge-track"
              strokeWidth="14"
              strokeLinecap="round"
            />
            {score !== null && (
              <path
                d="M 18 96 A 72 72 0 0 1 162 96"
                fill="none"
                className={`gauge-arc gauge-arc--${bandMeta?.tone ?? 'neutral'}`}
                strokeWidth="14"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            )}
          </svg>
          <div className="gauge-center">
            <ExplainTrigger metricId="health.score" label="Health Index score">
              <span className="gauge-score tabular" data-testid="health-score">
                {score !== null ? formatNumber(score, 1) : 'Not available'}
              </span>
            </ExplainTrigger>
            <span className="gauge-max">/ 100</span>
          </div>
          {trend && (
            <div className="trend-chip">
              <ExplainTrigger metricId="forecast.healthTrend" label="Health trend forecast">
                <span className="tabular">
                  24h proj: {formatNumber(trend.projectedIn24h, 1)} ({trend.label})
                </span>
              </ExplainTrigger>
            </div>
          )}
        </div>

        <div className="subscores">
          {SUB_SCORES.map((sub) => {
            const val = health ? health.sub[sub.key] : null;
            const tone =
              val === null ? 'neutral' : val >= 70 ? 'good' : val >= 50 ? 'warning' : 'critical';
            return (
              <div key={sub.key} className="subscore-row">
                <div className="subscore-row__top">
                  <span className="subscore-row__label">
                    {sub.label} <span className="muted">({sub.weight})</span>
                  </span>
                  <ExplainTrigger metricId={sub.metricId} label={`${sub.label} sub-score`}>
                    <span className="tabular">
                      {val !== null ? formatNumber(val, 0) : 'Not available'}
                    </span>
                  </ExplainTrigger>
                </div>
                <div className="progress-track" aria-hidden="true">
                  <div
                    className={`progress-fill progress-fill--${tone}`}
                    style={{ width: `${val !== null ? Math.min(100, Math.max(0, val)) : 0}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {cap && (
        <div
          className="banner-inline banner-inline--critical"
          role="alert"
          data-testid="health-cap-warning"
        >
          <AlertTriangle size={16} aria-hidden="true" />
          <div className="banner-inline__body">
            <strong>Override cap active (≤ {cap.value}):</strong> {cap.reason}
          </div>
          <ExplainTrigger metricId="health.cap" label="Health override cap">
            <span className="tabular">Cap {cap.value}</span>
          </ExplainTrigger>
        </div>
      )}

      {flags.length > 0 && (
        <div className="banner-inline banner-inline--info" data-testid="data-flags">
          <Info size={16} aria-hidden="true" />
          <div className="banner-inline__body">
            <strong>Data / parameter notes:</strong> {flags.join(' · ')}
          </div>
        </div>
      )}
    </section>
  );
}

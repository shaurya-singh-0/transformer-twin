import { GAS_KEYS, type GasKey, type MetricId, type TwinOutput } from '@twin/shared';
import { findFlagTooltip, formatNumber, getDgaStatusMeta } from '../utils/format';
import { ExplainTrigger } from './ExplainTrigger';

interface GasBarsProps {
  output: TwinOutput | null;
}

const GAS_SCALE_MAX: Record<GasKey, number> = {
  H2: 500,
  CH4: 250,
  C2H6: 150,
  C2H4: 250,
  C2H2: 50,
  CO: 1000,
  CO2: 10000,
};

export function GasBars({ output }: GasBarsProps) {
  const perGas = output?.dga.perGas ?? {};
  const flags = output?.flags ?? [];

  return (
    <section className="card" aria-labelledby="gas-bars-heading">
      <div className="card__header">
        <div>
          <h2 id="gas-bars-heading" className="card__title">
            Dissolved gases (IEEE C57.104-2019)
          </h2>
          <p className="card__subtitle">
            O₂/N₂ ≤ 0.2, unknown age · Status 1 normal, 2 caution, 3 action
          </p>
        </div>
      </div>

      <div className="gas-list">
        {GAS_KEYS.map((gas) => {
          const entry = perGas[gas];
          const ppm = entry?.ppm ?? null;
          const status = entry?.status ?? null;
          const rate = entry?.ratePerYear ?? null;
          const meta = getDgaStatusMeta(status);
          const maxScale = GAS_SCALE_MAX[gas];
          const pct = ppm !== null ? Math.min(100, Math.max(2, (ppm / maxScale) * 100)) : 0;
          const unavailableHint = findFlagTooltip(
            flags,
            [`dga.${gas}`, 'dga.table'],
            `${gas} status not available (blank spec cell or missing sample)`,
          );
          const metricId = `dga.gas.${gas}` as MetricId;

          return (
            <div key={gas} className="gas-row" data-testid={`gas-row-${gas}`}>
              <div className="gas-row__head">
                <div className="gas-row__id">
                  <strong className="gas-name">{gas}</strong>
                  <span
                    className={`badge badge--${meta.tone}`}
                    title={status === null ? unavailableHint : meta.label}
                  >
                    {meta.shortLabel}
                  </span>
                </div>

                <div className="gas-row__nums">
                  <ExplainTrigger metricId={metricId} label={`${gas} concentration`}>
                    <span className="tabular">
                      {ppm !== null ? `${formatNumber(ppm, 1)} ppm` : 'Not available'}
                    </span>
                  </ExplainTrigger>
                  <span className="muted tabular gas-rate">
                    {rate !== null
                      ? `${rate >= 0 ? '+' : ''}${formatNumber(rate, 0)} ppm/yr`
                      : 'rate N/A'}
                  </span>
                </div>
              </div>

              <div className="progress-track progress-track--thin" aria-hidden="true">
                <div
                  className={`progress-fill progress-fill--${meta.tone}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

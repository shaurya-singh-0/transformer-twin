import { GAS_KEYS, type HistoryPoint, type MetricId } from '@twin/shared';
import { FlaskConical, Info } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { DuvalTriangleSvg, type DuvalPointInput } from '../components/DuvalTriangleSvg';
import { ExplainTrigger } from '../components/ExplainTrigger';
import { useTwin } from '../context/TwinContext';
import { computeIecRatios, getGasThresholds, IEC_60599_TABLE_ROWS } from '../utils/dga';
import { findFlagTooltip, formatNumber, getDgaStatusMeta } from '../utils/format';

export function GasPage() {
  const { client, assetId, assetConfig, activeTick } = useTwin();
  const [trailPoints, setTrailPoints] = useState<HistoryPoint[]>([]);

  const output = activeTick?.output ?? null;
  const activeTs = output?.ts ?? null;

  // Fetch recent history points up to the active tick (supports both live & replay modes).
  useEffect(() => {
    if (!activeTs) {
      setTrailPoints([]);
      return;
    }
    let active = true;
    const toIso = activeTs;
    const fromIso = new Date(Date.parse(toIso) - 8 * 3_600_000).toISOString();
    client
      .getHistory(assetId, { from: fromIso, to: toIso, points: 36 })
      .then((res) => {
        if (active) setTrailPoints(res.points);
      })
      .catch(() => {
        if (active) setTrailPoints([]);
      });
    return () => {
      active = false;
    };
  }, [activeTs, assetId, client]);

  const dga = output?.dga ?? null;
  const overallMeta = getDgaStatusMeta(dga?.overallStatus);
  const flags = output?.flags ?? [];

  const duvalTrail = useMemo<DuvalPointInput[]>(() => {
    const recent = trailPoints.slice(-24).map((pt) => ({
      ts: pt.ts,
      ch4: pt.gas.CH4 ?? null,
      c2h4: pt.gas.C2H4 ?? null,
      c2h2: pt.gas.C2H2 ?? null,
    }));
    return recent;
  }, [trailPoints]);

  const currentDuvalInput = useMemo<DuvalPointInput | null>(() => {
    if (!dga) return null;
    return {
      ts: output?.ts,
      ch4: dga.perGas.CH4?.ppm ?? null,
      c2h4: dga.perGas.C2H4?.ppm ?? null,
      c2h2: dga.perGas.C2H2?.ppm ?? null,
    };
  }, [dga, output?.ts]);

  const ratios = useMemo(() => {
    if (!dga) return null;
    return computeIecRatios({
      H2: dga.perGas.H2?.ppm ?? null,
      CH4: dga.perGas.CH4?.ppm ?? null,
      C2H6: dga.perGas.C2H6?.ppm ?? null,
      C2H4: dga.perGas.C2H4?.ppm ?? null,
      C2H2: dga.perGas.C2H2?.ppm ?? null,
      CO: dga.perGas.CO?.ppm ?? null,
      CO2: dga.perGas.CO2?.ppm ?? null,
    });
  }, [dga]);

  const ttlMap = output?.forecast?.gasTimeToLimit ?? {};

  return (
    <div className="page-stack">
      <div className="page-head">
        <div>
          <h1 className="page-title">Gas Analysis &amp; Duval Triangle</h1>
          <p className="page-subtitle">
            IEEE C57.104-2019 status &amp; gassing rates, Duval Triangle 1 trajectory, and IEC 60599
            ratios
          </p>
        </div>
        <span className="badge badge--neutral">
          Basis: {assetConfig?.o2n2Basis === 'gt_0.2' ? 'O₂/N₂ > 0.2' : 'O₂/N₂ ≤ 0.2'},{' '}
          {assetConfig?.ageClass ?? 'unknown'} age
        </span>
      </div>

      {/* Summary KPI strip */}
      <section className="gas-summary-grid" aria-label="DGA diagnostic summary">
        <article className={`card kpi-card kpi-card--${overallMeta.tone}`}>
          <span className="kpi-card__label">Overall C57.104 status</span>
          <div className="kpi-card__value">
            <ExplainTrigger metricId="dga.overallStatus" label="Overall DGA status">
              <span className={`badge badge--${overallMeta.tone}`} data-testid="gas-overall-status">
                {overallMeta.label}
              </span>
            </ExplainTrigger>
          </div>
          <span className="muted">Worst gas sets overall status</span>
        </article>

        <article className="card kpi-card">
          <span className="kpi-card__label">Total dissolved combustible gas</span>
          <div className="kpi-card__value">
            <ExplainTrigger metricId="dga.tdcg" label="Total dissolved combustible gas">
              <span className="tabular" data-testid="gas-tdcg">
                {dga?.tdcg !== null && dga?.tdcg !== undefined
                  ? `${formatNumber(dga.tdcg, 1)} ppm`
                  : 'Not available'}
              </span>
            </ExplainTrigger>
          </div>
          <span className="muted">Sum of H₂, CH₄, C₂H₆, C₂H₄, C₂H₂, CO</span>
        </article>

        <article className="card kpi-card">
          <span className="kpi-card__label">Duval Triangle 1 zone</span>
          <div className="kpi-card__value">
            <ExplainTrigger metricId="dga.duval" label="Duval Triangle 1 zone">
              <span className="tabular" data-testid="gas-duval-zone">
                {dga?.duval ?? (dga?.overallStatus === 1 ? 'Normal (N/A)' : 'Not available')}
              </span>
            </ExplainTrigger>
          </div>
          <span className="muted">Mineral oil, above-normal gating</span>
        </article>

        <article className="card kpi-card">
          <span className="kpi-card__label">IEC 60599 ratio cases</span>
          <div className="kpi-card__value">
            <ExplainTrigger metricId="dga.iec" label="IEC 60599 ratio cases">
              <span className="tabular" data-testid="gas-iec-cases">
                {dga && dga.iecCases.length > 0
                  ? dga.iecCases.join(', ')
                  : dga?.overallStatus === 1
                    ? 'Normal (N/A)'
                    : 'No match'}
              </span>
            </ExplainTrigger>
          </div>
          <span className="muted">Dual D1/D2 match supported (spec 4.4)</span>
        </article>
      </section>

      {/* Duval Triangle + IEC 60599 */}
      <div className="overview-grid">
        <section className="card" aria-labelledby="duval-heading">
          <div className="card__header">
            <div>
              <h2 id="duval-heading" className="card__title">
                <FlaskConical size={16} aria-hidden="true" /> Duval Triangle 1 (SVG)
              </h2>
              <p className="card__subtitle">
                Trajectory over last {duvalTrail.length} samples · spec 4.3 boundaries
              </p>
            </div>
            <ExplainTrigger metricId="dga.duval" label="Duval Triangle 1 formula">
              <span className="muted">Explain</span>
            </ExplainTrigger>
          </div>

          <DuvalTriangleSvg
            current={currentDuvalInput}
            trail={duvalTrail}
            reportedZone={dga?.duval}
            overallStatus={dga?.overallStatus}
          />
        </section>

        <section className="card" aria-labelledby="iec-heading">
          <div className="card__header">
            <div>
              <h2 id="iec-heading" className="card__title">
                IEC 60599 Gas Ratios
              </h2>
              <p className="card__subtitle">
                Earlier-edition ratio rules (2022 edition unverified, spec 4.4)
              </p>
            </div>
            <ExplainTrigger metricId="dga.iec" label="IEC 60599 ratio method">
              <span className="muted">Explain</span>
            </ExplainTrigger>
          </div>

          <div className="iec-ratios-grid">
            <div className="mini-stat">
              <span className="mini-stat__label">C₂H₂ / C₂H₄</span>
              <strong className="mini-stat__val tabular" data-testid="ratio-c2h2-c2h4">
                {ratios?.c2h2ToC2h4 !== null && ratios?.c2h2ToC2h4 !== undefined
                  ? formatNumber(ratios.c2h2ToC2h4, 3)
                  : 'Not available'}
              </strong>
            </div>
            <div className="mini-stat">
              <span className="mini-stat__label">CH₄ / H₂</span>
              <strong className="mini-stat__val tabular" data-testid="ratio-ch4-h2">
                {ratios?.ch4ToH2 !== null && ratios?.ch4ToH2 !== undefined
                  ? formatNumber(ratios.ch4ToH2, 3)
                  : 'Not available'}
              </strong>
            </div>
            <div className="mini-stat">
              <span className="mini-stat__label">C₂H₄ / C₂H₆</span>
              <strong className="mini-stat__val tabular" data-testid="ratio-c2h4-c2h6">
                {ratios?.c2h4ToC2h6 !== null && ratios?.c2h4ToC2h6 !== undefined
                  ? formatNumber(ratios.c2h4ToC2h6, 3)
                  : 'Not available'}
              </strong>
            </div>
            <div className="mini-stat">
              <span className="mini-stat__label">CO₂ / CO (info)</span>
              <strong className="mini-stat__val tabular" data-testid="ratio-co2-co">
                {ratios?.co2ToCo !== null && ratios?.co2ToCo !== undefined
                  ? formatNumber(ratios.co2ToCo, 2)
                  : 'Not available'}
              </strong>
            </div>
          </div>

          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Case</th>
                  <th>C₂H₂ / C₂H₄</th>
                  <th>CH₄ / H₂</th>
                  <th>C₂H₄ / C₂H₆</th>
                </tr>
              </thead>
              <tbody>
                {IEC_60599_TABLE_ROWS.map((row) => {
                  const matched = dga?.iecCases.includes(row.caseCode) ?? false;
                  return (
                    <tr
                      key={row.caseCode}
                      className={matched ? 'row-highlight' : undefined}
                      data-testid={`iec-row-${row.caseCode}`}
                    >
                      <td>
                        <strong>{row.caseCode}</strong>{' '}
                        <span className="muted">· {row.description}</span>
                      </td>
                      <td className="tabular">{row.c2h2ToC2h4}</td>
                      <td className="tabular">{row.ch4ToH2}</td>
                      <td className="tabular">{row.c2h4ToC2h6}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="muted">
            <Info size={13} aria-hidden="true" /> CO₂/CO paper-involvement threshold is unverified
            in spec 4.4 and displayed for context only.
          </p>
        </section>
      </div>

      {/* Full C57.104 gas table */}
      <section className="card" aria-labelledby="gas-table-heading">
        <div className="card__header">
          <div>
            <h2 id="gas-table-heading" className="card__title">
              Dissolved Gas Table (IEEE C57.104-2019 &amp; ADR-7)
            </h2>
            <p className="card__subtitle">
              Per-gas concentrations, Tables 1–4 thresholds (blank cells shown as Not available),
              online OLS rates, and time to Table 2 limit
            </p>
          </div>
          <ExplainTrigger metricId="forecast.gasTimeToLimit" label="Gas time-to-limit forecast">
            <span className="muted">Explain TTL</span>
          </ExplainTrigger>
        </div>

        <div className="table-scroll">
          <table className="data-table" data-testid="gas-table">
            <thead>
              <tr>
                <th>Gas</th>
                <th>Status</th>
                <th>Concentration</th>
                <th>Rate (ADR-7)</th>
                <th>Table 1 (90th)</th>
                <th>Table 2 (95th)</th>
                <th>Table 3 (Δ)</th>
                <th>Table 4 (Rate)</th>
                <th>Time to Table 2 limit</th>
              </tr>
            </thead>
            <tbody>
              {GAS_KEYS.map((gas) => {
                const entry = dga?.perGas[gas];
                const ppm = entry?.ppm ?? null;
                const status = entry?.status ?? null;
                const rate = entry?.ratePerYear ?? null;
                const meta = getDgaStatusMeta(status);
                const limits = getGasThresholds(assetConfig, gas);
                const ttl = ttlMap[gas] ?? null;
                const unavailableHint = findFlagTooltip(
                  flags,
                  [`dga.${gas}`, 'dga.table'],
                  `${gas} value or threshold not available`,
                );
                const gasMetricId = `dga.gas.${gas}` as MetricId;
                const ttlMetricId = `forecast.gasTimeToLimit.${gas}` as MetricId;

                return (
                  <tr key={gas} data-testid={`gas-table-row-${gas}`}>
                    <td>
                      <strong>{gas}</strong>
                    </td>
                    <td>
                      <span
                        className={`badge badge--${meta.tone}`}
                        title={status === null ? unavailableHint : meta.label}
                      >
                        {meta.shortLabel}
                      </span>
                    </td>
                    <td className="tabular">
                      <ExplainTrigger metricId={gasMetricId} label={`${gas} concentration`}>
                        <span>
                          {ppm !== null ? `${formatNumber(ppm, 1)} ppm` : 'Not available'}
                        </span>
                      </ExplainTrigger>
                    </td>
                    <td className="tabular">
                      {rate !== null
                        ? `${rate >= 0 ? '+' : ''}${formatNumber(rate, 1)} ppm/yr`
                        : 'Not available'}
                    </td>
                    <td className="tabular">
                      {limits.table1Ppm !== null ? `${limits.table1Ppm} ppm` : 'Not available'}
                    </td>
                    <td className="tabular">
                      {limits.table2Ppm !== null ? `${limits.table2Ppm} ppm` : 'Not available'}
                    </td>
                    <td className="tabular">
                      {limits.table3DeltaPpm !== null
                        ? typeof limits.table3DeltaPpm === 'number'
                          ? `${limits.table3DeltaPpm} ppm`
                          : limits.table3DeltaPpm
                        : 'Not available'}
                    </td>
                    <td className="tabular">
                      {limits.table4RatePerYear !== null
                        ? typeof limits.table4RatePerYear === 'number'
                          ? `${limits.table4RatePerYear} ppm/yr`
                          : limits.table4RatePerYear
                        : 'Not available'}
                    </td>
                    <td className="tabular">
                      {ttl ? (
                        <ExplainTrigger metricId={ttlMetricId} label={`${gas} time to limit`}>
                          <span>
                            {formatNumber(ttl.hoursToLimit, 0)} h{' '}
                            <span className="muted">
                              ({formatNumber(ttl.lowHours, 0)}–
                              {ttl.highHours !== null ? formatNumber(ttl.highHours, 0) : '∞'} h)
                            </span>
                          </span>
                        </ExplainTrigger>
                      ) : (
                        <span className="muted">Not rising / at limit</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

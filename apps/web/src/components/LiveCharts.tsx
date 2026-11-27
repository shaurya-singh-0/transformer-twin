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
import type { LiveSeriesPoint } from '../context/TwinContext';
import { formatUtcClock } from '../utils/format';

interface LiveChartsProps {
  series: readonly LiveSeriesPoint[];
}

export function LiveCharts({ series }: LiveChartsProps) {
  const chartData = series.map((pt) => ({
    ...pt,
    timeLabel: formatUtcClock(pt.ts),
  }));

  return (
    <section className="card chart-card" aria-labelledby="live-chart-heading">
      <div className="card__header">
        <div>
          <h2 id="live-chart-heading" className="card__title">
            Live temperature &amp; load
          </h2>
          <p className="card__subtitle">
            Virtual hot-spot, measured vs modelled top-oil, and per-unit load (K)
          </p>
        </div>
        <span className="muted tabular">{chartData.length} ticks shown</span>
      </div>

      {chartData.length === 0 ? (
        <div className="empty-state">Waiting for live telemetry points…</div>
      ) : (
        <div className="charts-stack">
          <div className="chart-box" aria-label="Live temperature chart">
            <ResponsiveContainer width="100%" height={230}>
              <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis
                  dataKey="timeLabel"
                  stroke="var(--text-muted)"
                  tick={{ fontSize: 11 }}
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
                  name="Virtual hot-spot (°C)"
                  stroke="var(--series-hotspot)"
                  strokeWidth={2.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="topOilModelC"
                  name="Top-oil model (°C)"
                  stroke="var(--series-topoil-model)"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="topOilC"
                  name="Top-oil measured (°C)"
                  stroke="var(--series-topoil-measured)"
                  strokeWidth={2}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="chart-box chart-box--compact" aria-label="Live load chart">
            <ResponsiveContainer width="100%" height={120}>
              <LineChart data={chartData} margin={{ top: 6, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis
                  dataKey="timeLabel"
                  stroke="var(--text-muted)"
                  tick={{ fontSize: 11 }}
                  minTickGap={24}
                />
                <YAxis
                  stroke="var(--text-muted)"
                  tick={{ fontSize: 11 }}
                  domain={[0, 1.5]}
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
                <ReferenceLine y={1} stroke="var(--text-muted)" strokeDasharray="3 3" />
                <Line
                  type="monotone"
                  dataKey="loadK"
                  name="Load K (pu)"
                  stroke="var(--series-load)"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
}

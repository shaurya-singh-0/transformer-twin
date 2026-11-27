import type { DgaStatus, DuvalZone } from '@twin/shared';
import {
  classifyDuvalZone,
  DUVAL_ZONE_DEFS,
  duvalPercentages,
  duvalTernaryToPoint,
} from '../utils/dga';
import { formatNumber } from '../utils/format';

export interface DuvalPointInput {
  ts?: string;
  ch4: number | null | undefined;
  c2h4: number | null | undefined;
  c2h2: number | null | undefined;
}

interface DuvalTriangleSvgProps {
  current: DuvalPointInput | null;
  trail?: readonly DuvalPointInput[];
  reportedZone?: DuvalZone | null;
  overallStatus?: DgaStatus | null;
}

export const DUVAL_SVG_SIDE = 320;
export const DUVAL_SVG_ORIGIN_X = 70;
export const DUVAL_SVG_ORIGIN_Y = 38;
const TRIANGLE_HEIGHT = (DUVAL_SVG_SIDE * Math.sqrt(3)) / 2;

function toSvg(ch4Pct: number, c2h4Pct: number, c2h2Pct: number) {
  return duvalTernaryToPoint(
    ch4Pct,
    c2h4Pct,
    c2h2Pct,
    DUVAL_SVG_SIDE,
    DUVAL_SVG_ORIGIN_X,
    DUVAL_SVG_ORIGIN_Y,
  );
}

export function DuvalTriangleSvg({
  current,
  trail = [],
  reportedZone,
  overallStatus,
}: DuvalTriangleSvgProps) {
  const currentPct = current ? duvalPercentages(current.ch4, current.c2h4, current.c2h2) : null;
  const computedZone = currentPct ? classifyDuvalZone(currentPct) : null;
  const displayZone = reportedZone ?? computedZone;

  const trailPoints = trail
    .map((item) => {
      const pct = duvalPercentages(item.ch4, item.c2h4, item.c2h2);
      if (!pct) return null;
      return {
        ts: item.ts ?? '',
        pct,
        zone: classifyDuvalZone(pct),
        pt: toSvg(pct.ch4Pct, pct.c2h4Pct, pct.c2h2Pct),
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const currentSvg = currentPct
    ? toSvg(currentPct.ch4Pct, currentPct.c2h4Pct, currentPct.c2h2Pct)
    : null;

  const topVertex = toSvg(100, 0, 0);
  const rightVertex = toSvg(0, 100, 0);
  const leftVertex = toSvg(0, 0, 100);

  const ticks = [20, 40, 60, 80] as const;

  return (
    <div className="duval-wrap">
      <svg
        viewBox="0 0 460 365"
        className="duval-svg"
        role="img"
        aria-label={
          currentPct && computedZone
            ? `Duval Triangle 1 plotting CH4 ${formatNumber(currentPct.ch4Pct, 1)}%, C2H4 ${formatNumber(currentPct.c2h4Pct, 1)}%, C2H2 ${formatNumber(currentPct.c2h2Pct, 1)}% in zone ${computedZone}`
            : 'Duval Triangle 1 fault-zone diagram'
        }
      >
        {/* Zone polygons */}
        {DUVAL_ZONE_DEFS.map((def) => {
          const ptsAttr = def.polygon
            .map(([ch4, c2h4, c2h2]) => {
              const p = toSvg(ch4, c2h4, c2h2);
              return `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
            })
            .join(' ');
          const lbl = toSvg(def.labelPos[0], def.labelPos[1], def.labelPos[2]);
          const isActive = displayZone === def.zone;
          return (
            <g key={def.zone} data-testid={`duval-zone-${def.zone}`}>
              <polygon
                points={ptsAttr}
                fill={def.fill}
                stroke={def.stroke}
                strokeWidth={isActive ? 2.2 : 1}
                opacity={isActive ? 1 : 0.85}
              />
              <text
                x={lbl.x}
                y={lbl.y}
                textAnchor="middle"
                dominantBaseline="central"
                className="duval-zone-label"
                fill="currentColor"
                fontWeight={isActive ? 700 : 600}
              >
                {def.label}
              </text>
            </g>
          );
        })}

        {/* Subtle 20% ternary grid lines */}
        {ticks.map((t) => {
          const ch4L = toSvg(t, 0, 100 - t);
          const ch4R = toSvg(t, 100 - t, 0);
          const c2h4T = toSvg(100 - t, t, 0);
          const c2h4B = toSvg(0, t, 100 - t);
          const c2h2T = toSvg(100 - t, 0, t);
          const c2h2B = toSvg(0, 100 - t, t);
          return (
            <g key={t} className="duval-grid">
              <line x1={ch4L.x} y1={ch4L.y} x2={ch4R.x} y2={ch4R.y} />
              <line x1={c2h4T.x} y1={c2h4T.y} x2={c2h4B.x} y2={c2h4B.y} />
              <line x1={c2h2T.x} y1={c2h2T.y} x2={c2h2B.x} y2={c2h2B.y} />
              <text x={ch4L.x - 14} y={ch4L.y + 3} className="duval-tick-label">
                {t}
              </text>
              <text x={c2h4B.x} y={c2h4B.y + 14} textAnchor="middle" className="duval-tick-label">
                {100 - t}
              </text>
              <text x={c2h4T.x + 12} y={c2h4T.y + 2} className="duval-tick-label">
                {t}
              </text>
            </g>
          );
        })}

        {/* Outer triangle border */}
        <polygon
          points={`${topVertex.x},${topVertex.y} ${rightVertex.x},${rightVertex.y} ${leftVertex.x},${leftVertex.y}`}
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth={1.75}
        />

        {/* Vertex & edge titles */}
        <text
          x={topVertex.x}
          y={topVertex.y - 16}
          textAnchor="middle"
          className="duval-axis-title"
          fill="currentColor"
        >
          100% CH₄
        </text>
        <text
          x={leftVertex.x - 6}
          y={leftVertex.y + 26}
          textAnchor="start"
          className="duval-axis-title"
          fill="currentColor"
        >
          100% C₂H₂
        </text>
        <text
          x={rightVertex.x + 6}
          y={rightVertex.y + 26}
          textAnchor="end"
          className="duval-axis-title"
          fill="currentColor"
        >
          100% C₂H₄
        </text>

        <text
          x={DUVAL_SVG_ORIGIN_X + DUVAL_SVG_SIDE * 0.25 - 32}
          y={DUVAL_SVG_ORIGIN_Y + TRIANGLE_HEIGHT * 0.5}
          textAnchor="middle"
          transform={`rotate(-60 ${DUVAL_SVG_ORIGIN_X + DUVAL_SVG_SIDE * 0.25 - 32} ${DUVAL_SVG_ORIGIN_Y + TRIANGLE_HEIGHT * 0.5})`}
          className="duval-edge-label"
        >
          % CH₄ →
        </text>
        <text
          x={DUVAL_SVG_ORIGIN_X + DUVAL_SVG_SIDE * 0.75 + 32}
          y={DUVAL_SVG_ORIGIN_Y + TRIANGLE_HEIGHT * 0.5}
          textAnchor="middle"
          transform={`rotate(60 ${DUVAL_SVG_ORIGIN_X + DUVAL_SVG_SIDE * 0.75 + 32} ${DUVAL_SVG_ORIGIN_Y + TRIANGLE_HEIGHT * 0.5})`}
          className="duval-edge-label"
        >
          % C₂H₄ →
        </text>
        <text
          x={DUVAL_SVG_ORIGIN_X + DUVAL_SVG_SIDE / 2}
          y={DUVAL_SVG_ORIGIN_Y + TRIANGLE_HEIGHT + 34}
          textAnchor="middle"
          className="duval-edge-label"
        >
          ← % C₂H₂
        </text>

        {/* Trajectory trail */}
        {trailPoints.length > 1 && (
          <polyline
            fill="none"
            stroke="var(--accent)"
            strokeWidth={1.75}
            strokeDasharray="4 3"
            opacity={0.75}
            points={trailPoints.map((p) => `${p.pt.x.toFixed(2)},${p.pt.y.toFixed(2)}`).join(' ')}
            data-testid="duval-trail"
          />
        )}
        {trailPoints.map((item, idx) => (
          <circle
            key={`${item.ts}-${idx}`}
            cx={item.pt.x}
            cy={item.pt.y}
            r={3}
            fill="var(--accent)"
            opacity={0.25 + (0.6 * (idx + 1)) / trailPoints.length}
          >
            {item.ts && <title>{`${item.ts}: ${item.zone}`}</title>}
          </circle>
        ))}

        {/* Current active operating point */}
        {currentSvg && currentPct && computedZone && (
          <g>
            <circle
              cx={currentSvg.x}
              cy={currentSvg.y}
              r={10}
              fill="none"
              stroke="var(--series-hotspot)"
              strokeWidth={1.75}
              opacity={0.7}
            />
            <circle
              cx={currentSvg.x}
              cy={currentSvg.y}
              r={5}
              fill="var(--series-hotspot)"
              stroke="#ffffff"
              strokeWidth={1.5}
              data-testid="duval-current-point"
              data-cx={currentSvg.x.toFixed(2)}
              data-cy={currentSvg.y.toFixed(2)}
              data-zone={computedZone}
            >
              <title>
                {`Zone ${computedZone}: CH4 ${formatNumber(currentPct.ch4Pct, 1)}%, C2H4 ${formatNumber(currentPct.c2h4Pct, 1)}%, C2H2 ${formatNumber(currentPct.c2h2Pct, 1)}%`}
              </title>
            </circle>
          </g>
        )}
      </svg>

      {/* Coordinate readout & zone legend */}
      <div className="duval-meta">
        {currentPct && computedZone ? (
          <div className="duval-readout tabular" data-testid="duval-coordinates">
            <span>
              <strong>CH₄:</strong> {formatNumber(currentPct.ch4Pct, 1)}%
            </span>
            <span>
              <strong>C₂H₄:</strong> {formatNumber(currentPct.c2h4Pct, 1)}%
            </span>
            <span>
              <strong>C₂H₂:</strong> {formatNumber(currentPct.c2h2Pct, 1)}%
            </span>
            <span>
              <strong>Geometric zone:</strong> {computedZone}
            </span>
          </div>
        ) : (
          <p className="muted">Duval coordinates unavailable (zero or missing CH₄, C₂H₄, C₂H₂).</p>
        )}

        {overallStatus === 1 && (
          <p className="muted" data-testid="duval-normal-note">
            Note (spec 4.3): DGA is Status 1 (Normal); Duval Triangle 1 classification is
            informational only until combustible gases rise above normal levels.
          </p>
        )}

        <div className="duval-legend">
          {DUVAL_ZONE_DEFS.map((def) => (
            <span
              key={def.zone}
              className={`duval-legend-item ${displayZone === def.zone ? 'duval-legend-item--active' : ''}`}
              title={def.description}
            >
              <span
                className="duval-swatch"
                style={{ backgroundColor: def.fill, borderColor: def.stroke }}
                aria-hidden="true"
              />
              <strong>{def.label}</strong>
              <span className="muted">{def.description}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

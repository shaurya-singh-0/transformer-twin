import { type DuvalZone, type GasKey, type AssetConfig } from '@twin/shared';

export interface DuvalPercentages {
  ch4Pct: number;
  c2h4Pct: number;
  c2h2Pct: number;
  totalPpm: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface DuvalZoneMeta {
  zone: DuvalZone;
  label: string;
  description: string;
  fill: string;
  stroke: string;
  labelPos: readonly [number, number, number]; // [ch4Pct, c2h4Pct, c2h2Pct]
  polygon: ReadonlyArray<readonly [number, number, number]>;
}

/**
 * Exact Duval Triangle 1 zone polygons and metadata (physics-spec.md 4.3).
 * Vertices are ternary percentages `[ch4Pct, c2h4Pct, c2h2Pct]` summing to 100.
 */
export const DUVAL_ZONE_DEFS: readonly DuvalZoneMeta[] = [
  {
    zone: 'PD',
    label: 'PD',
    description: 'Partial discharge (%CH4 ≥ 98)',
    fill: 'rgba(56, 189, 248, 0.28)',
    stroke: '#0284c7',
    labelPos: [98.8, 0.6, 0.6],
    polygon: [
      [100, 0, 0],
      [98, 2, 0],
      [98, 0, 2],
    ],
  },
  {
    zone: 'T1',
    label: 'T1',
    description: 'Thermal fault < 300 °C',
    fill: 'rgba(74, 222, 128, 0.22)',
    stroke: '#16a34a',
    labelPos: [89, 9.5, 1.5],
    polygon: [
      [98, 2, 0],
      [80, 20, 0],
      [76, 20, 4],
      [96, 0, 4],
      [98, 0, 2],
    ],
  },
  {
    zone: 'T2',
    label: 'T2',
    description: 'Thermal fault 300–700 °C',
    fill: 'rgba(250, 204, 21, 0.24)',
    stroke: '#ca8a04',
    labelPos: [63, 35, 2],
    polygon: [
      [80, 20, 0],
      [50, 50, 0],
      [46, 50, 4],
      [76, 20, 4],
    ],
  },
  {
    zone: 'T3',
    label: 'T3',
    description: 'Thermal fault > 700 °C',
    fill: 'rgba(251, 146, 60, 0.28)',
    stroke: '#ea580c',
    labelPos: [22, 71, 7],
    polygon: [
      [50, 50, 0],
      [0, 100, 0],
      [0, 85, 15],
      [35, 50, 15],
    ],
  },
  {
    zone: 'D1',
    label: 'D1',
    description: 'Discharges of low energy',
    fill: 'rgba(192, 132, 252, 0.24)',
    stroke: '#9333ea',
    labelPos: [38, 11, 51],
    polygon: [
      [87, 0, 13],
      [64, 23, 13],
      [0, 23, 77],
      [0, 0, 100],
    ],
  },
  {
    zone: 'D2',
    label: 'D2',
    description: 'Discharges of high energy',
    fill: 'rgba(248, 113, 113, 0.28)',
    stroke: '#dc2626',
    labelPos: [25, 40, 35],
    polygon: [
      [64, 23, 13],
      [47, 40, 13],
      [31, 40, 29],
      [0, 71, 29],
      [0, 23, 77],
    ],
  },
  {
    zone: 'DT',
    label: 'DT',
    description: 'Mix of thermal & electrical faults',
    fill: 'rgba(148, 163, 184, 0.22)',
    stroke: '#64748b',
    labelPos: [45, 39, 16],
    polygon: [
      [96, 0, 4],
      [87, 0, 13],
      [47, 40, 13],
      [31, 40, 29],
      [0, 71, 29],
      [0, 85, 15],
      [35, 50, 15],
      [46, 50, 4],
    ],
  },
];

export function duvalPercentages(
  ch4: number | null | undefined,
  c2h4: number | null | undefined,
  c2h2: number | null | undefined,
): DuvalPercentages | null {
  if (
    ch4 === null ||
    ch4 === undefined ||
    c2h4 === null ||
    c2h4 === undefined ||
    c2h2 === null ||
    c2h2 === undefined
  ) {
    return null;
  }
  if (!Number.isFinite(ch4) || !Number.isFinite(c2h4) || !Number.isFinite(c2h2)) {
    return null;
  }
  if (ch4 < 0 || c2h4 < 0 || c2h2 < 0) {
    return null;
  }
  const totalPpm = ch4 + c2h4 + c2h2;
  if (!(totalPpm > 0)) return null;
  return {
    ch4Pct: (100 * ch4) / totalPpm,
    c2h4Pct: (100 * c2h4) / totalPpm,
    c2h2Pct: (100 * c2h2) / totalPpm,
    totalPpm,
  };
}

export function classifyDuvalZone(
  p: Pick<DuvalPercentages, 'ch4Pct' | 'c2h4Pct' | 'c2h2Pct'>,
): DuvalZone {
  const { ch4Pct, c2h4Pct, c2h2Pct } = p;
  if (ch4Pct >= 98) return 'PD';
  if (c2h4Pct < 20 && c2h2Pct < 4) return 'T1';
  if (c2h4Pct >= 20 && c2h4Pct < 50 && c2h2Pct < 4) return 'T2';
  if (c2h4Pct >= 50 && c2h2Pct < 15) return 'T3';
  if (c2h4Pct < 23 && c2h2Pct >= 13) return 'D1';
  if (
    (c2h4Pct >= 23 && c2h2Pct >= 29) ||
    (c2h4Pct >= 23 && c2h4Pct < 40 && c2h2Pct >= 13 && c2h2Pct < 29)
  ) {
    return 'D2';
  }
  return 'DT';
}

/**
 * Projects ternary Duval Triangle 1 percentages `(ch4Pct, c2h4Pct, c2h2Pct)`
 * onto 2D equilateral SVG coordinates with:
 * - Top vertex = 100% CH4
 * - Bottom-right vertex = 100% C2H4
 * - Bottom-left vertex = 100% C2H2
 */
export function duvalTernaryToPoint(
  ch4Pct: number,
  c2h4Pct: number,
  _c2h2Pct: number,
  sideLength: number,
  originX: number,
  originY: number,
): Point2D {
  const height = (sideLength * Math.sqrt(3)) / 2;
  const pCh4 = ch4Pct / 100;
  const pC2h4 = c2h4Pct / 100;
  return {
    x: originX + sideLength * (0.5 * pCh4 + pC2h4),
    y: originY + height * (1 - pCh4),
  };
}

export interface IecRatios {
  c2h2ToC2h4: number | null;
  ch4ToH2: number | null;
  c2h4ToC2h6: number | null;
  co2ToCo: number | null;
}

function safeRatio(
  numerator: number | null | undefined,
  denominator: number | null | undefined,
): number | null {
  if (
    numerator === null ||
    numerator === undefined ||
    denominator === null ||
    denominator === undefined ||
    !(denominator > 0)
  ) {
    return null;
  }
  return numerator / denominator;
}

export function computeIecRatios(
  gases: Partial<Record<GasKey, number | null | undefined>>,
): IecRatios {
  return {
    c2h2ToC2h4: safeRatio(gases.C2H2, gases.C2H4),
    ch4ToH2: safeRatio(gases.CH4, gases.H2),
    c2h4ToC2h6: safeRatio(gases.C2H4, gases.C2H6),
    co2ToCo: safeRatio(gases.CO2, gases.CO),
  };
}

export const IEC_60599_TABLE_ROWS: ReadonlyArray<{
  caseCode: string;
  description: string;
  c2h2ToC2h4: string;
  ch4ToH2: string;
  c2h4ToC2h6: string;
}> = [
  {
    caseCode: 'PD',
    description: 'Partial discharge',
    c2h2ToC2h4: 'NS',
    ch4ToH2: '< 0.1',
    c2h4ToC2h6: '< 0.2',
  },
  {
    caseCode: 'D1',
    description: 'Discharges of low energy',
    c2h2ToC2h4: '> 1',
    ch4ToH2: '0.1 to 0.5',
    c2h4ToC2h6: '> 1',
  },
  {
    caseCode: 'D2',
    description: 'Discharges of high energy',
    c2h2ToC2h4: '0.6 to 2.5',
    ch4ToH2: '0.1 to 1',
    c2h4ToC2h6: '> 2',
  },
  {
    caseCode: 'T1',
    description: 'Thermal fault < 300 °C',
    c2h2ToC2h4: 'NS',
    ch4ToH2: '> 1 (but NS)',
    c2h4ToC2h6: '< 1',
  },
  {
    caseCode: 'T2',
    description: 'Thermal fault 300–700 °C',
    c2h2ToC2h4: '< 0.1',
    ch4ToH2: '> 1',
    c2h4ToC2h6: '1 to 4',
  },
  {
    caseCode: 'T3',
    description: 'Thermal fault > 700 °C',
    c2h2ToC2h4: '< 0.2',
    ch4ToH2: '> 1',
    c2h4ToC2h6: '> 4',
  },
];

export interface GasThresholdRow {
  table1Ppm: number | null;
  table2Ppm: number | null;
  table3DeltaPpm: number | string | null;
  table4RatePerYear: number | string | null;
}

/**
 * Default C57.104-2019 limits for O2/N2 <= 0.2, unknown age (physics-spec.md 4.1).
 */
const DEFAULT_C57_104_LE_02_UNKNOWN: Record<GasKey, GasThresholdRow> = {
  H2: { table1Ppm: 80, table2Ppm: 200, table3DeltaPpm: 40, table4RatePerYear: 50 },
  CH4: { table1Ppm: 90, table2Ppm: 150, table3DeltaPpm: 30, table4RatePerYear: 15 },
  C2H6: { table1Ppm: 90, table2Ppm: 175, table3DeltaPpm: 25, table4RatePerYear: 15 },
  C2H4: { table1Ppm: 50, table2Ppm: 100, table3DeltaPpm: 20, table4RatePerYear: 10 },
  C2H2: {
    table1Ppm: 1,
    table2Ppm: 2,
    table3DeltaPpm: 'any increase',
    table4RatePerYear: 'any increasing rate',
  },
  CO: { table1Ppm: 900, table2Ppm: 1100, table3DeltaPpm: 250, table4RatePerYear: 200 },
  CO2: { table1Ppm: 9000, table2Ppm: 12500, table3DeltaPpm: 2500, table4RatePerYear: 1750 },
};

function readParamValue(
  config: AssetConfig | null,
  key: string,
  fallback: number | string | null,
): number | string | null {
  if (!config) return fallback;
  const entry = config.params[key];
  if (!entry) return fallback;
  const val = entry.value;
  if (typeof val === 'number' || typeof val === 'string' || val === null) {
    return val;
  }
  return fallback;
}

export function getGasThresholds(config: AssetConfig | null, gas: GasKey): GasThresholdRow {
  const def = DEFAULT_C57_104_LE_02_UNKNOWN[gas];
  const t1 = readParamValue(config, `dga.table1.${gas}`, def.table1Ppm);
  const t2 = readParamValue(config, `dga.table2.${gas}`, def.table2Ppm);
  const t3 = readParamValue(config, `dga.table3.${gas}`, def.table3DeltaPpm);
  const t4 = readParamValue(config, `dga.table4.${gas}`, def.table4RatePerYear);
  return {
    table1Ppm: typeof t1 === 'number' ? t1 : null,
    table2Ppm: typeof t2 === 'number' ? t2 : null,
    table3DeltaPpm: t3 === 'any_increase' ? 'any increase' : t3,
    table4RatePerYear: t4 === 'any_increasing_rate' ? 'any increasing rate' : t4,
  };
}

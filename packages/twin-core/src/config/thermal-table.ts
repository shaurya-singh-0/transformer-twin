/**
 * Recommended thermal characteristics, physics-spec.md section 2.3
 * (IEC 60076-7 Table 4 in the 2018 edition).
 *
 * Blanks are preserved as `null`. The spec says every cell except ONAF k21 is
 * unconfirmed, and that the column layout itself still needs checking against the
 * standard's table. Nothing here is filled from memory.
 */
import { type ConfigParam, ValidationError } from '@twin/shared';
import { unavailable, verified } from './params';

/** Columns of the spec 2.3 table, in the spec's order. */
export const COOLING_MODES = [
  'ONAN_DIST',
  'ONAN',
  'ONAN_RESTRICTED',
  'ONAF',
  'ONAF_RESTRICTED',
  'OF',
  'OF_RESTRICTED',
  'OD',
] as const;
export type CoolingMode = (typeof COOLING_MODES)[number];

export function isCoolingMode(value: string): value is CoolingMode {
  return (COOLING_MODES as readonly string[]).includes(value);
}

type Row = readonly [
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
];

// Column order: ONAN_DIST, ONAN, ONAN_RESTRICTED, ONAF, ONAF_RESTRICTED, OF, OF_RESTRICTED, OD.
const ROWS = {
  x: [0.8, 0.8, 0.8, 0.8, 0.8, 1.0, 1.0, 1.0],
  y: [1.6, 1.3, 1.3, 1.3, 1.3, 1.3, 1.3, 2.0],
  k11: [1.0, 0.5, 0.5, 0.5, 0.5, 1.0, 1.0, 1.0],
  k21: [null, null, null, 2.0, null, null, null, null],
  k22: [2.0, 2.0, 2.0, 2.0, 2.0, 1.0, 1.0, 1.0],
  tauOMin: [180, 210, 210, 150, 150, 90, 90, 90],
  tauWMin: [4, 10, 10, 7, 7, 7, 7, 7],
} as const satisfies Record<string, Row>;

type RowName = keyof typeof ROWS;

const SOURCES: Record<RowName, string> = {
  x: 'physics-spec.md 2.3, row x: IEC 60076-7:2005 edition sample [S3]; column layout unconfirmed',
  y: 'physics-spec.md 2.3, row y: IEC 60076-7:2005 edition sample [S3]; column layout unconfirmed',
  k11: 'physics-spec.md 2.3, row k11: IEC 60076-7:2005 edition sample [S3]; column layout unconfirmed',
  k21: 'physics-spec.md 2.3, row k21: confirmed for ONAF only [S6, S7]; blank for every other cooling mode',
  k22: "physics-spec.md 2.3, row k22: India's adoption of the 2005 edition [S6]; column layout unconfirmed",
  tauOMin: 'physics-spec.md 2.3, row tau_o: 2005 and 2018 samples [S2, S3]',
  tauWMin: 'physics-spec.md 2.3, row tau_w: 2005 and 2018 samples [S2, S3]',
};

const UNITS: Partial<Record<RowName, string>> = { tauOMin: 'min', tauWMin: 'min' };

/** Parameter key (in `AssetConfig.params`) for each table row. */
export const THERMAL_TABLE_KEYS: Record<RowName, string> = {
  x: 'thermal.x',
  y: 'thermal.y',
  k11: 'thermal.k11',
  k21: 'thermal.k21',
  k22: 'thermal.k22',
  tauOMin: 'thermal.tauOMin',
  tauWMin: 'thermal.tauWMin',
};

/**
 * The seven table parameters for one cooling mode. A blank cell comes back as an
 * unavailable parameter (`value: null`).
 */
export function thermalTableParams(cooling: string): Record<string, ConfigParam> {
  if (!isCoolingMode(cooling)) {
    throw new ValidationError(
      `Unknown cooling mode "${cooling}". Expected one of: ${COOLING_MODES.join(', ')}`,
      { cooling },
    );
  }
  const column = COOLING_MODES.indexOf(cooling);
  const out: Record<string, ConfigParam> = {};
  for (const row of Object.keys(ROWS) as RowName[]) {
    const cell = ROWS[row][column] ?? null;
    out[THERMAL_TABLE_KEYS[row]] =
      cell === null ? unavailable(SOURCES[row]) : verified(cell, SOURCES[row], UNITS[row]);
  }
  return out;
}

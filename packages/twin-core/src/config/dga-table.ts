/**
 * IEEE C57.104-2019 DGA status tables (physics-spec.md section 4.1) and
 * ADR-7 online rate-adaptation parameters.
 *
 * Table cells come directly from `dga-tables.json` (generated from the spec
 * tables) with blank cells preserved as `null` ("unavailable"). Nothing here is
 * substituted or filled from memory.
 */
import { type ConfigParam, GAS_KEYS, type GasKey, ValidationError } from '@twin/shared';
import dgaTables from './dga-tables.json';
import { ours, unavailable, verified } from './params';

export const O2N2_BASES = ['le_0.2', 'gt_0.2'] as const;
export type O2N2Basis = (typeof O2N2_BASES)[number];

export const AGE_CLASSES = ['unknown', '1_to_9', '10_to_30', 'gt_30'] as const;
export type AgeClass = (typeof AGE_CLASSES)[number];

export const DGA_RATE_PERIODS = ['4_to_9_mo', '10_to_24_mo'] as const;
export type DgaRatePeriod = (typeof DGA_RATE_PERIODS)[number];

export function isO2N2Basis(value: string): value is O2N2Basis {
  return (O2N2_BASES as readonly string[]).includes(value);
}

export function isAgeClass(value: string): value is AgeClass {
  return (AGE_CLASSES as readonly string[]).includes(value);
}

export function isDgaRatePeriod(value: string): value is DgaRatePeriod {
  return (DGA_RATE_PERIODS as readonly string[]).includes(value);
}

export const DGA_ANY_INCREASE = 'any_increase';
export const DGA_ANY_INCREASING_RATE = 'any_increasing_rate';

export function dgaTableKey(table: 1 | 2 | 3 | 4, gas: GasKey): string {
  return `dga.table${table}.${gas}`;
}

export const DGA_RATE_KEYS = {
  ratePeriod: 'dga.ratePeriod',
  rateWindowSamples: 'dga.rateWindowSamples',
  rateMinSamples: 'dga.rateMinSamples',
  rateZScore: 'dga.rateZScore',
} as const;

/**
 * Validates the O2/N2 basis, transformer age class, and Table 4 rate period, then
 * converts the matching cells from `dga-tables.json` into sourced `ConfigParam`s.
 * Blank cells become `unavailable(...)` (`value: null`).
 */
export function dgaTableParams(
  o2n2Basis: string,
  ageClass: string,
  ratePeriod: string = '4_to_9_mo',
): Record<string, ConfigParam> {
  if (!isO2N2Basis(o2n2Basis)) {
    throw new ValidationError(
      `Unknown o2n2Basis "${o2n2Basis}". Expected one of: ${O2N2_BASES.join(', ')}`,
      { o2n2Basis },
    );
  }
  if (!isAgeClass(ageClass)) {
    throw new ValidationError(
      `Unknown ageClass "${ageClass}". Expected one of: ${AGE_CLASSES.join(', ')}`,
      { ageClass },
    );
  }
  if (!isDgaRatePeriod(ratePeriod)) {
    throw new ValidationError(
      `Unknown ratePeriod "${ratePeriod}". Expected one of: ${DGA_RATE_PERIODS.join(', ')}`,
      { ratePeriod },
    );
  }

  const tables = dgaTables.c57_104_2019;
  const out: Record<string, ConfigParam> = {};

  for (const gas of GAS_KEYS) {
    const t1 = tables.table1[gas][o2n2Basis][ageClass];
    out[dgaTableKey(1, gas)] =
      t1 === null ? unavailable(tables.sources.table1) : verified(t1, tables.sources.table1, 'ppm');

    const t2 = tables.table2[gas][o2n2Basis][ageClass];
    out[dgaTableKey(2, gas)] =
      t2 === null ? unavailable(tables.sources.table2) : verified(t2, tables.sources.table2, 'ppm');

    const t3 = tables.table3[gas][o2n2Basis];
    out[dgaTableKey(3, gas)] =
      t3 === null
        ? unavailable(tables.sources.table3)
        : typeof t3 === 'string'
          ? { value: t3, source: tables.sources.table3, tag: 'verified' }
          : verified(t3, tables.sources.table3, 'ppm');

    const t4 = tables.table4[gas][o2n2Basis][ratePeriod];
    out[dgaTableKey(4, gas)] =
      t4 === null
        ? unavailable(tables.sources.table4)
        : typeof t4 === 'string'
          ? { value: t4, source: tables.sources.table4, tag: 'verified' }
          : verified(t4, tables.sources.table4, 'ppm/yr');
  }

  out[DGA_RATE_KEYS.ratePeriod] = ours(
    ratePeriod,
    'ADR-7 / physics-spec.md 4.1: Table 4 shorter-interval (4-9 mo) column chosen as online default',
  );

  return out;
}

/**
 * ADR-7 online DGA rate regression parameters (`physics-spec.md` 4.1, 4.2).
 * `rateMinSamples` comes from C57.104 (3 to 6 samples); trailing window size
 * and statistical significance threshold are `ours`.
 */
export function dgaRateConfigParams(): Record<string, ConfigParam> {
  return {
    [DGA_RATE_KEYS.rateWindowSamples]: ours(
      36,
      'ADR-7 / physics-spec.md 4.2: trailing sample window W for OLS gas rate regression (3 h at 5-min ticks)',
      'samples',
    ),
    [DGA_RATE_KEYS.rateMinSamples]: verified(
      6,
      'physics-spec.md 4.1: C57.104 Table 4 regression uses 3 to 6 samples (6 chosen per ADR-7 sweep to avoid df=1..3 false trips)',
      'samples',
    ),
    [DGA_RATE_KEYS.rateZScore]: ours(
      5.0,
      'ADR-7: one-sided z-threshold (slope - z*SE > Table 4) chosen from 200-seed sweep to keep AT1 false Status 3 ticks <= 0.01%',
    ),
  };
}

/**
 * DGA parameter resolution from `AssetConfig` (physics-spec.md 4.1, 4.2, ADR-6, ADR-7).
 *
 * Blank cells in Tables 1 to 4 stay `unavailable` (`null`) per gas rather than
 * aborting the entire asset config, so TDCG, Duval Triangle 1, IEC 60599 ratios,
 * and gases whose cells are confirmed keep running while unavailable statuses
 * return `null` with `.unavailable` flags (build plan section 6).
 */
import {
  type AssetConfig,
  GAS_KEYS,
  type GasKey,
  isUnavailable,
  ValidationError,
} from '@twin/shared';
import {
  type AgeClass,
  DGA_ANY_INCREASE,
  DGA_ANY_INCREASING_RATE,
  DGA_RATE_KEYS,
  type DgaRatePeriod,
  dgaTableKey,
  isAgeClass,
  isDgaRatePeriod,
  isO2N2Basis,
  type O2N2Basis,
  requireResolved,
  resolveNumbers,
} from '../config';

export type Table3Threshold = number | typeof DGA_ANY_INCREASE;
export type Table4Threshold = number | typeof DGA_ANY_INCREASING_RATE;

export interface ResolvedGasThresholds {
  ok: true;
  table1: number;
  table2: number;
  table3: Table3Threshold;
  table4: Table4Threshold;
}

export interface UnavailableGasThresholds {
  ok: false;
  missingKeys: string[];
  missingTables: Array<1 | 2 | 3 | 4>;
  flags: string[];
}

export type GasThresholdConfig = ResolvedGasThresholds | UnavailableGasThresholds;

export interface DgaParams {
  o2n2Basis: O2N2Basis;
  ageClass: AgeClass;
  ratePeriod: DgaRatePeriod;
  rateWindowSamples: number;
  rateMinSamples: number;
  rateZScore: number;
  thresholds: Record<GasKey, GasThresholdConfig>;
  /** Column-level `.unavailable` flags when all 7 gases of a table are blank. */
  columnUnavailableFlags: string[];
}

function readNumericCell(cfg: AssetConfig, key: string): number | null {
  const param = cfg.params[key];
  if (param === undefined || isUnavailable(param)) return null;
  if (typeof param.value !== 'number' || !Number.isFinite(param.value) || param.value < 0) {
    throw new ValidationError(`Parameter ${key} must be a finite non-negative number`, { key });
  }
  return param.value;
}

function readRuleOrNumericCell<S extends string>(
  cfg: AssetConfig,
  key: string,
  allowedRule: S,
): number | S | null {
  const param = cfg.params[key];
  if (param === undefined || isUnavailable(param)) return null;
  if (param.value === allowedRule) return allowedRule;
  if (typeof param.value === 'number' && Number.isFinite(param.value) && param.value >= 0) {
    return param.value;
  }
  throw new ValidationError(
    `Parameter ${key} must be a finite non-negative number or "${allowedRule}"`,
    { key },
  );
}

/**
 * Resolves C57.104-2019 Tables 1 to 4 and ADR-7 rate parameters from `AssetConfig`.
 * Blank table cells are preserved as unavailable per gas; invalid non-null values
 * throw `ValidationError`.
 */
export function resolveDgaParams(cfg: AssetConfig): DgaParams {
  if (!isO2N2Basis(cfg.o2n2Basis)) {
    throw new ValidationError(
      `Unknown o2n2Basis "${cfg.o2n2Basis}". Expected one of: le_0.2, gt_0.2`,
      { o2n2Basis: cfg.o2n2Basis },
    );
  }
  if (!isAgeClass(cfg.ageClass)) {
    throw new ValidationError(
      `Unknown ageClass "${cfg.ageClass}". Expected one of: unknown, 1_to_9, 10_to_30, gt_30`,
      { ageClass: cfg.ageClass },
    );
  }

  const ratePeriodParam = cfg.params[DGA_RATE_KEYS.ratePeriod];
  const ratePeriodRaw =
    ratePeriodParam !== undefined && !isUnavailable(ratePeriodParam)
      ? ratePeriodParam.value
      : '4_to_9_mo';
  if (typeof ratePeriodRaw !== 'string' || !isDgaRatePeriod(ratePeriodRaw)) {
    throw new ValidationError(
      `Parameter ${DGA_RATE_KEYS.ratePeriod} must be one of: 4_to_9_mo, 10_to_24_mo`,
      { key: DGA_RATE_KEYS.ratePeriod },
    );
  }

  const rateNums = requireResolved(
    resolveNumbers(cfg, {
      rateWindowSamples: { key: DGA_RATE_KEYS.rateWindowSamples, min: 3 },
      rateMinSamples: { key: DGA_RATE_KEYS.rateMinSamples, min: 3 },
      rateZScore: { key: DGA_RATE_KEYS.rateZScore, min: 0 },
    }),
    'DGA rate config',
  );
  if (
    !Number.isInteger(rateNums.rateWindowSamples) ||
    !Number.isInteger(rateNums.rateMinSamples) ||
    rateNums.rateMinSamples > rateNums.rateWindowSamples
  ) {
    throw new ValidationError(
      'DGA rateMinSamples and rateWindowSamples must be integers with minSamples <= windowSamples',
      { ...rateNums },
    );
  }

  const thresholds = {} as Record<GasKey, GasThresholdConfig>;
  const missingCounts: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

  for (const gas of GAS_KEYS) {
    const k1 = dgaTableKey(1, gas);
    const k2 = dgaTableKey(2, gas);
    const k3 = dgaTableKey(3, gas);
    const k4 = dgaTableKey(4, gas);

    const t1 = readNumericCell(cfg, k1);
    const t2 = readNumericCell(cfg, k2);
    const t3 = readRuleOrNumericCell(cfg, k3, DGA_ANY_INCREASE);
    const t4 = readRuleOrNumericCell(cfg, k4, DGA_ANY_INCREASING_RATE);

    const missingKeys: string[] = [];
    const missingTables: Array<1 | 2 | 3 | 4> = [];
    if (t1 === null) {
      missingKeys.push(k1);
      missingTables.push(1);
      missingCounts[1] += 1;
    }
    if (t2 === null) {
      missingKeys.push(k2);
      missingTables.push(2);
      missingCounts[2] += 1;
    }
    if (t3 === null) {
      missingKeys.push(k3);
      missingTables.push(3);
      missingCounts[3] += 1;
    }
    if (t4 === null) {
      missingKeys.push(k4);
      missingTables.push(4);
      missingCounts[4] += 1;
    }

    if (missingKeys.length > 0) {
      thresholds[gas] = {
        ok: false,
        missingKeys,
        missingTables,
        flags: missingKeys.map((k) => `${k}.unavailable`),
      };
    } else {
      thresholds[gas] = {
        ok: true,
        table1: t1!,
        table2: t2!,
        table3: t3!,
        table4: t4!,
      };
    }
  }

  const columnUnavailableFlags: string[] = [];
  for (const table of [1, 2, 3, 4] as const) {
    if (missingCounts[table] === GAS_KEYS.length) {
      columnUnavailableFlags.push(`dga.table${table}.col.unavailable`);
    }
  }

  return {
    o2n2Basis: cfg.o2n2Basis,
    ageClass: cfg.ageClass,
    ratePeriod: ratePeriodRaw,
    rateWindowSamples: rateNums.rateWindowSamples,
    rateMinSamples: rateNums.rateMinSamples,
    rateZScore: rateNums.rateZScore,
    thresholds,
    columnUnavailableFlags,
  };
}

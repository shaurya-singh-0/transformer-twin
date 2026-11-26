/**
 * IEC 60599 gas ratio fault classifier, physics-spec.md section 4.4.
 *
 * Driven by the confirmed earlier-edition table in `config/dga-tables.json`
 * (the 2022 edition is unverified in the spec). A single sample can match both
 * `D1` and `D2` (`C2H2/C2H4` in [1, 2.5], `CH4/H2` in [0.1, 0.5], `C2H4/C2H6` > 2).
 */
import type { GasKey } from '@twin/shared';
import dgaTables from '../config/dga-tables.json';

export const IEC_CASES = ['PD', 'D1', 'D2', 'T1', 'T2', 'T3'] as const;
export type IecCase = (typeof IEC_CASES)[number];

export interface IecRatios {
  c2h2ToC2h4: number | null;
  ch4ToH2: number | null;
  c2h4ToC2h6: number | null;
  /** Informational paper-involvement ratio; threshold unverified in spec 4.4. */
  co2ToCo: number | null;
}

type RatioRule =
  | { op: 'lt'; value: number }
  | { op: 'gt'; value: number }
  | { op: 'range'; min: number; max: number }
  | null;

interface IecCaseRule {
  case: IecCase;
  c2h2ToC2h4: RatioRule;
  ch4ToH2: RatioRule;
  c2h4ToC2h6: RatioRule;
}

function safeRatio(
  numerator: number | null | undefined,
  denominator: number | null | undefined,
): number | null {
  if (
    numerator === undefined ||
    numerator === null ||
    denominator === undefined ||
    denominator === null ||
    !(denominator > 0)
  ) {
    return null;
  }
  return numerator / denominator;
}

function matchesRule(ratio: number | null, rule: RatioRule): boolean {
  if (rule === null) return true; // NS (not significant)
  if (ratio === null) return false;
  switch (rule.op) {
    case 'lt':
      return ratio < rule.value;
    case 'gt':
      return ratio > rule.value;
    case 'range':
      return ratio >= rule.min && ratio <= rule.max;
  }
}

/**
 * Computes the three IEC 60599 diagnostic gas ratios (`C2H2/C2H4`, `CH4/H2`,
 * `C2H4/C2H6`) and the informational `CO2/CO` ratio. Returns `null` for any
 * ratio whose numerator is missing or denominator is missing/zero.
 *
 * Spec: physics-spec.md 4.4. Tag: verified [S25, S26].
 */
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

/**
 * Classifies dissolved gas concentrations using the IEC 60599 ratio table.
 * Returns all matching cases (including the dual `['D1', 'D2']` overlap).
 *
 * Spec: physics-spec.md 4.4. Tag: verified [S25, S26] (earlier editions; 2022 unverified).
 */
export function classifyIec60599(gases: Partial<Record<GasKey, number | null | undefined>>): {
  ratios: IecRatios;
  cases: IecCase[];
} {
  const ratios = computeIecRatios(gases);
  const rules = dgaTables.iec_60599.cases as readonly IecCaseRule[];
  const cases: IecCase[] = [];

  for (const rule of rules) {
    if (
      matchesRule(ratios.c2h2ToC2h4, rule.c2h2ToC2h4) &&
      matchesRule(ratios.ch4ToH2, rule.ch4ToH2) &&
      matchesRule(ratios.c2h4ToC2h6, rule.c2h4ToC2h6)
    ) {
      cases.push(rule.case);
    }
  }

  return { ratios, cases };
}

/**
 * Duval Triangle 1 fault-zone classifier, physics-spec.md section 4.3.
 */
import { type DuvalZone, ValidationError } from '@twin/shared';

export interface DuvalPercentages {
  ch4Pct: number;
  c2h4Pct: number;
  c2h2Pct: number;
}

export interface DuvalClassification {
  zone: DuvalZone;
  percentages: DuvalPercentages;
  totalPpm: number;
}

/**
 * Computes normalized Duval Triangle 1 coordinates (`%CH4`, `%C2H4`, `%C2H2`)
 * from gas concentrations in ppm. Returns `null` when any of the three gases
 * is unavailable or their sum `S = CH4 + C2H4 + C2H2` is zero.
 *
 * Spec: physics-spec.md 4.3. Tag: verified [S22, S23, S24].
 */
export function duvalPercentages(
  ch4: number | null | undefined,
  c2h4: number | null | undefined,
  c2h2: number | null | undefined,
): DuvalPercentages | null {
  if (
    ch4 === undefined ||
    ch4 === null ||
    c2h4 === undefined ||
    c2h4 === null ||
    c2h2 === undefined ||
    c2h2 === null
  ) {
    return null;
  }
  if (
    !Number.isFinite(ch4) ||
    ch4 < 0 ||
    !Number.isFinite(c2h4) ||
    c2h4 < 0 ||
    !Number.isFinite(c2h2) ||
    c2h2 < 0
  ) {
    throw new ValidationError('Duval Triangle 1 gas concentrations must be finite numbers >= 0', {
      ch4,
      c2h4,
      c2h2,
    });
  }
  const s = ch4 + c2h4 + c2h2;
  if (!(s > 0)) {
    return null;
  }
  return {
    ch4Pct: (100 * ch4) / s,
    c2h4Pct: (100 * c2h4) / s,
    c2h2Pct: (100 * c2h2) / s,
  };
}

/**
 * Classifies normalized percentages (`%CH4`, `%C2H4`, `%C2H2`) into a Duval
 * Triangle 1 zone. `PD` (`%CH4 >= 98`) is checked before `T1` because `%CH4 >= 98`
 * also satisfies `%C2H4 < 20 && %C2H2 < 4`.
 *
 * Spec: physics-spec.md 4.3. Tag: verified [S22, S23, S24].
 */
export function classifyDuvalZone(p: DuvalPercentages): DuvalZone {
  const { ch4Pct, c2h4Pct, c2h2Pct } = p;
  if (
    !Number.isFinite(ch4Pct) ||
    ch4Pct < 0 ||
    !Number.isFinite(c2h4Pct) ||
    c2h4Pct < 0 ||
    !Number.isFinite(c2h2Pct) ||
    c2h2Pct < 0
  ) {
    throw new ValidationError('Duval Triangle 1 percentages must be finite numbers >= 0', { ...p });
  }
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
 * Classifies `CH4`, `C2H4`, and `C2H2` concentrations (ppm) using Duval Triangle 1.
 * Returns `null` if any gas is missing/null or the three-gas sum is zero.
 *
 * Spec: physics-spec.md 4.3. Tag: verified [S22, S23, S24].
 */
export function classifyDuvalTriangle1(
  ch4: number | null | undefined,
  c2h4: number | null | undefined,
  c2h2: number | null | undefined,
): DuvalClassification | null {
  const percentages = duvalPercentages(ch4, c2h4, c2h2);
  if (percentages === null) return null;
  return {
    zone: classifyDuvalZone(percentages),
    percentages,
    totalPpm: ch4! + c2h4! + c2h2!,
  };
}

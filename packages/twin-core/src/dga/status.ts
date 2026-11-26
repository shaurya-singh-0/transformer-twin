/**
 * IEEE C57.104-2019 per-gas status classifier (physics-spec.md section 4.1, ADR-7).
 */
import type { DgaStatus } from '@twin/shared';
import { DGA_ANY_INCREASE, DGA_ANY_INCREASING_RATE } from '../config';
import type { GasThresholdConfig } from './params';
import type { GasRateRegression } from './rate';

export interface GasStatusResult {
  status: DgaStatus | null;
  t1Exceeded: boolean | null;
  t2Exceeded: boolean | null;
  t3Exceeded: boolean | null;
  t4Exceeded: boolean | null;
  rateLowerBoundPerYear: number | null;
  unavailableFlags: string[];
}

/**
 * Evaluates C57.104-2019 Tables 1 to 4 for one dissolved gas.
 *
 * - Table 1 (`90th percentile`): `ppm > table1`
 * - Table 2 (`95th percentile`): `ppm > table2`
 * - Table 3 (`change since previous sample`): `delta > table3`, or `delta > 0` for `C2H2` (`any_increase`)
 * - Table 4 (`gassing rate`, ADR-7): `slope - z * SE > table4`, or `> 0` for `C2H2` (`any_increasing_rate`)
 *
 * Status 3 when Table 2 or Table 4 fails; Status 2 when Table 1 or Table 3 fails
 * while Tables 2 and 4 pass; Status 1 when all four tables pass. If any cell in
 * Tables 1 to 4 is blank (`unavailable`), returns `status: null` with flags.
 *
 * Spec: physics-spec.md 4.1; ADR-7. Tag: verified (tables) / ours (ADR-7 rate confidence bound).
 */
export function evaluateGasStatus(
  ppm: number,
  prevPpm: number | null,
  rate: GasRateRegression | null,
  thresholds: GasThresholdConfig,
  rateZScore: number,
): GasStatusResult {
  if (!thresholds.ok) {
    return {
      status: null,
      t1Exceeded: null,
      t2Exceeded: null,
      t3Exceeded: null,
      t4Exceeded: null,
      rateLowerBoundPerYear:
        rate === null ? null : rate.slopePerYear - rateZScore * rate.slopeSePerYear,
      unavailableFlags: thresholds.flags,
    };
  }

  const t1Exceeded = ppm > thresholds.table1;
  const t2Exceeded = ppm > thresholds.table2;

  let t3Exceeded = false;
  if (prevPpm !== null) {
    const delta = ppm - prevPpm;
    t3Exceeded = thresholds.table3 === DGA_ANY_INCREASE ? delta > 0 : delta > thresholds.table3;
  }

  let t4Exceeded = false;
  let rateLowerBoundPerYear: number | null = null;
  if (rate !== null) {
    rateLowerBoundPerYear = rate.slopePerYear - rateZScore * rate.slopeSePerYear;
    t4Exceeded =
      thresholds.table4 === DGA_ANY_INCREASING_RATE
        ? rateLowerBoundPerYear > 0
        : rateLowerBoundPerYear > thresholds.table4;
  }

  let status: DgaStatus;
  if (t2Exceeded || t4Exceeded) {
    status = 3;
  } else if (t1Exceeded || t3Exceeded) {
    status = 2;
  } else {
    status = 1;
  }

  return {
    status,
    t1Exceeded,
    t2Exceeded,
    t3Exceeded,
    t4Exceeded,
    rateLowerBoundPerYear,
    unavailableFlags: [],
  };
}

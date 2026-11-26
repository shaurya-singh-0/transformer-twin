/**
 * Total Dissolved Combustible Gas (TDCG), physics-spec.md section 4.2.
 */
import type { GasKey } from '@twin/shared';

/** The six combustible gases included in TDCG (excludes CO2). */
export const COMBUSTIBLE_GASES = ['H2', 'CH4', 'C2H6', 'C2H4', 'C2H2', 'CO'] as const;

/**
 * Computes Total Dissolved Combustible Gas in ppm (`H2 + CH4 + C2H6 + C2H4 + C2H2 + CO`).
 * Excludes `CO2`. Returns `null` if any combustible gas has not been sampled
 * (build plan section 6: missing data is `null`, never 0).
 *
 * Spec: physics-spec.md 4.2. Tag: verified [S5].
 */
export function computeTdcg(
  gases: Partial<Record<GasKey, number | null | undefined>>,
): number | null {
  let sum = 0;
  for (const gas of COMBUSTIBLE_GASES) {
    const value = gases[gas];
    if (value === undefined || value === null) {
      return null;
    }
    sum += value;
  }
  return sum;
}

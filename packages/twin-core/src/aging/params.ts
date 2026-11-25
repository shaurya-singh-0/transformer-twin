import { type AssetConfig, type PaperType, ValidationError } from '@twin/shared';
import { type Resolved, resolveNumbers } from '../config/params';

export interface AgingParams {
  paperType: PaperType;
  /** TUP: the 15000 in `exp(15000/383 - 15000/(theta_h + 273))` (K). */
  tupExpConstK: number;
  /** TUP: the 383 in the formula (K). */
  tupRefTempK: number;
  /** TUP: the 273 in the formula (K). */
  tupOffsetK: number;
  /** TUP reference hot-spot, 110 C. */
  tupReferenceC: number;
  /** NORMAL reference hot-spot, 98 C. */
  normalReferenceC: number;
  /** NORMAL: hot-spot rise that doubles the aging rate, 6 K. */
  normalDoublingK: number;
  /** L_normal: normal insulation life (hours). */
  lNormalH: number;
  /** Life already consumed at the start of the run (percent). */
  initialLifeConsumedPct: number;
}

/**
 * Reads the aging parameters (physics-spec.md section 3).
 *
 * Enforces the spec's rule to use 273 and 383 together: the TUP reference temperature
 * minus the offset must equal the TUP reference hot-spot (383 - 273 = 110), otherwise
 * F_AA would not be 1 at the reference. Throws `ValidationError` if not.
 *
 * Flag `aging.lNormal.assumedForNormalPaper` is returned for NORMAL paper when L_normal
 * is our assumption, because the spec gives 180,000 h only for the 110 C reference.
 */
export function resolveAgingParams(cfg: AssetConfig): Resolved<AgingParams> {
  const r = resolveNumbers(cfg, {
    tupExpConstK: { key: 'aging.tup.expConstK', min: 0, exclusiveMin: true },
    tupRefTempK: { key: 'aging.tup.refTempK', min: 0, exclusiveMin: true },
    tupOffsetK: { key: 'aging.tup.offsetK' },
    tupReferenceC: { key: 'aging.tup.referenceHotSpotC' },
    normalReferenceC: { key: 'aging.normal.referenceHotSpotC' },
    normalDoublingK: { key: 'aging.normal.doublingK', min: 0, exclusiveMin: true },
    lNormalH: { key: 'aging.lNormalH', min: 0, exclusiveMin: true },
    initialLifeConsumedPct: { key: 'aging.initialLifeConsumedPct', min: 0 },
  });
  if (!r.ok) return r;

  const v = r.value;
  if (Math.abs(v.tupRefTempK - v.tupOffsetK - v.tupReferenceC) > 1e-9) {
    throw new ValidationError(
      'TUP aging constants are inconsistent: refTempK - offsetK must equal the reference hot-spot (273 and 383 go together)',
      { refTempK: v.tupRefTempK, offsetK: v.tupOffsetK, referenceC: v.tupReferenceC },
    );
  }

  const flags: string[] = [];
  if (cfg.paperType === 'NORMAL' && cfg.params['aging.lNormalH']?.tag === 'ours') {
    flags.push('aging.lNormal.assumedForNormalPaper');
  }
  return { ok: true, flags, value: { paperType: cfg.paperType, ...v } };
}

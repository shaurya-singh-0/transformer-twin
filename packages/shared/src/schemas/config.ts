import { z } from 'zod';
import { AssetIdSchema, SourceTagSchema } from './common';

/**
 * One configuration value with provenance (build plan principle 5 and section 6).
 *
 * A blank cell in the spec is represented as `value: null` ("unavailable"). The
 * loader turns that into a `null` output plus a flag; nobody guesses a value.
 */
export const ConfigParamSchema = z.object({
  value: z.union([z.number(), z.string(), z.boolean()]).nullable(),
  unit: z.string().optional(),
  /** Spec section, standard reference, or "assumption (ours)". */
  source: z.string().min(1),
  tag: SourceTagSchema,
});
export type ConfigParam = z.infer<typeof ConfigParamSchema>;

/** True when the parameter is blank and dependent outputs must be `null` plus a flag. */
export function isUnavailable(param: ConfigParam): boolean {
  return param.value === null;
}

export const PAPER_TYPES = ['TUP', 'NORMAL'] as const;
export const PaperTypeSchema = z.enum(PAPER_TYPES);
export type PaperType = z.infer<typeof PaperTypeSchema>;

/**
 * Static description of one transformer.
 *
 * The named fields are the selectors the plan calls out (spec section 10 defaults:
 * TUP paper, ONAF, outdoor, O2/N2 <= 0.2, unknown age). Their allowed values are
 * defined by physics-spec.md, so they are plain strings here and W1/W2 narrow them
 * with a contract-change note. All numeric parameters live in `params`, keyed by a
 * dotted name, so adding one never changes the contract.
 */
export const AssetConfigSchema = z.object({
  assetId: AssetIdSchema,
  name: z.string().min(1),
  paperType: PaperTypeSchema,
  cooling: z.string().min(1),
  installation: z.string().min(1),
  o2n2Basis: z.string().min(1),
  ageClass: z.string().min(1),
  params: z.record(z.string(), ConfigParamSchema),
});
export type AssetConfig = z.infer<typeof AssetConfigSchema>;

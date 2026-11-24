import { z } from 'zod';
import { SourceTagSchema } from './common';

/**
 * "Explain this number": the formula, inputs, thresholds and sources behind one
 * metric. Every source carries a `verified` or `ours` tag.
 */
export const ExplainEntrySchema = z.object({
  metricId: z.string().min(1),
  label: z.string().min(1),
  value: z.union([z.number(), z.string()]),
  unit: z.string().optional(),
  /** Human-readable formula. */
  formula: z.string().min(1),
  inputs: z.record(z.string(), z.union([z.number(), z.string()])),
  thresholds: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
  sources: z.array(z.object({ ref: z.string().min(1), tag: SourceTagSchema })),
});
export type ExplainEntry = z.infer<typeof ExplainEntrySchema>;

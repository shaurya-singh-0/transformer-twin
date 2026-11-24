import { z } from 'zod';
import { AssetIdSchema, IsoTimestampSchema } from './common';

/**
 * Opaque, JSON-safe twin state. `twin-core` owns the content of `state`; everyone
 * else stores and passes it back unchanged. Bump `version` when the layout changes.
 */
export const TwinSnapshotSchema = z.object({
  version: z.literal(1),
  assetId: AssetIdSchema,
  /** Time of the last processed reading; `null` before the first step. */
  ts: IsoTimestampSchema.nullable(),
  state: z.record(z.string(), z.unknown()),
});
export type TwinSnapshot = z.infer<typeof TwinSnapshotSchema>;

export const WhatIfScenarioSchema = z.object({
  loadK: z.number().nonnegative(),
  ambientC: z.number(),
  durationMin: z.number().positive(),
});
export type WhatIfScenario = z.infer<typeof WhatIfScenarioSchema>;

export const WhatIfResultSchema = z.object({
  trace: z.array(
    z.object({
      tMin: z.number().nonnegative(),
      topOilC: z.number(),
      hotSpotC: z.number(),
      faa: z.number().nonnegative(),
    }),
  ),
  steady: z.object({
    topOilC: z.number(),
    hotSpotC: z.number(),
    faa: z.number().nonnegative(),
  }),
  /** Highest load that keeps the hot-spot within its limit. `null` = not available. */
  headroomLoadK: z.number().nullable(),
  /** Remaining life in hours if the scenario continued. `null` = not available. */
  rulHoursAtRate: z.number().nullable(),
});
export type WhatIfResult = z.infer<typeof WhatIfResultSchema>;

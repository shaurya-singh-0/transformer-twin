import { z } from 'zod';
import { AssetIdSchema, GasKeySchema, IsoTimestampSchema } from './common';

/**
 * What a gateway (the simulator) sends. Only sensor-style values: the hot-spot
 * temperature is deliberately absent because it is virtual, computed by the twin
 * (build plan principle 7).
 */
export const ReadingSchema = z.object({
  assetId: AssetIdSchema,
  /** Simulated clock time. */
  ts: IsoTimestampSchema,
  /** Load in per unit of rated load. */
  loadK: z.number().nonnegative(),
  ambientC: z.number(),
  /** Measured top-oil temperature. `null` = sensor dropout. */
  topOilC: z.number().nullable(),
  /** Dissolved gas in ppm. A missing key means the gas was not sampled this tick. */
  gas: z.partialRecord(GasKeySchema, z.number().nonnegative().nullable()),
  /** Partial discharge. `null` = no PD data this tick. */
  pd: z
    .object({
      qPc: z.number().nonnegative(),
      rateHz: z.number().nonnegative().optional(),
    })
    .nullable(),
});
export type Reading = z.infer<typeof ReadingSchema>;

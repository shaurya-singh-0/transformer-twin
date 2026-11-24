import { z } from 'zod';
import {
  AssetIdSchema,
  DgaStatusSchema,
  DuvalZoneSchema,
  GasKeySchema,
  IsoTimestampSchema,
} from './common';

export const HEALTH_BANDS = ['very_good', 'good', 'fair', 'poor', 'very_poor'] as const;
export const HealthBandSchema = z.enum(HEALTH_BANDS);
export type HealthBand = z.infer<typeof HealthBandSchema>;

/** Health scores and sub-scores are on a 0 to 100 scale (higher is healthier). */
const Score = z.number().min(0).max(100);

/**
 * What the twin computes for one tick. `null` means "not available" (blank
 * parameter, dropout or insufficient data), never zero. The reason is added to
 * `flags` (build plan section 6).
 */
export const TwinOutputSchema = z.object({
  assetId: AssetIdSchema,
  ts: IsoTimestampSchema,
  thermal: z.object({
    topOilModelC: z.number(),
    /** Virtual hot-spot temperature. */
    hotSpotC: z.number(),
    /** Measured minus modelled top-oil. `null` when the measurement is missing. */
    topOilResidualC: z.number().nullable(),
  }),
  aging: z.object({
    /** Aging acceleration factor F_AA. */
    faa: z.number().nonnegative(),
    /** Cumulative loss of life in percent. */
    lolPct: z.number().nonnegative(),
    /** Remaining useful life in hours. */
    rulHours: z.number().nonnegative(),
  }),
  dga: z.object({
    overallStatus: DgaStatusSchema.nullable(),
    perGas: z.partialRecord(
      GasKeySchema,
      z.object({
        ppm: z.number().nonnegative(),
        status: DgaStatusSchema.nullable(),
        /** Rate of change in ppm per year. `null` = not enough samples. */
        ratePerYear: z.number().nullable(),
      }),
    ),
    /** Total dissolved combustible gas in ppm. */
    tdcg: z.number().nonnegative().nullable(),
    duval: DuvalZoneSchema.nullable(),
    /** IEC 60599 ratio cases that match (more than one is possible). */
    iecCases: z.array(z.string()),
  }),
  pd: z.object({
    qPc: z.number().nonnegative().nullable(),
    baselineRatio: z.number().nonnegative().nullable(),
  }),
  health: z.object({
    score: Score,
    band: HealthBandSchema,
    sub: z.object({
      gas: Score,
      thermal: Score,
      life: Score,
      pd: Score,
    }),
    /** Override cap applied to the score (for example acetylene at its limit). */
    cap: z.object({ value: z.number(), reason: z.string() }).nullable(),
  }),
  /** Data-quality and "parameter unavailable" notes, for example `dga.table2.col.unavailable`. */
  flags: z.array(z.string()),
});
export type TwinOutput = z.infer<typeof TwinOutputSchema>;

/**
 * Ids accepted by `explain(out, metricId)` and `/api/assets/:id/explain/:metricId`.
 * Every number the twin outputs has one. Forecast ids are added together with the
 * forecast contract (see docs/contract-changes.md).
 */
export const METRIC_IDS = [
  'thermal.topOilModelC',
  'thermal.hotSpotC',
  'thermal.topOilResidualC',
  'aging.faa',
  'aging.lolPct',
  'aging.rulHours',
  'dga.overallStatus',
  'dga.tdcg',
  'dga.duval',
  'dga.iec',
  'dga.gas.H2',
  'dga.gas.CH4',
  'dga.gas.C2H6',
  'dga.gas.C2H4',
  'dga.gas.C2H2',
  'dga.gas.CO',
  'dga.gas.CO2',
  'pd.qPc',
  'pd.baselineRatio',
  'health.score',
  'health.cap',
  'health.sub.gas',
  'health.sub.thermal',
  'health.sub.life',
  'health.sub.pd',
] as const;
export const MetricIdSchema = z.enum(METRIC_IDS);
export type MetricId = z.infer<typeof MetricIdSchema>;

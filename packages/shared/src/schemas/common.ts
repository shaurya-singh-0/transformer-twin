import { z } from 'zod';

/** Dissolved gases tracked by the twin (build plan section 3). */
export const GAS_KEYS = ['H2', 'CH4', 'C2H6', 'C2H4', 'C2H2', 'CO', 'CO2'] as const;
export const GasKeySchema = z.enum(GAS_KEYS);
export type GasKey = z.infer<typeof GasKeySchema>;

export const LEVELS = ['info', 'warning', 'critical'] as const;
export const LevelSchema = z.enum(LEVELS);
export type Level = z.infer<typeof LevelSchema>;

/**
 * ISO 8601 timestamp with a `Z` or numeric offset. Timestamps come from the
 * simulated clock, never from the wall clock.
 */
export const IsoTimestampSchema = z.iso.datetime({ offset: true });
export type IsoTimestamp = z.infer<typeof IsoTimestampSchema>;

/** Asset identifier, for example `TR-01`. */
export const AssetIdSchema = z.string().min(1);
export type AssetId = z.infer<typeof AssetIdSchema>;

/**
 * Where a number or rule comes from. `verified` = read from a source and
 * recorded in physics-spec.md; `ours` = an assumption made by this project.
 * Build plan section 6.
 */
export const SOURCE_TAGS = ['verified', 'ours'] as const;
export const SourceTagSchema = z.enum(SOURCE_TAGS);
export type SourceTag = z.infer<typeof SourceTagSchema>;

/** DGA condition status (IEEE C57.104 status 1 to 3). `null` = cannot be determined. */
export const DgaStatusSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type DgaStatus = z.infer<typeof DgaStatusSchema>;

/** Duval Triangle 1 fault zones. */
export const DUVAL_ZONES = ['PD', 'T1', 'T2', 'T3', 'D1', 'D2', 'DT'] as const;
export const DuvalZoneSchema = z.enum(DUVAL_ZONES);
export type DuvalZone = z.infer<typeof DuvalZoneSchema>;

/** The five simulator scenarios (build plan section 8, AT1 to AT5). */
export const SCENARIO_IDS = [
  'normal',
  'heatwave',
  'thermal_fault',
  'arcing',
  'cooling_failure',
] as const;
export const ScenarioIdSchema = z.enum(SCENARIO_IDS);
export type ScenarioId = z.infer<typeof ScenarioIdSchema>;

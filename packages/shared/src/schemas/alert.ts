import { z } from 'zod';
import { AssetIdSchema, IsoTimestampSchema, LevelSchema } from './common';

/** Evidence shown in the explain drawer for an alert. */
export const AlertEvidenceSchema = z.object({
  metric: z.string().min(1),
  value: z.number(),
  threshold: z.number(),
  /** Spec section or standard reference for the threshold. */
  sourceRef: z.string().optional(),
});
export type AlertEvidence = z.infer<typeof AlertEvidenceSchema>;

export const AlertEventSchema = z.object({
  id: z.string().min(1),
  assetId: AssetIdSchema,
  ruleId: z.string().min(1),
  level: LevelSchema,
  raisedAt: IsoTimestampSchema,
  ackedAt: IsoTimestampSchema.optional(),
  clearedAt: IsoTimestampSchema.optional(),
  message: z.string().min(1),
  evidence: AlertEvidenceSchema,
});
export type AlertEvent = z.infer<typeof AlertEventSchema>;

/** Alert state machine: raised, then acknowledged, then cleared (build plan W4). */
export const ALERT_STATES = ['raised', 'acknowledged', 'cleared'] as const;
export const AlertStateSchema = z.enum(ALERT_STATES);
export type AlertState = z.infer<typeof AlertStateSchema>;

/** Derives the state from the timestamps. A cleared alert stays cleared even if it was acknowledged. */
export function alertState(alert: Pick<AlertEvent, 'ackedAt' | 'clearedAt'>): AlertState {
  if (alert.clearedAt !== undefined) return 'cleared';
  if (alert.ackedAt !== undefined) return 'acknowledged';
  return 'raised';
}

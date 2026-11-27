import { makeAlertEvent } from '@twin/shared/mocks';
import { describe, expect, it } from 'vitest';
import {
  computeAlarmHealthSummary,
  findFlagTooltip,
  formatNumber,
  formatUtcTimestamp,
  getDgaStatusMeta,
} from './format';

describe('format helpers', () => {
  it('formats numbers and renders Not available for null/NaN', () => {
    expect(formatNumber(71.34, 1)).toBe('71.3');
    expect(formatNumber(null, 1)).toBe('Not available');
    expect(formatNumber(undefined, 1)).toBe('Not available');
    expect(formatNumber(Number.NaN, 1)).toBe('Not available');
  });

  it('formats UTC timestamps stably', () => {
    expect(formatUtcTimestamp('2026-01-15T12:05:00.000Z')).toBe('2026-01-15 12:05 UTC');
    expect(formatUtcTimestamp(null)).toBe('—');
  });

  it('maps DGA statuses including null unavailable', () => {
    expect(getDgaStatusMeta(1).shortLabel).toBe('S1 Normal');
    expect(getDgaStatusMeta(2).shortLabel).toBe('S2 Caution');
    expect(getDgaStatusMeta(3).shortLabel).toBe('S3 Action');
    expect(getDgaStatusMeta(null).label).toBe('Not available');
  });

  it('extracts flag hints for tooltips', () => {
    expect(findFlagTooltip(['reading.topOilC.dropout'], ['topOilC'], 'fallback')).toContain(
      'reading.topOilC.dropout',
    );
    expect(findFlagTooltip([], ['topOilC'], 'fallback')).toBe('fallback');
  });

  it('computes alarm health summary including flood and stale counts', () => {
    const now = '2026-01-17T12:00:00.000Z';
    const alerts = [
      makeAlertEvent({
        id: 'a1',
        level: 'warning',
        raisedAt: '2026-01-17T11:55:00.000Z',
      }),
      makeAlertEvent({
        id: 'a2',
        level: 'critical',
        raisedAt: '2026-01-15T10:00:00.000Z', // > 24h open -> stale
        ackedAt: '2026-01-15T10:05:00.000Z',
      }),
      makeAlertEvent({
        id: 'a3',
        level: 'info',
        raisedAt: '2026-01-17T11:52:00.000Z',
        clearedAt: '2026-01-17T11:58:00.000Z',
      }),
    ];

    const summary = computeAlarmHealthSummary(alerts, now);
    expect(summary.total).toBe(3);
    expect(summary.openCount).toBe(2);
    expect(summary.raisedCount).toBe(1);
    expect(summary.acknowledgedCount).toBe(1);
    expect(summary.clearedCount).toBe(1);
    expect(summary.last10MinCount).toBe(2);
    expect(summary.floodActive).toBe(false);
    expect(summary.staleCount).toBe(1);
    expect(summary.prioritySplit).toEqual({ critical: 1, warning: 1, info: 1 });
  });
});

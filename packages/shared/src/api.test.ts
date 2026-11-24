import { describe, expect, it } from 'vitest';
import {
  makeAlertEvent,
  makeHistoryResponse,
  makeReading,
  makeSimStatus,
  makeTick,
  makeWhatIfResult,
} from './mocks';
import { apiPaths, apiRoutePatterns } from './paths';
import {
  AlertsQuerySchema,
  HistoryQuerySchema,
  HistoryResponseSchema,
  IngestBatchRequestSchema,
  MAX_HISTORY_POINTS,
  SimScenarioRequestSchema,
  SimSpeedRequestSchema,
  StateQuerySchema,
  StateResponseSchema,
} from './schemas/api';
import { WhatIfResultSchema } from './schemas/whatif';
import { formatSseEvent, parseStreamEvent, STREAM_EVENT_TYPES } from './sse';

describe('history query', () => {
  const from = '2026-01-14T12:00:00.000Z';
  const to = '2026-01-15T12:00:00.000Z';

  it('coerces points from a query string', () => {
    const q = HistoryQuerySchema.parse({ from, to, points: '500' });
    expect(q.points).toBe(500);
  });

  it('makes points optional', () => {
    expect(HistoryQuerySchema.parse({ from, to }).points).toBeUndefined();
  });

  it('rejects too many, zero or fractional points', () => {
    for (const points of [MAX_HISTORY_POINTS + 1, 0, 1.5]) {
      expect(HistoryQuerySchema.safeParse({ from, to, points }).success).toBe(false);
    }
  });

  it('rejects from after to', () => {
    const result = HistoryQuerySchema.safeParse({ from: to, to: from });
    expect(result.success).toBe(false);
  });

  it('validates a history response', () => {
    expect(HistoryResponseSchema.safeParse(makeHistoryResponse()).success).toBe(true);
  });
});

describe('other request and response schemas', () => {
  it('state query: at is optional but must be ISO', () => {
    expect(StateQuerySchema.safeParse({}).success).toBe(true);
    expect(StateQuerySchema.safeParse({ at: '2026-01-15T12:00:00Z' }).success).toBe(true);
    expect(StateQuerySchema.safeParse({ at: 'noon' }).success).toBe(false);
  });

  it('state response is a tick (reading plus output)', () => {
    expect(StateResponseSchema.safeParse(makeTick()).success).toBe(true);
    expect(StateResponseSchema.safeParse({ output: makeTick().output }).success).toBe(false);
  });

  it('alerts query accepts the open filter and rejects unknown ones', () => {
    expect(AlertsQuerySchema.safeParse({ state: 'open', level: 'critical' }).success).toBe(true);
    expect(AlertsQuerySchema.safeParse({ state: 'resolved' }).success).toBe(false);
  });

  it('batch ingest needs at least one reading', () => {
    expect(IngestBatchRequestSchema.safeParse({ readings: [] }).success).toBe(false);
    expect(IngestBatchRequestSchema.safeParse({ readings: [makeReading()] }).success).toBe(true);
  });

  it('simulator control: scenario ids and positive speed', () => {
    expect(SimScenarioRequestSchema.safeParse({ scenario: 'arcing', seed: 7 }).success).toBe(true);
    expect(SimScenarioRequestSchema.safeParse({ scenario: 'meltdown' }).success).toBe(false);
    expect(SimSpeedRequestSchema.safeParse({ ticksPerSecond: 0 }).success).toBe(false);
    expect(SimSpeedRequestSchema.safeParse({ ticksPerSecond: 30 }).success).toBe(true);
  });

  it('what-if result', () => {
    expect(WhatIfResultSchema.safeParse(makeWhatIfResult()).success).toBe(true);
    expect(
      WhatIfResultSchema.safeParse(makeWhatIfResult({ headroomLoadK: null, rulHoursAtRate: null }))
        .success,
    ).toBe(true);
  });
});

describe('paths', () => {
  it('builds paths that match the route patterns', () => {
    expect(apiPaths.state('TR-01')).toBe('/api/assets/TR-01/state');
    expect(apiRoutePatterns.state).toBe('/api/assets/:id/state');
    expect(apiPaths.explain('TR-01', 'thermal.hotSpotC')).toBe(
      '/api/assets/TR-01/explain/thermal.hotSpotC',
    );
    expect(apiRoutePatterns.explain).toBe('/api/assets/:id/explain/:metricId');
    expect(apiPaths.ackAlert('alr-1')).toBe('/api/alerts/alr-1/ack');
  });

  it('url-encodes path parameters', () => {
    expect(apiPaths.asset('TR 01/x')).toBe('/api/assets/TR%2001%2Fx');
  });

  it('has a pattern for every path', () => {
    expect(Object.keys(apiRoutePatterns).sort()).toEqual(Object.keys(apiPaths).sort());
  });
});

describe('live feed (SSE)', () => {
  it('formats and parses a tick event', () => {
    const tick = makeTick();
    const frame = formatSseEvent({ type: 'tick', data: tick });
    expect(frame.startsWith('event: tick\ndata: ')).toBe(true);
    expect(frame.endsWith('\n\n')).toBe(true);

    const data = frame.split('\n')[1]!.slice('data: '.length);
    expect(parseStreamEvent('tick', data)).toEqual({ type: 'tick', data: tick });
  });

  it('round-trips alert and sim events', () => {
    const alert = makeAlertEvent({ ackedAt: '2026-01-15T12:10:00.000Z' });
    expect(parseStreamEvent('alert', JSON.stringify(alert))).toEqual({
      type: 'alert',
      data: alert,
    });
    const sim = makeSimStatus();
    expect(parseStreamEvent('sim', JSON.stringify(sim))).toEqual({ type: 'sim', data: sim });
  });

  it('rejects unknown event types and malformed data', () => {
    expect(() => parseStreamEvent('ping', '{}')).toThrow();
    expect(() => parseStreamEvent('tick', '{"reading":1}')).toThrow();
    expect(() => parseStreamEvent('tick', 'not json')).toThrow();
  });

  it('lists the event types', () => {
    expect(STREAM_EVENT_TYPES).toEqual(['tick', 'alert', 'sim']);
  });
});

import { type Tick } from '@twin/shared';
import { makeReading, makeTwinOutput } from '@twin/shared/mocks';
import { describe, expect, it } from 'vitest';
import { downsampleTicks } from './history';
import { InMemoryStore } from './memory';

function makeTickSeries(count: number, stepMin = 5, startIso = '2026-01-15T00:00:00.000Z'): Tick[] {
  const startMs = Date.parse(startIso);
  const ticks: Tick[] = [];
  for (let i = 0; i < count; i += 1) {
    const ts = new Date(startMs + i * stepMin * 60_000).toISOString();
    const hotSpotC = i === 123 ? 132 : 85 + (i % 10);
    ticks.push({
      reading: makeReading({ ts, loadK: 0.8, ambientC: 25 }),
      output: makeTwinOutput({
        ts,
        thermal: { topOilModelC: 60, hotSpotC, topOilResidualC: 1.0 },
      }),
    });
  }
  return ticks;
}

describe('history downsampling', () => {
  it('clamps bucket width to the actual data range when requested range is much wider', async () => {
    const ticks = makeTickSeries(4000);
    const points = downsampleTicks(
      ticks,
      '2000-01-01T00:00:00.000Z',
      '2100-01-01T00:00:00.000Z',
      200,
    );
    expect(points.length).toBe(200);
    expect(Math.max(...points.map((p) => p.hotSpotC))).toBe(132);

    const monthPoints = downsampleTicks(
      ticks,
      '2026-01-01T00:00:00.000Z',
      '2026-02-01T00:00:00.000Z',
      50,
    );
    expect(monthPoints.length).toBe(50);

    // Also verify via InMemoryStore.getHistory end-to-end
    const store = new InMemoryStore();
    for (const t of ticks) {
      await store.persistTickStep({
        assetId: 'TR-01',
        reading: t.reading,
        output: t.output,
        raisedAlerts: [],
        clearedAlerts: [],
        snapshot: {
          assetId: 'TR-01',
          ts: t.reading.ts,
          twinSnapshot: { version: 1, assetId: 'TR-01', ts: t.reading.ts, state: {} },
          alertState: {
            nextSeq: 1,
            startedAt: t.reading.ts,
            lastTs: t.reading.ts,
            rules: {},
            openByRule: {},
            history: [],
          },
        },
      });
    }
    const wideRes = await store.getHistory('TR-01', {
      from: '2000-01-01T00:00:00.000Z',
      to: '2100-01-01T00:00:00.000Z',
      points: 200,
    });
    expect(wideRes.points.length).toBe(200);
    expect(Math.max(...wideRes.points.map((p) => p.hotSpotC))).toBe(132);
  });
});

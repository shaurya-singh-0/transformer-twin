import { ExplainEntrySchema, METRIC_IDS, NotFoundError } from '@twin/shared';
import { makeArcingTwinOutput, makeUnavailableTwinOutput } from '@twin/shared/mocks';
import { describe, expect, it } from 'vitest';
import { buildAssetConfig } from '../config';
import { createTwin } from '../twin';
import { explain } from './index';

describe('explain registry', () => {
  it('generates a valid ExplainEntry for every MetricId on a live twin output', () => {
    const twin = createTwin(buildAssetConfig());
    let out = twin.step(
      {
        assetId: 'TR-01',
        ts: '2026-01-15T12:00:00.000Z',
        loadK: 0.9,
        ambientC: 25,
        topOilC: 60,
        gas: { H2: 20, CH4: 10, C2H6: 5, C2H4: 10, C2H2: 0, CO: 120, CO2: 1000 },
        pd: { qPc: 30 },
      },
      5,
    );
    // Feed 6 rising samples so forecast.gasTimeToLimit and forecast.healthTrend populate too.
    for (let i = 1; i <= 6; i += 1) {
      out = twin.step(
        {
          assetId: 'TR-01',
          ts: `2026-01-15T12:${String(i * 5).padStart(2, '0')}:00.000Z`,
          loadK: 0.9 + i * 0.02,
          ambientC: 25,
          topOilC: 61 + i,
          gas: { H2: 20, CH4: 10 + i * 2, C2H6: 5, C2H4: 10 + i * 5, C2H2: 0, CO: 120, CO2: 1000 },
          pd: { qPc: 30 },
        },
        5,
      );
    }

    for (const metricId of METRIC_IDS) {
      const entry = explain(out, metricId);
      expect(ExplainEntrySchema.safeParse(entry).success).toBe(true);
      expect(entry.metricId).toBe(metricId);
      expect(entry.sources.length).toBeGreaterThan(0);
    }

    expect(explain(out, 'forecast.gasTimeToLimit').inputs['soonestGas']).toBe('C2H4');
  });

  it('explains capped arcing outputs and unavailable/dropout outputs without inventing zeros', () => {
    const arcing = makeArcingTwinOutput();
    const capEntry = explain(arcing, 'health.cap');
    expect(capEntry.value).toBe(25);
    expect(explain(arcing, 'dga.duval').value).toBe('D2');
    expect(explain(arcing, 'dga.iec').value).toBe('D2');

    const unavailable = makeUnavailableTwinOutput();
    expect(explain(unavailable, 'thermal.topOilResidualC').value).toBe('unavailable');
    expect(explain(unavailable, 'dga.overallStatus').value).toBe('unavailable');
    expect(explain(unavailable, 'dga.tdcg').value).toBe('unavailable');
    expect(explain(unavailable, 'pd.qPc').value).toBe('unavailable');
    expect(explain(unavailable, 'forecast.rulHoursProjected').value).toBe('unavailable');
  });

  it('throws NotFoundError for unknown metricId', () => {
    expect(() => explain(makeArcingTwinOutput(), 'unknown.metric')).toThrow(NotFoundError);
  });
});

import {
  type TwinCoreApi,
  TwinOutputSchema,
  TwinSnapshotSchema,
  UnavailableParameterError,
  ValidationError,
} from '@twin/shared';
import { describe, expect, it } from 'vitest';
import { buildAssetConfig } from './config';
import { explain } from './explain';
import { whatIf } from './forecast';
import { createTwin, restoreTwin } from './twin';

// Compile-time check that twin-core implements the frozen TwinCoreApi contract.
const twinCoreApi: TwinCoreApi = { createTwin, restoreTwin, whatIf, explain };

describe('createTwin & restoreTwin (TwinCoreApi)', () => {
  it('runs normal ticks in very_good health with empty flags', () => {
    const twin = twinCoreApi.createTwin(buildAssetConfig());
    const out = twin.step(
      {
        assetId: 'TR-01',
        ts: '2026-01-15T12:00:00.000Z',
        loadK: 0.85,
        ambientC: 20,
        topOilC: 54,
        gas: { H2: 12, CH4: 8, C2H6: 6, C2H4: 3, C2H2: 0, CO: 150, CO2: 1200 },
        pd: { qPc: 35, rateHz: 12 },
      },
      5,
    );
    expect(TwinOutputSchema.safeParse(out).success).toBe(true);
    expect(out.health.band).toBe('very_good');
    expect(out.thermal.hotSpotC).toBeLessThan(120);
    expect(out.flags).toEqual([]);
  });

  it('progresses thermal fault (T3 + cap 45) and arcing event (D2 + cap 25)', () => {
    const twin = createTwin(buildAssetConfig());
    let out = twin.step(
      {
        assetId: 'TR-01',
        ts: '2026-01-15T12:00:00.000Z',
        loadK: 0.9,
        ambientC: 25,
        topOilC: 60,
        gas: { H2: 15, CH4: 10, C2H6: 5, C2H4: 8, C2H2: 0, CO: 150, CO2: 1200 },
        pd: { qPc: 35 },
      },
      5,
    );

    // Thermal fault: C2H4 and CH4 climb into T3 Status 3 -> cap 45.
    for (let i = 1; i <= 6; i += 1) {
      out = twin.step(
        {
          assetId: 'TR-01',
          ts: `2026-01-15T12:${String(i * 5).padStart(2, '0')}:00.000Z`,
          loadK: 0.9,
          ambientC: 25,
          topOilC: 60,
          gas: {
            H2: 20 + i * 5,
            CH4: 20 + i * 6,
            C2H6: 10 + i * 2,
            C2H4: 30 + i * 15,
            C2H2: 1,
            CO: 160,
            CO2: 1200,
          },
          pd: { qPc: 35 },
        },
        5,
      );
    }
    expect(out.dga.overallStatus).toBe(3);
    expect(out.dga.duval).toBe('T3');
    expect(out.health.cap?.value).toBe(45);
    expect(out.health.score).toBeLessThanOrEqual(45);

    // Arcing event: sudden C2H2 + H2 + PD burst -> D2 + cap 25.
    out = twin.step(
      {
        assetId: 'TR-01',
        ts: '2026-01-15T12:35:00.000Z',
        loadK: 0.9,
        ambientC: 25,
        topOilC: 62,
        gas: { H2: 450, CH4: 120, C2H6: 25, C2H4: 130, C2H2: 150, CO: 200, CO2: 1300 },
        pd: { qPc: 5200, rateHz: 300 },
      },
      5,
    );
    expect(out.dga.duval).toBe('D2');
    expect(out.health.cap?.value).toBe(25);
    expect(out.health.score).toBeLessThanOrEqual(25);
  });

  it('round-trips JSON-safe snapshots identically through restoreTwin', () => {
    const twin = createTwin(buildAssetConfig());
    const r1 = {
      assetId: 'TR-01',
      ts: '2026-01-15T12:00:00.000Z',
      loadK: 0.8,
      ambientC: 20,
      topOilC: 50,
      gas: { H2: 12, CH4: 8, C2H6: 6, C2H4: 3, C2H2: 0, CO: 150, CO2: 1200 },
      pd: { qPc: 35 },
    };
    const r2 = {
      ...r1,
      ts: '2026-01-15T12:05:00.000Z',
      loadK: 1.0,
      gas: { H2: 14, CH4: 9, C2H6: 6, C2H4: 4, C2H2: 0, CO: 155, CO2: 1210 },
      pd: { qPc: 38 },
    };
    twin.step(r1, 5);
    const jsonSnap = JSON.parse(JSON.stringify(twin.snapshot()));
    expect(TwinSnapshotSchema.safeParse(jsonSnap).success).toBe(true);

    const restored = restoreTwin(jsonSnap);
    expect(restored.step(r2, 5)).toEqual(twin.step(r2, 5));
  });

  it('propagates dropout, NORMAL-paper, and blank-DGA flags, and rejects blank thermal config', () => {
    expect(() => createTwin(buildAssetConfig({ cooling: 'ONAN' }))).toThrow(
      UnavailableParameterError,
    );

    const normalPaperTwin = createTwin(
      buildAssetConfig({ paperType: 'NORMAL', o2n2Basis: 'gt_0.2' }),
    );
    const out = normalPaperTwin.step(
      {
        assetId: 'TR-01',
        ts: '2026-01-15T12:00:00.000Z',
        loadK: 0.8,
        ambientC: 20,
        topOilC: null,
        gas: { H2: 10 },
        pd: null,
      },
      5,
    );
    expect(out.thermal.topOilResidualC).toBeNull();
    expect(out.dga.overallStatus).toBeNull();
    expect(out.flags).toContain('aging.lNormal.assumedForNormalPaper');
    expect(out.flags).toContain('reading.topOilC.dropout');
    expect(out.flags).toContain('pd.sample.missing');
    expect(out.flags).toContain('dga.table2.col.unavailable');
  });

  it('validates config, reading assetId, dtMin, and snapshot integrity', () => {
    const twin = createTwin(buildAssetConfig());
    expect(() =>
      twin.step(
        {
          assetId: 'TR-99',
          ts: '2026-01-15T12:00:00.000Z',
          loadK: 0.8,
          ambientC: 20,
          topOilC: 50,
          gas: {},
          pd: null,
        },
        5,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      twin.step(
        {
          assetId: 'TR-01',
          ts: '2026-01-15T12:00:00.000Z',
          loadK: 0.8,
          ambientC: 20,
          topOilC: 50,
          gas: {},
          pd: null,
        },
        0,
      ),
    ).toThrow(RangeError);

    const snap = twin.snapshot();
    expect(() => restoreTwin({ ...snap, assetId: 'TR-99' })).toThrow(ValidationError);
  });
});

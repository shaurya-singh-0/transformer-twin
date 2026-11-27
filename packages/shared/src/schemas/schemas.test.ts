import { describe, expect, it } from 'vitest';
import {
  makeAlertEvent,
  makeArcingTwinOutput,
  makeAssetConfig,
  makeDropoutReading,
  makeReading,
  makeTwinOutput,
  makeUnavailableTwinOutput,
} from '../mocks';
import { alertState, AlertEventSchema } from './alert';
import { GAS_KEYS, GasKeySchema, SCENARIO_IDS } from './common';
import { AssetConfigSchema, isUnavailable } from './config';
import { ExplainEntrySchema } from './explain';
import { ReadingSchema } from './reading';
import { METRIC_IDS, TwinOutputSchema } from './twin-output';
import { TwinSnapshotSchema, WhatIfScenarioSchema } from './whatif';

describe('ReadingSchema', () => {
  it('accepts a normal reading and a dropout reading', () => {
    expect(ReadingSchema.safeParse(makeReading()).success).toBe(true);
    expect(ReadingSchema.safeParse(makeDropoutReading()).success).toBe(true);
  });

  it('accepts partial gas samples', () => {
    const r = makeReading({ gas: { H2: 5 } });
    expect(ReadingSchema.parse(r).gas).toEqual({ H2: 5 });
  });

  it('accepts a null gas value for one gas', () => {
    expect(ReadingSchema.safeParse(makeReading({ gas: { H2: null } })).success).toBe(true);
  });

  it('rejects an unknown gas key', () => {
    const bad = { ...makeReading(), gas: { N2: 10 } };
    expect(ReadingSchema.safeParse(bad).success).toBe(false);
  });

  it('rejects negative ppm, negative load and non-ISO time', () => {
    expect(ReadingSchema.safeParse(makeReading({ gas: { H2: -1 } })).success).toBe(false);
    expect(ReadingSchema.safeParse(makeReading({ loadK: -0.1 })).success).toBe(false);
    expect(ReadingSchema.safeParse(makeReading({ ts: 'yesterday' })).success).toBe(false);
    expect(ReadingSchema.safeParse(makeReading({ ts: '2026-01-15T12:00:00' })).success).toBe(false);
  });

  it('accepts a numeric UTC offset in the timestamp', () => {
    expect(ReadingSchema.safeParse(makeReading({ ts: '2026-01-15T17:30:00+05:30' })).success).toBe(
      true,
    );
  });

  it('does not allow a hot-spot sensor value (hot-spot is virtual)', () => {
    const parsed = ReadingSchema.parse({ ...makeReading(), hotSpotC: 99 });
    expect('hotSpotC' in parsed).toBe(false);
  });
});

describe('TwinOutputSchema', () => {
  it('accepts normal, arcing and unavailable outputs', () => {
    expect(TwinOutputSchema.safeParse(makeTwinOutput()).success).toBe(true);
    expect(TwinOutputSchema.safeParse(makeArcingTwinOutput()).success).toBe(true);
    expect(TwinOutputSchema.safeParse(makeUnavailableTwinOutput()).success).toBe(true);
  });

  it('represents unavailable values as null with a flag, not zero', () => {
    const out = TwinOutputSchema.parse(makeUnavailableTwinOutput());
    expect(out.dga.overallStatus).toBeNull();
    expect(out.dga.tdcg).toBeNull();
    expect(out.thermal.topOilResidualC).toBeNull();
    expect(out.flags).toContain('dga.table2.col.unavailable');
  });

  it('rejects scores outside 0 to 100 and unknown status or band values', () => {
    const base = makeTwinOutput();
    expect(
      TwinOutputSchema.safeParse({ ...base, health: { ...base.health, score: 101 } }).success,
    ).toBe(false);
    expect(
      TwinOutputSchema.safeParse({ ...base, health: { ...base.health, band: 'great' } }).success,
    ).toBe(false);
    expect(
      TwinOutputSchema.safeParse({ ...base, dga: { ...base.dga, overallStatus: 4 } }).success,
    ).toBe(false);
  });

  it('has a unique metric id for every output number', () => {
    expect(new Set(METRIC_IDS).size).toBe(METRIC_IDS.length);
    for (const gas of GAS_KEYS) {
      expect(METRIC_IDS).toContain(`dga.gas.${gas}`);
      expect(METRIC_IDS).toContain(`forecast.gasTimeToLimit.${gas}`);
    }
    expect(METRIC_IDS).toContain('forecast.rulHoursProjected');
    expect(METRIC_IDS).toContain('forecast.healthTrend');
    expect(METRIC_IDS).toContain('forecast.gasTimeToLimit');
  });

  it('accepts an optional forecast block on TwinOutput', () => {
    const out = makeTwinOutput({
      forecast: {
        rulHoursProjected: 150000,
        projectedFaa: 1,
        gasTimeToLimit: {
          C2H4: {
            limitPpm: 100,
            limitTable: 2,
            hoursToLimit: 240,
            lowHours: 200,
            highHours: 300,
          },
          H2: null,
        },
        healthTrend: {
          slopePerHour: -0.1,
          slopePerDay: -2.4,
          sampleCount: 12,
          projectedIn24h: 89.6,
          projectedIn7d: 75.2,
          label: 'if the trend continues',
        },
      },
    });
    expect(TwinOutputSchema.safeParse(out).success).toBe(true);
  });
});

describe('alerts', () => {
  it('derives the alert state from timestamps', () => {
    const raised = makeAlertEvent();
    expect(alertState(raised)).toBe('raised');
    expect(alertState({ ...raised, ackedAt: '2026-01-15T12:10:00.000Z' })).toBe('acknowledged');
    expect(
      alertState({
        ackedAt: '2026-01-15T12:10:00.000Z',
        clearedAt: '2026-01-15T12:20:00.000Z',
      }),
    ).toBe('cleared');
  });

  it('requires evidence', () => {
    const { evidence: _evidence, ...withoutEvidence } = makeAlertEvent();
    expect(AlertEventSchema.safeParse(withoutEvidence).success).toBe(false);
  });
});

describe('config', () => {
  it('treats a null value as unavailable', () => {
    const config = AssetConfigSchema.parse(makeAssetConfig());
    const placeholder = config.params['demo.placeholder'];
    expect(placeholder).toBeDefined();
    expect(isUnavailable(placeholder!)).toBe(true);
    expect(isUnavailable({ value: 0, source: 'x', tag: 'ours' })).toBe(false);
  });

  it('requires a source and a tag on every parameter', () => {
    const bad = makeAssetConfig({
      params: { x: { value: 1, source: '', tag: 'ours' } },
    });
    expect(AssetConfigSchema.safeParse(bad).success).toBe(false);
    const badTag = { ...makeAssetConfig(), params: { x: { value: 1, source: 's', tag: 'guess' } } };
    expect(AssetConfigSchema.safeParse(badTag).success).toBe(false);
  });

  it('only allows the two paper types from the plan', () => {
    expect(AssetConfigSchema.safeParse({ ...makeAssetConfig(), paperType: 'KRAFT' }).success).toBe(
      false,
    );
  });
});

describe('explain, snapshot and what-if', () => {
  it('requires a verified or ours tag on each source', () => {
    const entry = {
      metricId: 'aging.faa',
      label: 'F_AA',
      value: 1,
      formula: 'f',
      inputs: {},
      sources: [{ ref: 'x', tag: 'unknown' }],
    };
    expect(ExplainEntrySchema.safeParse(entry).success).toBe(false);
  });

  it('accepts a JSON-safe snapshot and rejects a wrong version', () => {
    const snap = { version: 1, assetId: 'TR-01', ts: null, state: { a: [1, 2, { b: 'c' }] } };
    expect(TwinSnapshotSchema.safeParse(snap).success).toBe(true);
    expect(TwinSnapshotSchema.safeParse({ ...snap, version: 2 }).success).toBe(false);
  });

  it('requires a positive duration for what-if', () => {
    expect(
      WhatIfScenarioSchema.safeParse({ loadK: 1.2, ambientC: 30, durationMin: 0 }).success,
    ).toBe(false);
    expect(
      WhatIfScenarioSchema.safeParse({ loadK: 1.2, ambientC: 30, durationMin: 60 }).success,
    ).toBe(true);
  });
});

describe('enums', () => {
  it('lists the seven gases and five scenarios from the plan', () => {
    expect(GAS_KEYS).toHaveLength(7);
    expect(SCENARIO_IDS).toEqual([
      'normal',
      'heatwave',
      'thermal_fault',
      'arcing',
      'cooling_failure',
    ]);
    expect(GasKeySchema.safeParse('H2').success).toBe(true);
    expect(GasKeySchema.safeParse('O2').success).toBe(false);
  });
});

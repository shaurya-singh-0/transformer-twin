/**
 * Mock data for development and tests (import from `@twin/shared/mocks`).
 *
 * IMPORTANT: every number here is an illustrative placeholder so that UI, API and
 * simulator work can start before `twin-core` exists. None of it is model output,
 * and none of it is a value from physics-spec.md. Do not copy these into config.
 */
import type { AlertEvent } from './schemas/alert';
import { AlertEventSchema } from './schemas/alert';
import type { z } from 'zod';
import type { HistoryResponse, SimStatus, Tick } from './schemas/api';
import { HistoryResponseSchema, SimStatusSchema, TickSchema } from './schemas/api';
import type { AssetConfig } from './schemas/config';
import { AssetConfigSchema } from './schemas/config';
import type { ExplainEntry } from './schemas/explain';
import { ExplainEntrySchema } from './schemas/explain';
import type { Reading } from './schemas/reading';
import { ReadingSchema } from './schemas/reading';
import type { TwinOutput } from './schemas/twin-output';
import { TwinOutputSchema } from './schemas/twin-output';
import type { TwinSnapshot, WhatIfResult } from './schemas/whatif';
import { TwinSnapshotSchema, WhatIfResultSchema } from './schemas/whatif';

export const MOCK_ASSET_ID = 'TR-01';
export const MOCK_TS = '2026-01-15T12:00:00.000Z';

export function makeReading(overrides: Partial<Reading> = {}): Reading {
  return {
    assetId: MOCK_ASSET_ID,
    ts: MOCK_TS,
    loadK: 0.8,
    ambientC: 15,
    topOilC: 58.4,
    gas: { H2: 12, CH4: 8, C2H6: 6, C2H4: 3, C2H2: 0, CO: 150, CO2: 1200 },
    pd: { qPc: 35, rateHz: 12 },
    ...structuredClone(overrides),
  };
}

/** A reading with a top-oil sensor dropout and no gas or PD sample. */
export function makeDropoutReading(overrides: Partial<Reading> = {}): Reading {
  return makeReading({ topOilC: null, gas: {}, pd: null, ...overrides });
}

/** A reading in the arcing scenario: acetylene and hydrogen up, PD burst. */
export function makeArcingReading(overrides: Partial<Reading> = {}): Reading {
  return makeReading({
    loadK: 0.9,
    topOilC: 66.2,
    gas: { H2: 480, CH4: 90, C2H6: 20, C2H4: 60, C2H2: 150, CO: 300, CO2: 1500 },
    pd: { qPc: 5200, rateHz: 300 },
    ...overrides,
  });
}

export function makeTwinOutput(overrides: Partial<TwinOutput> = {}): TwinOutput {
  return {
    assetId: MOCK_ASSET_ID,
    ts: MOCK_TS,
    thermal: { topOilModelC: 58.1, hotSpotC: 71.3, topOilResidualC: 0.3 },
    aging: { faa: 0.4, lolPct: 0.8, rulHours: 150000 },
    dga: {
      overallStatus: 1,
      perGas: {
        H2: { ppm: 12, status: 1, ratePerYear: 1.5 },
        CH4: { ppm: 8, status: 1, ratePerYear: 0.5 },
        C2H6: { ppm: 6, status: 1, ratePerYear: 0.4 },
        C2H4: { ppm: 3, status: 1, ratePerYear: 0.2 },
        C2H2: { ppm: 0, status: 1, ratePerYear: 0 },
        CO: { ppm: 150, status: 1, ratePerYear: 10 },
        CO2: { ppm: 1200, status: 1, ratePerYear: 50 },
      },
      tdcg: 179,
      duval: null,
      iecCases: [],
    },
    pd: { qPc: 35, baselineRatio: 1 },
    health: {
      score: 92,
      band: 'very_good',
      sub: { gas: 95, thermal: 90, life: 93, pd: 90 },
      cap: null,
    },
    flags: [],
    ...structuredClone(overrides),
  };
}

/** Output for an arcing event: acetylene status 3, Duval D2, health capped. */
export function makeArcingTwinOutput(overrides: Partial<TwinOutput> = {}): TwinOutput {
  return makeTwinOutput({
    thermal: { topOilModelC: 64.9, hotSpotC: 78.8, topOilResidualC: 1.3 },
    dga: {
      overallStatus: 3,
      perGas: {
        H2: { ppm: 480, status: 3, ratePerYear: 4000 },
        CH4: { ppm: 90, status: 2, ratePerYear: 600 },
        C2H6: { ppm: 20, status: 1, ratePerYear: 100 },
        C2H4: { ppm: 60, status: 2, ratePerYear: 500 },
        C2H2: { ppm: 150, status: 3, ratePerYear: 1200 },
        CO: { ppm: 300, status: 1, ratePerYear: 800 },
        CO2: { ppm: 1500, status: 1, ratePerYear: 900 },
      },
      tdcg: 1100,
      duval: 'D2',
      iecCases: ['D2'],
    },
    pd: { qPc: 5200, baselineRatio: 148.6 },
    health: {
      score: 22,
      band: 'very_poor',
      sub: { gas: 10, thermal: 85, life: 92, pd: 15 },
      cap: { value: 25, reason: 'Acetylene at its limit caps the score at 25 (mock)' },
    },
    ...overrides,
  });
}

/** Output with a top-oil dropout and a blank spec table: nulls plus flags, never zeros. */
export function makeUnavailableTwinOutput(overrides: Partial<TwinOutput> = {}): TwinOutput {
  return makeTwinOutput({
    thermal: { topOilModelC: 58.1, hotSpotC: 71.3, topOilResidualC: null },
    dga: {
      overallStatus: null,
      perGas: { H2: { ppm: 12, status: null, ratePerYear: null } },
      tdcg: null,
      duval: null,
      iecCases: [],
    },
    pd: { qPc: null, baselineRatio: null },
    flags: ['reading.topOilC.dropout', 'dga.table2.col.unavailable'],
    ...overrides,
  });
}

export function makeTick(overrides: Partial<Tick> = {}): Tick {
  return { reading: makeReading(), output: makeTwinOutput(), ...structuredClone(overrides) };
}

export function makeAlertEvent(overrides: Partial<AlertEvent> = {}): AlertEvent {
  return {
    id: 'alr-0001',
    assetId: MOCK_ASSET_ID,
    ruleId: 'thermal.hotspot.high',
    level: 'warning',
    raisedAt: '2026-01-15T12:05:00.000Z',
    message: 'Virtual hot-spot above its limit (mock)',
    evidence: {
      metric: 'thermal.hotSpotC',
      value: 121.3,
      threshold: 120,
      sourceRef: 'mock (real rule table: physics-spec.md section 7.3)',
    },
    ...structuredClone(overrides),
  };
}

export function makeExplainEntry(overrides: Partial<ExplainEntry> = {}): ExplainEntry {
  return {
    metricId: 'thermal.hotSpotC',
    label: 'Hot-spot temperature',
    value: 71.3,
    unit: '°C',
    formula: '(mock) Placeholder text. W3 supplies the real formula from physics-spec.md.',
    inputs: { 'thermal.topOilModelC': 58.1, loadK: 0.8 },
    thresholds: { limitC: 120 },
    sources: [{ ref: 'physics-spec.md (placeholder)', tag: 'ours' }],
    ...structuredClone(overrides),
  };
}

export function makeWhatIfResult(overrides: Partial<WhatIfResult> = {}): WhatIfResult {
  return {
    trace: [
      { tMin: 0, topOilC: 58, hotSpotC: 71, faa: 0.4 },
      { tMin: 60, topOilC: 72, hotSpotC: 88, faa: 1.1 },
      { tMin: 120, topOilC: 79, hotSpotC: 97, faa: 1.8 },
    ],
    steady: { topOilC: 80, hotSpotC: 100, faa: 2 },
    headroomLoadK: 1.1,
    rulHoursAtRate: 90000,
    ...structuredClone(overrides),
  };
}

/** Config with one blank parameter, to show the "unavailable" pattern (build plan section 6). */
export function makeAssetConfig(overrides: Partial<AssetConfig> = {}): AssetConfig {
  return {
    assetId: MOCK_ASSET_ID,
    name: 'Transformer TR-01 (simulated)',
    paperType: 'TUP',
    cooling: 'ONAF',
    installation: 'outdoor',
    o2n2Basis: 'le_0.2',
    ageClass: 'unknown',
    params: {
      'demo.placeholder': {
        value: null,
        source: 'placeholder (W1 replaces this with the spec section 2.4 parameters)',
        tag: 'ours',
      },
    },
    ...structuredClone(overrides),
  };
}

export function makeTwinSnapshot(overrides: Partial<TwinSnapshot> = {}): TwinSnapshot {
  return {
    version: 1,
    assetId: MOCK_ASSET_ID,
    ts: MOCK_TS,
    state: {},
    ...structuredClone(overrides),
  };
}

export function makeSimStatus(overrides: Partial<SimStatus> = {}): SimStatus {
  return {
    scenario: 'normal',
    seed: 1,
    ticksPerSecond: 1,
    tickMinutes: 5,
    simTime: MOCK_TS,
    running: true,
    ...overrides,
  };
}

export function makeHistoryResponse(overrides: Partial<HistoryResponse> = {}): HistoryResponse {
  const point = (ts: string, hotSpotC: number, healthScore: number) => ({
    ts,
    loadK: 0.8,
    ambientC: 15,
    topOilC: 58.4,
    topOilModelC: 58.1,
    hotSpotC,
    faa: 0.4,
    lolPct: 0.8,
    healthScore,
    dgaStatus: 1 as const,
    gas: { H2: 12 },
    pdQPc: 35,
  });
  return {
    assetId: MOCK_ASSET_ID,
    from: '2026-01-15T11:50:00.000Z',
    to: MOCK_TS,
    points: [
      point('2026-01-15T11:50:00.000Z', 70.5, 92),
      point('2026-01-15T11:55:00.000Z', 70.9, 92),
      point(MOCK_TS, 71.3, 92),
    ],
    alerts: [makeAlertEvent()],
    ...structuredClone(overrides),
  };
}

/**
 * Every JSON fixture in `packages/shared/fixtures`, with the schema it must satisfy.
 * `pnpm --filter @twin/shared fixtures` writes them; a test fails if they drift.
 */
export interface FixtureEntry {
  file: string;
  schema: z.ZodType;
  value: unknown;
}

export const fixtureCatalog: FixtureEntry[] = [
  { file: 'reading.normal.json', schema: ReadingSchema, value: makeReading() },
  { file: 'reading.dropout.json', schema: ReadingSchema, value: makeDropoutReading() },
  { file: 'reading.arcing.json', schema: ReadingSchema, value: makeArcingReading() },
  { file: 'twin-output.normal.json', schema: TwinOutputSchema, value: makeTwinOutput() },
  { file: 'twin-output.arcing.json', schema: TwinOutputSchema, value: makeArcingTwinOutput() },
  {
    file: 'twin-output.unavailable.json',
    schema: TwinOutputSchema,
    value: makeUnavailableTwinOutput(),
  },
  { file: 'tick.normal.json', schema: TickSchema, value: makeTick() },
  { file: 'alert-event.json', schema: AlertEventSchema, value: makeAlertEvent() },
  { file: 'explain-entry.json', schema: ExplainEntrySchema, value: makeExplainEntry() },
  { file: 'whatif-result.json', schema: WhatIfResultSchema, value: makeWhatIfResult() },
  { file: 'asset-config.json', schema: AssetConfigSchema, value: makeAssetConfig() },
  { file: 'twin-snapshot.json', schema: TwinSnapshotSchema, value: makeTwinSnapshot() },
  { file: 'sim-status.json', schema: SimStatusSchema, value: makeSimStatus() },
  { file: 'history-response.json', schema: HistoryResponseSchema, value: makeHistoryResponse() },
];

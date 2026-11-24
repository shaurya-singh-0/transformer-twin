import { describe, expectTypeOf, it } from 'vitest';
import type {
  AlertEvent,
  ExplainEntry,
  GasKey,
  Level,
  Reading,
  TwinCoreApi,
  TwinOutput,
  TwinSnapshot,
  WhatIfResult,
  WhatIfScenario,
} from './index';

// The interfaces below are copied from build-plan.md section 3. The zod-inferred types
// must stay mutually assignable with them, so a schema change that breaks the plan's
// contract fails `pnpm typecheck`.

type PlanGasKey = 'H2' | 'CH4' | 'C2H6' | 'C2H4' | 'C2H2' | 'CO' | 'CO2';
type PlanLevel = 'info' | 'warning' | 'critical';

interface PlanReading {
  assetId: string;
  ts: string;
  loadK: number;
  ambientC: number;
  topOilC: number | null;
  gas: Partial<Record<PlanGasKey, number | null>>;
  pd: { qPc: number; rateHz?: number } | null;
}

interface PlanTwinOutput {
  assetId: string;
  ts: string;
  thermal: { topOilModelC: number; hotSpotC: number; topOilResidualC: number | null };
  aging: { faa: number; lolPct: number; rulHours: number };
  dga: {
    overallStatus: 1 | 2 | 3 | null;
    perGas: Partial<
      Record<PlanGasKey, { ppm: number; status: 1 | 2 | 3 | null; ratePerYear: number | null }>
    >;
    tdcg: number | null;
    duval: 'PD' | 'T1' | 'T2' | 'T3' | 'D1' | 'D2' | 'DT' | null;
    iecCases: string[];
  };
  pd: { qPc: number | null; baselineRatio: number | null };
  health: {
    score: number;
    band: 'very_good' | 'good' | 'fair' | 'poor' | 'very_poor';
    sub: { gas: number; thermal: number; life: number; pd: number };
    cap: { value: number; reason: string } | null;
  };
  flags: string[];
}

interface PlanAlertEvent {
  id: string;
  assetId: string;
  ruleId: string;
  level: PlanLevel;
  raisedAt: string;
  ackedAt?: string;
  clearedAt?: string;
  message: string;
  evidence: { metric: string; value: number; threshold: number; sourceRef?: string };
}

interface PlanExplainEntry {
  metricId: string;
  label: string;
  value: number | string;
  unit?: string;
  formula: string;
  inputs: Record<string, number | string>;
  thresholds?: Record<string, number | string>;
  sources: { ref: string; tag: 'verified' | 'ours' }[];
}

interface PlanWhatIfScenario {
  loadK: number;
  ambientC: number;
  durationMin: number;
}

interface PlanWhatIfResult {
  trace: { tMin: number; topOilC: number; hotSpotC: number; faa: number }[];
  steady: { topOilC: number; hotSpotC: number; faa: number };
  headroomLoadK: number | null;
  rulHoursAtRate: number | null;
}

describe('contract types match build plan section 3', () => {
  it('GasKey and Level', () => {
    expectTypeOf<GasKey>().toEqualTypeOf<PlanGasKey>();
    expectTypeOf<Level>().toEqualTypeOf<PlanLevel>();
  });

  it('Reading', () => {
    expectTypeOf<Reading>().toExtend<PlanReading>();
    expectTypeOf<PlanReading>().toExtend<Reading>();
  });

  it('TwinOutput', () => {
    expectTypeOf<TwinOutput>().toExtend<PlanTwinOutput>();
    expectTypeOf<PlanTwinOutput>().toExtend<TwinOutput>();
  });

  it('AlertEvent', () => {
    expectTypeOf<AlertEvent>().toExtend<PlanAlertEvent>();
    expectTypeOf<PlanAlertEvent>().toExtend<AlertEvent>();
  });

  it('ExplainEntry', () => {
    expectTypeOf<ExplainEntry>().toExtend<PlanExplainEntry>();
    expectTypeOf<PlanExplainEntry>().toExtend<ExplainEntry>();
  });

  it('what-if scenario and result', () => {
    expectTypeOf<WhatIfScenario>().toExtend<PlanWhatIfScenario>();
    expectTypeOf<PlanWhatIfScenario>().toExtend<WhatIfScenario>();
    expectTypeOf<WhatIfResult>().toExtend<PlanWhatIfResult>();
    expectTypeOf<PlanWhatIfResult>().toExtend<WhatIfResult>();
  });

  it('twin-core API has the functions the plan lists', () => {
    expectTypeOf<TwinCoreApi['createTwin']>().parameter(0).toExtend<object>();
    expectTypeOf<TwinCoreApi['whatIf']>().parameter(0).toEqualTypeOf<TwinSnapshot>();
    expectTypeOf<TwinCoreApi['whatIf']>().returns.toEqualTypeOf<WhatIfResult>();
    expectTypeOf<TwinCoreApi['explain']>().returns.toEqualTypeOf<ExplainEntry>();
    expectTypeOf<TwinCoreApi['restoreTwin']>().parameter(0).toEqualTypeOf<TwinSnapshot>();
  });
});

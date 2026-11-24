import type { AssetConfig } from './schemas/config';
import type { ExplainEntry } from './schemas/explain';
import type { Reading } from './schemas/reading';
import type { TwinOutput } from './schemas/twin-output';
import type { TwinSnapshot, WhatIfResult, WhatIfScenario } from './schemas/whatif';

/**
 * Public API of `@twin/twin-core` (build plan section 3). Types only: this is the
 * contract that W6 mocks and W1 to W4 implement.
 *
 * All functions are pure. No I/O, no wall clock, no randomness.
 */
export interface Twin {
  /** Advances the twin by `dtMin` simulated minutes using one reading. */
  step(reading: Reading, dtMin: number): TwinOutput;
  /** JSON-safe state. Feeding it to `restoreTwin` reproduces this twin exactly. */
  snapshot(): TwinSnapshot;
}

export interface TwinCoreApi {
  createTwin(cfg: AssetConfig): Twin;
  /** The plan's `Twin.restore(snapshot)`, exported as a module function. */
  restoreTwin(snapshot: TwinSnapshot): Twin;
  whatIf(snapshot: TwinSnapshot, scenario: WhatIfScenario): WhatIfResult;
  explain(out: TwinOutput, metricId: string): ExplainEntry;
}

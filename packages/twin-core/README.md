# @twin/twin-core

Pure TypeScript physics for the transformer twin. Source of truth for every formula, parameter and
threshold is `physics-spec.md` v0.2. This package never restates numbers that live there.

## Module ownership

| Folder      | Owner                         | Spec sections (from the build plan) |
| ----------- | ----------------------------- | ----------------------------------- |
| `thermal/`  | W1 (done)                     | 2.1 to 2.6                          |
| `aging/`    | W1 (done)                     | 3                                   |
| `config/`   | W1 (done), W2 adds gas tables | 2.3, 2.4, 2.6, 3, 4, 10             |
| `dga/`      | W2                            | 4.1 to 4.5, test vectors 9.3        |
| `pd/`       | W3                            | 5                                   |
| `health/`   | W3                            | 6                                   |
| `forecast/` | W3                            | 8                                   |
| `explain/`  | W3                            | every section                       |
| `alerts/`   | W4                            | 7                                   |

`thermal/`, `aging/` and `config/` are built (W1). The other folders are empty on purpose; each worker
owns their folder and exports from `src/index.ts`.

## What W1 provides

```ts
// Config with sources and tags: createDemoAssetConfig, buildAssetConfig.
// Readers return { ok: true, value } or { ok: false, missing, flags }: resolveThermalParams,
//   resolveAgingParams, resolveLoadingLimits. requireResolved unwraps or throws.
// One tick, thermal and aging together, sub-stepped: initialDynamicsState, advance.
// Building blocks for what-if and the plant model: steadyState, stepThermal, hotSpotC,
//   agingFactor, lolPct, rulHours.
import {
  advance,
  createDemoAssetConfig,
  initialDynamicsState,
  requireResolved,
  resolveAgingParams,
  resolveThermalParams,
} from '@twin/twin-core';

const cfg = createDemoAssetConfig();
const p = {
  paperType: cfg.paperType,
  thermal: requireResolved(resolveThermalParams(cfg), 'thermal model'),
  aging: requireResolved(resolveAgingParams(cfg), 'aging model'),
};
let state = initialDynamicsState(p, { loadK: 0.8, ambientC: 20 });
const step = advance(p, state, { loadK: 0.9, ambientC: 21 }, 5); // dtMin = 5
// step.topOilModelC, step.hotSpotC, step.faa, step.lolPct, step.rulHours, step.state
```

`TwinCoreApi` (`createTwin`, `whatIf`, `explain`) is assembled by W3 once the other modules exist.

## Rules

- No I/O, no wall clock, no randomness. State is JSON-safe (`TwinSnapshot`).
- Parameters and thresholds come from config as `{ value, source, tag }`. A blank is `unavailable`,
  never a guess (build plan section 6).
- Every formula function has a docstring: what it computes, the spec section, and its tag
  (`verified` or `ours`).
- Line coverage must stay at or above 90% (`pnpm --filter @twin/twin-core test:coverage` enforces it).

## Public API

Defined as types in `@twin/shared` (`TwinCoreApi`): `createTwin`, `restoreTwin`, `whatIf`, `explain`.

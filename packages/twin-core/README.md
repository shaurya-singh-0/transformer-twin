# @twin/twin-core

Pure TypeScript physics for the transformer twin. Source of truth for every formula, parameter and
threshold is `physics-spec.md` v0.2. This package never restates numbers that live there.

## Module ownership

| Folder      | Owner | Spec sections (from the build plan) |
| ----------- | ----- | ----------------------------------- |
| `thermal/`  | W1    | 2.1 to 2.6, 3                       |
| `aging/`    | W1    | 2.1 to 2.6, 3                       |
| `config/`   | W1/W2 | 2.4, 4, 10                          |
| `dga/`      | W2    | 4.1 to 4.5, test vectors 9.3        |
| `pd/`       | W3    | 5                                   |
| `health/`   | W3    | 6                                   |
| `forecast/` | W3    | 8                                   |
| `explain/`  | W3    | every section                       |
| `alerts/`   | W4    | 7                                   |

The folders are empty on purpose. Each worker owns their folder and exports from `src/index.ts`.

## Rules

- No I/O, no wall clock, no randomness. State is JSON-safe (`TwinSnapshot`).
- Parameters and thresholds come from config as `{ value, source, tag }`. A blank is `unavailable`,
  never a guess (build plan section 6).
- Every formula function has a docstring: what it computes, the spec section, and its tag
  (`verified` or `ours`).
- Line coverage must stay at or above 90% (`pnpm --filter @twin/twin-core test:coverage` enforces it).

## Public API

Defined as types in `@twin/shared` (`TwinCoreApi`): `createTwin`, `restoreTwin`, `whatIf`, `explain`.

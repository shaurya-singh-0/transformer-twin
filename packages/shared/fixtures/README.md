# Fixtures

Sample JSON for building against mocks. **Generated** by `pnpm --filter @twin/shared fixtures` from
the typed factories in `src/mocks.ts`; do not edit by hand. A test fails if a file drifts from its
factory or stops matching its zod schema.

**Every number here is an illustrative placeholder.** None of it is output of the physics model and
none of it comes from `physics-spec.md`. Do not copy values into config or tests that assert physics.

| File                            | Schema           | Shows                                                    |
| ------------------------------- | ---------------- | -------------------------------------------------------- |
| `reading.normal.json`           | `Reading`        | A normal tick                                            |
| `reading.dropout.json`          | `Reading`        | Top-oil dropout, no gas or PD sample                     |
| `reading.arcing.json`           | `Reading`        | Acetylene and hydrogen up, PD burst                      |
| `twin-output.normal.json`       | `TwinOutput`     | Healthy twin                                             |
| `twin-output.arcing.json`       | `TwinOutput`     | Status 3, Duval D2, health capped                        |
| `twin-output.unavailable.json`  | `TwinOutput`     | Nulls plus flags instead of zeros (build plan section 6) |
| `tick.normal.json`              | `Tick`           | Reading plus output (state and SSE `tick` payload)       |
| `alert-event.json`              | `AlertEvent`     | A raised warning with evidence                           |
| `explain-entry.json`            | `ExplainEntry`   | Placeholder formula text                                 |
| `whatif-result.json`            | `WhatIfResult`   | A three-point trace                                      |
| `asset-config.json`             | `AssetConfig`    | One blank parameter, to show `unavailable`               |
| `twin-snapshot.json`            | `TwinSnapshot`   | Empty opaque state                                       |
| `sim-status.json`               | `SimStatus`      | Normal scenario running                                  |
| `history-response.json`         | `HistoryResponse`| Three points and one alert marker                        |

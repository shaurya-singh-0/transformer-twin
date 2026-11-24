# Contract changes

Every change to `packages/shared` after tag `contracts-v1` needs an entry here, reviewed by the tech
lead (build plan section 9). Additive changes (a new optional field, a new endpoint) are cheap;
renames and removals are not.

Entry format: id, date, who, what changed, why, who is affected.

---

## CC-001: contracts-v1 finalisation (W0, 2026-11-24)

Build plan section 3 gives the minimum shapes and says W0 finalises them. This entry lists every place
where `contracts-v1` goes beyond or interprets the plan, so nothing is a surprise later.

### Additions beyond the plan

| #   | Addition                                                                                                             | Why                                                                                                                                                                                     | Affects      |
| --- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 1   | `Tick = { reading, output }`. `GET /state` returns a `Tick`, and the SSE `tick` event carries one                    | Replay must show the sensor values for that moment as well as the twin output ("all panels show that moment")                                                                           | W6, W7, W8   |
| 2   | SSE events `alert` and `sim`, with the wire format in `sse.ts` (`formatSseEvent`, `parseStreamEvent`)                | The live dashboard needs alert changes and scenario state, not only ticks                                                                                                               | W6, W7       |
| 3   | `GET /alerts` accepts `at` (state as of that moment), `state` (including `open`) and `level`                         | Replay needs alerts as of a past time; the UI needs an "open alerts" list                                                                                                               | W6, W7, W8   |
| 4   | `AlertState` (`raised`, `acknowledged`, `cleared`) and `alertState()` derived from timestamps                        | One definition of the state machine from W4's brief                                                                                                                                     | W4, W6, W7   |
| 5   | `POST /api/sim/speed` and `GET /api/sim/status`; speed is `ticksPerSecond`                                           | W7 needs scenario and speed control and to show the current scenario. The plan lists only `scenario` and `reset` in the REST table                                                      | W5, W6, W7   |
| 6   | `TwinCoreApi.restoreTwin(snapshot)` for the plan's `Twin.restore(snapshot)`                                          | A static method cannot be described by an instance interface; the behaviour is the same                                                                                                 | W1 to W4, W6 |
| 7   | `AssetConfig`, `ConfigParam` and `TwinSnapshot` shapes                                                               | Named in the plan but not defined. `ConfigParam` is the plan's `{ value, source, tag }` with `value: null` meaning unavailable. `TwinSnapshot.state` is opaque and owned by `twin-core` | W1, W2, W6   |
| 8   | `METRIC_IDS`: stable ids for every twin output number (for `explain`)                                                | W7 wires a drawer trigger to every number before W3 writes the registry                                                                                                                 | W3, W7, W8   |
| 9   | `ApiError` body, error codes and HTTP status map, and `HealthResponse`                                               | One error shape for the API and the stubs                                                                                                                                               | W6, W7       |
| 10  | `HistoryQuery`, `HistoryPoint` and `HistoryResponse` (includes `alerts` for chart markers); `points` is at most 1000 | The plan's performance target is fewer than 1,000 points for 7 days. Aggregation per field is W6's call                                                                                 | W6, W8       |
| 11  | Timestamps must be ISO 8601 with `Z` or a numeric offset (no local times)                                            | Idempotent ingest and replay compare timestamps                                                                                                                                         | everyone     |

### Assumptions (tag: ours)

- Health score and sub-scores are on a 0 to 100 scale, higher is healthier. The plan implies this
  (cap at 25) but does not state it. W3 must confirm against spec section 6.
- Reading validation is deliberately loose: finite numbers, non-negative load, ppm and PD charge. No
  physical range limits are enforced, because the plan forbids inventing numbers.
- A 365-day year converts ppm change to ppm per year (`MINUTES_PER_YEAR` in `units.ts`). Part of
  ADR-7 (open).

### Open questions for the tech lead

1. **Forecasts have no contract surface.** `TwinOutput` has no forecast field and the REST table has
   no forecast endpoint, yet "Should" scope includes gas time-to-limit and health trend, and W3 owns a
   forecast module. Options: (a) add an optional `forecast` block to `TwinOutput`; (b) add
   `GET /api/assets/:id/forecast`. Decide before W3 starts. Forecast metric ids join `METRIC_IDS` then.
2. **`AssetConfig` selectors are plain strings** (`cooling`, `installation`, `o2n2Basis`, `ageClass`)
   because their allowed values are defined by `physics-spec.md`, which W0 did not have. W1 and W2
   should narrow them to enums with a contract-change note once they have the spec. `paperType` is
   already an enum (`TUP` | `NORMAL`) because the plan names both.
3. **Three defaults still need a "yes"** (build plan section 12, item 1): SSE, simulator as a
   separate process, hot-spot is virtual. The contracts assume all three. A "no" changes `sse.ts`,
   `/api/ingest` or `Reading`.
4. Batch ingest size limit and out-of-order handling are left to W6 (documented there).

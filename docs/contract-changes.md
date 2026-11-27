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

---

## CC-002: blank thermal parameters cannot be a null output (W1, 2026-11-25), ACCEPTED (Option 1, 2026-11-27)

No file in `packages/shared` was changed. Option 1 was accepted by the tech lead / user on 2026-11-27: keep the frozen contract as-is and treat blank thermal/aging parameters as a startup 422 (`UnavailableParameterError`).

**Problem.** Build plan section 6 says a blank parameter makes the dependent output `null` plus a
flag, and AT10 tests that. In `TwinOutput`, `thermal.topOilModelC`, `thermal.hotSpotC`,
`aging.faa`, `aging.lolPct` and `aging.rulHours` are plain numbers, so a blank thermal or aging
parameter has nowhere to go. It is reachable: spec 2.3 leaves `k21` blank for every cooling mode
except ONAF, so choosing ONAN, OF and so on makes the thermal model unavailable. The DGA and PD
fields are already nullable; only thermal and aging are not.

**What W1 does today.** The readers return `{ ok: false, missing, flags }` (for example
`thermal.k21.unavailable`) and never guess. `requireResolved` turns that into
`UnavailableParameterError` (HTTP 422).

**Options**

1. **Keep the contract; treat blank thermal parameters as a startup error.** The API refuses to
   create a twin for that config and returns 422 with the flag. Nothing breaks downstream. AT10 is
   then met for DGA and PD cells, and for thermal cells as "clear error, no crash", not as a null.
2. **Make the five fields nullable** (or make `thermal` and `aging` nullable as objects). AT10 is met
   for every cell. Cost: every consumer (W5 to W8) must handle null hot-spot, and the health score
   needs a rule for a missing hot-spot.

**Recommendation:** option 1 now. The demo asset has no blanks, the only blank-prone choice is a
cooling mode the spec itself cannot parameterise, and option 2 can still be added later as an
additive change. Decide before W6 starts.

**Also noted, no action needed**

- The flag `aging.lNormal.assumedForNormalPaper` is produced by `resolveAgingParams` for NORMAL
  paper. W3 or W6 should copy it into `TwinOutput.flags`.
- Cooling, paper type and the other `AssetConfig` selectors are still plain strings in the contract.
  `twin-core` validates `cooling` against the eight spec 2.3 columns
  (`ONAN_DIST, ONAN, ONAN_RESTRICTED, ONAF, ONAF_RESTRICTED, OF, OF_RESTRICTED, OD`) and throws
  `ValidationError` otherwise, so narrowing the schema to an enum is optional, not required.

---

## CC-003: optional forecast block on TwinOutput (W3, 2026-11-27), ACCEPTED

Resolves CC-001 open question 1 before W3 implementation (decision: tech lead / user).

- **What changed (`packages/shared/src/schemas/twin-output.ts`):**
  - Added `GasTimeToLimitForecastSchema`, `HealthTrendForecastSchema`, `TwinForecastSchema`, and
    their inferred TypeScript types (`GasTimeToLimitForecast`, `HealthTrendForecast`, `TwinForecast`).
  - Added optional `forecast?: TwinForecast` to `TwinOutputSchema`.
  - Added forecast metric IDs to `METRIC_IDS`: `'forecast.rulHoursProjected'`,
    `'forecast.healthTrend'`, `'forecast.gasTimeToLimit'`, and per-gas
    `'forecast.gasTimeToLimit.<GAS>'`.
- **Why:** Keeps ADR-5 intact (replay at `?at=ISO` and SSE `tick` carry everything computed at
  that tick, and `explain(out, metricId)` operates directly on `TwinOutput`). Making `forecast`
  optional preserves full backwards compatibility with `contracts-v1` mocks and fixtures.
- **Who is affected:** W3 (computes `forecast` on each `step` and registers forecast `explain`
  entries), W6/W7/W8 (optional `output.forecast` available on ticks and explain).

---

## CC-004: W5 simulator control endpoints (W5, 2026-11-27), ACCEPTED

Build-plan W5 brief lists only `scenario`, `reset`, `speed`; CC-001 row 5 added
`speed` and `status`. Five additional endpoints are needed by W7 (dashboard
play/pause), W8 (scripted replay), and W9 (demo video):

| Endpoint                | Method | Purpose                                    | Consumer     |
| ----------------------- | ------ | ------------------------------------------ | ------------ |
| `/api/sim/start`        | POST   | Begin live playback loop                   | W7, W9       |
| `/api/sim/stop`         | POST   | Stop playback                              | W7           |
| `/api/sim/step`         | POST   | Synchronous N-tick step (testable control) | W8, tests    |
| `/api/sim/fast-forward` | POST   | Batch ticks + ingest (scripted demos)      | W8, W9       |
| `/api/sim/truth`        | GET    | Dev-only ground truth for validation       | W9, W5 tests |

`/api/sim/truth` is dev-only. W7 must not surface it in production views.
W6 proxies `start`, `stop`, `step`, `fast-forward`; `truth` is
simulator-only (the API proxy is not required — dev tools may call the
simulator directly).

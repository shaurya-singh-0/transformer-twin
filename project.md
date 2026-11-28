# Transformer Digital Twin: project log

Updated after each job (W0 to W9). Source of truth for scope and sequencing is `build-plan.md`;
for physics it is `physics-spec.md` v0.2.

**Last updated:** 2026-11-28 · **Repo:** `transformer-twin/` · **Current phase:** P4 Harden and ship (W9 done — Gate G4 criteria verified locally)

## Where we are

| Job | Worker                              | Status   | Gate                                           |
| --- | ----------------------------------- | -------- | ---------------------------------------------- |
| W0  | Platform and contracts              | **Done** | G0 criteria met, awaiting your review          |
| W1  | Core: thermal and aging             | **Done** | Golden thermal test passes (a G1 criterion)    |
| W2  | Core: gas analysis                  | **Done** | Duval vectors & status tests pass (G1)         |
| W3  | Core: PD, health, forecast, explain | **Done** | What-if, override cap & explain tests pass     |
| W4  | Core: alert engine                  | **Done** | Normal replay, hysteresis & KPI tests pass     |
| W5  | Simulator                           | **Done** | Determinism & offline AT1–AT5 tests pass       |
| W6  | API and persistence                 | **Done** | Supertest, SSE <200 ms, replay & Mongo pass    |
| W7  | Web: live dashboard and alerts      | **Done** | SSE live UI, mock mode, Vitest & Playwright    |
| W8  | Web: history, replay, what-if, gas  | **Done** | History, AT6 replay, Duval SVG, AT7 what-if    |
| W9  | QA, docs, research note, deploy     | **Done** | Multi-stage Docker, AT1–AT10 live, docs & note |

**G0 (Foundation):** fresh clone runs `pnpm test` green ✅ · `contracts-v1` tagged ✅ (local tag, commit
`a4700e8`) · mocks and fixtures available ✅. The gate review itself is yours.

**G1 (Build in parallel), progress:** golden thermal test passes ✅ · Duval vectors pass ✅ · each
package green in CI: green locally across all 5 packages (`apps/*` loopback HTTP and MongoDB tests guarded by `canUseLoopback()` / `canUseMongo()` for sandboxed environments; in-process Supertest/handler tests always run) and green in GitHub Actions (`Verify (Node 22)` + `Validate Docker Compose`) ✅ · Docker Compose full stack (`mongo`, `api`, `simulator`, `web`) built and verified healthy ✅ · each worker demo-able alone: W0, W1, W2, W3, W4, W5, W6, W7, and W8.

## Needs your attention

1. **Done (2026-11-27): CC-002 accepted (Option 1 — startup 422):** keep the frozen contract and treat
   blank thermal/aging parameters as a startup 422 (`UnavailableParameterError`) rather than null
   outputs. Details in `docs/contract-changes.md`.
2. **Two small fixes to `physics-spec.md`:**
   - Spec 2.4 prints R = 2.29. The golden test only passes with the exact ratio 160/70 = 2.2857 (with
     2.29 it misses by 0.009 °C). Suggest the spec say so.
   - Spec 3.2 says mixing 383 with 383.15 gives 1.016; computed 1.0154 (cosmetic).
3. **Done (2026-11-26): `physics-spec.md` v0.2 and `build-plan.md` v1.0 copied into the repo root**
   and linked from `README.md`.
4. **Done (2026-11-27): Forecasts contract decided (`CC-003`)** — added optional `forecast` block
   on `TwinOutput` and forecast metric IDs to `METRIC_IDS` in `packages/shared`.
5. **Confirm the three defaults** (plan section 12, item 1): SSE, simulator as a separate process,
   hot-spot is virtual. The contracts assume all three.
6. **Assign owners and dates** for ADR-7 (W2, done), ADR-8 (W3, done), ADR-9 (W4, done).
7. **Node floor raised to `>=22.22.1` (2026-11-26):** `lint-staged@17.6.2` in `pnpm-lock.yaml` requires
   `node >=22.22.1`, which broke pre-commit hooks and CI on Node 20. Raised `engines.node`, `.nvmrc`,
   `README.md`, and CI matrix to Node `22.22.1` / `22` (see updated ADR-12).
8. **`handoff.md` §5 corrected (2026-11-26):** earlier draft claimed W2 was in progress (154 tests,
   ADR-7 z-sweep). Verified `packages/twin-core/src/dga/` contains only `.gitkeep`. Treat future
   handoff updates as unverified until confirmed in the repo.
9. **ADRs 1, 3, 4, 5 added & index updated (2026-11-26):** documented build-plan §2.5 defaults and
   listed ADR-7/8/9 as `Proposed (W2/W3/W4 pending)` in `docs/adr/README.md`.

## Job log

Newest first.

### W9: QA, docs, research note, and deploy polish (done 2026-11-28)

**Built**

- `Dockerfile`, `docker-compose.yml`, `apps/web/src/server.ts`: converted `Dockerfile` to a 3-stage build (`deps`, `build`, `runner`) that pre-builds `@twin/web` `dist/` during `docker build` and uses an exec-form `ENTRYPOINT` (`exec ./apps/<app>/node_modules/.bin/tsx ...`) so `PID 1` is `node` and handles `SIGTERM` cleanly; added `SIGINT`/`SIGTERM` shutdown in `apps/web/src/server.ts`.
- `scripts/verify-acceptance.ts`, `package.json` (`test:acceptance`), `apps/web/playwright.live.config.ts`, `apps/web/e2e/live-acceptance.spec.ts`: automated end-to-end `AT1`–`AT10` verification against the live `Docker Compose` stack (`API + MongoDB 7 + Simulator + Web`) plus live Chromium Playwright acceptance.
- `apps/web/scripts/capture-screenshots.mjs` & `docs/screenshots/*.png`: captured 6 live-stack screenshots (`overview-normal.png`, `overview-arcing.png`, `explain-drawer.png`, `gas-duval.png`, `history-replay.png`, `whatif-at7.png`).
- `docs/research-note.md`, `docs/demo-script.md`, `docs/deploy.md`, `docs/status/w9.md`, `README.md`: short research note grounded strictly in `physics-spec.md` v0.2 and `ADR-1`–`ADR-12` (grouped sources, verified vs `ours`, unread/paywalled standards, exclusions), ~3-min demo script, managed MongoDB deployment guide, and updated `README.md` with embedded screenshots and Mermaid architecture diagram.

**How to run**

```sh
docker compose up -d --build --wait
pnpm test:acceptance
pnpm --filter @twin/web test:e2e:live
pnpm check
```

**Evidence**

- `docker compose up -d --build --wait`: all 4 containers (`mongo`, `api`, `simulator`, `web`) built and reported healthy in `47.9s`; `PID 1` verified as `node`.
- `pnpm test:acceptance`: `AT1`–`AT10` passed against the live Docker stack (`AT1`/`AT8`: `864` pts, `0` critical alerts, `0.000/10m`, `0` chatter; `AT2`: peak `133.9 °C` -> `69.6 °C`; `AT3`: `T1 -> T2 -> T3`, cap `45`; `AT4`: `D2`, cap `25`; `AT5`: residual alert + `0` gas alerts; `AT6`: SSE frame == `?at=ISO`; `AT7`: `127.51 °C`, headroom `1.125 pu`; `AT9`: healthchecks; `AT10`: `UnavailableParameterError` / `null` + flag).
- `pnpm --filter @twin/web test:e2e:live` and `pnpm --filter @twin/web test:e2e` (mock mode) passed in Chromium.

**Not verified**

- External cloud hosting deployment (managed MongoDB + Render/Fly/Railway) and narrated ~3-minute recorded demo video (requires external cloud/recording accounts outside the sandbox).

### Post-W8 audit fixes (done 2026-11-28)

**Built**

- `packages/twin-core/src/alerts/engine.ts`, `packages/twin-core/src/config/w4-params.ts`, `packages/twin-core/src/alerts/alerts.test.ts`: eliminated `dga.c2h2.rising` chatter (130 raises in 4000-tick `arcing`, 61 false raises at 1 ppm in `thermal_fault`) by replacing 1-tick EWMA derivative spikes with a 288-sample (24 h) rolling EWMA OLS window (`regressGasRate`), requiring `>= 15 min` window and `>= 2.0 ppm` net gas rise, raising `alerts.c2h2.minPpm` to `1.5 ppm`, and adding rate hysteresis (`<= 25 ppm/yr` for `6` ticks) while keeping concentration hysteresis clearing (`offDelay = 2`).
- `apps/api/src/store/history.ts`, `apps/api/src/store/mongo.ts`, `apps/api/src/store/history.test.ts`, `apps/api/src/app.test.ts`, `apps/web/src/pages/HistoryPage.tsx`: clamped downsampling bucket widths in `downsampleTicks` and `MongoStore.getHistory` to actual `[firstTick, lastTick]` timestamps within `[from, to]` so wide ranges return `~points` instead of collapsing into 1 bucket; ensured `HistoryPage` re-syncs its anchor if `simTime` resets backward.
- `apps/web/package.json` (`3b42806`): added missing `vite: ^6.4.6` devDependency matching `pnpm-lock.yaml`, unblocking `pnpm install --frozen-lockfile` in GitHub Actions CI.

### W8: Web, history, replay, what-if, gas, and explain (done 2026-11-27)

**Built** (all in `apps/web` + `docs/status/w8.md`)

- `src/utils/dga.ts` & `src/components/DuvalTriangleSvg.tsx`: exact Duval Triangle 1 zone polygons (`PD`, `T1`, `T2`, `T3`, `D1`, `D2`, `DT`), ternary SVG projection, trajectory trail from recent history, and IEC 60599 ratio helpers.
- `src/pages/HistoryPage.tsx`, `src/context/TwinContext.tsx`, `src/components/AppShell.tsx`: `2 h / 8 h / 24 h / 7 d` range selector, multi-series charts with alert markers, and shared `replayAsOf` slider + persistent replay banner syncing all panels to the selected historical moment (AT6).
- `src/pages/GasPage.tsx`: DGA summary cards, custom SVG Duval Triangle 1, IEC 60599 ratio table (including dual `D1, D2`), and IEEE C57.104-2019 7-gas table with Tables 1–4 thresholds (`Not available` on blanks), ADR-7 rates, and `gasTimeToLimit` SE bands.
- `src/pages/WhatIfPage.tsx` & `src/components/ExplainDrawer.tsx`: load (`K`), ambient (`°C`), and horizon controls, Spec 9.2 AT7 preset (`~127.5 °C`), loading headroom, projected RUL, stated projection assumptions (`ours`), and enriched Explain drawer with `verified`/`ours` badges and replay context.
- `src/api/mock-client.ts`: 96-tick (8 h) initial history, `at`-projected alert replay, IEC 60076-7 analytical `runWhatIf`, and full `METRIC_IDS` explain support.

**How to run**

```sh
pnpm --filter @twin/web test:coverage
pnpm --filter @twin/web test:e2e
pnpm check
```

**Evidence**

- `pnpm --filter @twin/web test:coverage`: Vitest suite passing (`server`, `format`, `dga`, `client`, `overview`, `alerts`, `history-replay`, `gas`, `whatif`).
- `pnpm --filter @twin/web test:e2e`: Playwright Chromium tests (`smoke.spec.ts` + `w8.spec.ts`) passing on desktop and mobile viewports.
- `pnpm check` (`format:check`, `lint`, `typecheck`, `test`) clean across the workspace.

**Not verified**

- Live Docker Compose multi-container run (`mongo`, `api`, `simulator`, `web` — no Docker daemon in sandbox).

**Deviations from the plan**

- None. No change to `packages/shared`.

### W7: Web, live dashboard and alerts (done 2026-11-27)

**Built** (all in `apps/web` + `docs/status/w7.md`)

- `vite.config.ts`, `index.html`, `src/server.ts`: replaced the W0 web stub with a Vite + React + TypeScript SPA and static/health/runtime-config server (`/health`, `/config.js` injecting `API_PUBLIC_URL`, SPA route fallback, auto-build fallback if `dist/index.html` is absent).
- `src/api/types.ts`, `src/api/client.ts`, `src/api/mock-client.ts`: REST + SSE client using `@twin/shared` contracts and standalone deterministic mock API (`?mock=1` or `VITE_USE_MOCK=true` or in-app switch) supporting all 5 scenarios (`AT1`–`AT5`), speed control, play/pause/step/reset, alert ack, and explain entries.
- `src/context/ThemeContext.tsx`, `src/context/TwinContext.tsx`, `src/context/ExplainContext.tsx`: light/dark theme persistence, SSE live stream + shared `replayAsOf` slot for W8, and Explain drawer state.
- `src/components/AppShell.tsx`, `HealthGauge.tsx`, `KpiTiles.tsx`, `LiveCharts.tsx`, `GasBars.tsx`, `AlertsPanel.tsx`, `AlarmHealthMini.tsx`, `ExplainTrigger.tsx`, `ExplainDrawer.tsx`: `"SIMULATED DATA"` banner, simulated clock, scenario/speed/playback controls, semi-circular health gauge with sub-scores & override cap banner, virtual hot-spot & KPI tiles (`"Not available"` + tooltip on `null`s), Recharts temperature & load charts, 7-gas C57.104 bars, filterable alerts with ack + ISA-18.2/EEMUA 191 mini-panel, and Explain triggers on every metric.

**How to run**

```sh
pnpm --filter @twin/web dev     # open http://localhost:5173/?mock=1 for standalone mock mode
pnpm --filter @twin/web build
pnpm --filter @twin/web start
pnpm --filter @twin/web test:coverage
pnpm --filter @twin/web test:e2e
```

**Evidence**

- `pnpm --filter @twin/web test:coverage`: Vitest unit/component suite passing (server handler, formatters, API/SSE client, overview live SSE/cap/null/explain/theme/controls, alerts filter & ack).
- `pnpm --filter @twin/web test:e2e`: Playwright Chromium smoke test passing on desktop and mobile (`390x844`) viewports.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, and `pnpm --filter @twin/web build` clean.

**Not verified**

- Live Docker Compose multi-container run (`mongo`, `api`, `simulator`, `web` — no Docker daemon in sandbox).

**Deviations from the plan**

- Included a functional `ExplainDrawer` shell backed by `/api/assets/:id/explain/:metricId` (and mock explain) so every Explain trigger is immediately interactive before W8. No change to `packages/shared`.

### W6: API and persistence (done 2026-11-27)

**Built** (all in `apps/api` + `docs/status/w6.md`)

- `config.ts` & `logger.ts`: environment config loader (`PORT`, `MONGO_URL`, `MONGO_DB`,
  `SIMULATOR_URL`, `CORS_ORIGIN`, `LOG_LEVEL`, `DEFAULT_TICK_MINUTES`, `MAX_INGEST_BATCH_SIZE`) and
  structured `pino` logger.
- `store/types.ts`, `store/history.ts`, `store/memory.ts`, & `store/mongo.ts`: `TwinStore`
  abstraction with `InMemoryStore` (for CI/unit tests) and `MongoStore` (MongoDB 7 time-series
  collections `readings` and `twin_states` per ADR-5, indexed `assets`, `alerts`, and `snapshots`,
  server-side `$group` bucket aggregation for `/history`, and `resetRunState()`).
- `twin-service.ts`: per-asset async serialization lock, `Twin` + `AlertEngine` snapshot hydration
  and persistence across restarts, idempotent ingest across equivalent ISO offsets, causal
  out-of-order rejection (`400 validation_error`), CC-002 `422 unavailable_parameter` startup check,
  AT6 replay lookup (`?at=ISO`), alert acknowledgement on the simulated clock, `whatIf`, and
  `explain`.
- `sse.ts`, `sim-proxy.ts`, `app.ts`, & `index.ts`: `SseHub` (`tick`, `alert`, `sim` events +
  heartbeats), simulator control proxy (`/api/sim/status|scenario|reset|speed|start|stop|step|fast-forward` per CC-004, with `502` on
  upstream failure and API run-state reset on `/api/sim/reset`), Express 5 routes with `cors` locked
  to `CORS_ORIGIN`, Zod validation, `ApiError` handler, and graceful shutdown.

**How to run**

```sh
pnpm --filter @twin/api test:coverage
pnpm --filter @twin/api start
```

**Evidence**

- Supertest suite (`app.test.ts`): health, asset provenance, CORS locking, CC-002 `422`,
  idempotent ingest across ISO offsets, out-of-order rejection, batch size cap (`1000`), snapshot
  restart continuity, history downsampling, AT6 replay (`state`, `explain`, `alerts?at=`), `409`
  cleared-alert ack conflict, AT7 what-if (`~127.5 °C`), simulator proxy + reset, live SSE stream
  (`ingest -> SSE` latency `< 200 ms`), and live `SimulatorController -> API` HTTP ingest.
- MongoDB 7.0 integration test (`mongo.test.ts`): verified real `timeseries` collections,
  aggregation pipeline downsampling, snapshot restart resume, alert ack persistence, and reset.

**Not verified**

- Docker Compose multi-container run (no Docker daemon in sandbox).

**Deviations from the plan**

- CC-004 accepted and implemented (`packages/shared/src/paths.ts` + `docs/contract-changes.md`) for
  `/api/sim/start`, `/api/sim/stop`, `/api/sim/step`, `/api/sim/fast-forward`, `/api/sim/truth`.
- Documented `MAX_INGEST_BATCH_SIZE = 1000` and causal out-of-order rejection per CC-001 open
  question 4 in `docs/status/w6.md`.

### W5: Simulator (done 2026-11-27)

**Built** (all in `apps/simulator` + `docs/status/w5.md`)

- `rng.ts` & `clock.ts`: deterministic Mulberry32 seeded PRNG + Box-Muller Gaussian noise and
  simulated clock (`5`-min ticks, `ticksPerSecond` speed control, ISO simulated timestamps).
- `config.ts`: sourced `ours`-tagged plant perturbation bounds (`±5%` `dthetaOrK`, `±8%` `tauOMin`,
  `±3%` `dthetaHrK`, `+45%` cooling failure multipliers, matching ADR-9) and sensor-effect assumptions
  (noise, `0.1 ppm` DGA resolution + `1.0 ppm` `c2h2MinResolutionPpm`, warmup window, low-rate
  dropouts and stale samples).
- `plant.ts`: perturbed IEC 60076-7 plant thermal model (`createPlantModel`) with a dev-only
  `PlantTruth` channel exposing `trueHotSpotC` (never sent in `Reading`).
- `scenarios.ts` & `engine.ts`: five deterministic scenarios (`normal`, `heatwave`, `thermal_fault`,
  `arcing`, `cooling_failure`) with monotonic gas production recipes targeting Duval `T1 -> T2 -> T3`
  and `D2`, plus `stepBatch` for fast-forward.
- `ingest.ts`, `server.ts`, & `index.ts`: `/api/ingest` and chunked `/api/ingest/batch` client,
  HTTP control server (`/health`, `/api/sim/status`, `/api/sim/scenario`, `/api/sim/reset`,
  `/api/sim/speed`, `/api/sim/start`, `/api/sim/stop`, `/api/sim/step`, `/api/sim/fast-forward`,
  dev-only `/api/sim/truth`), playback loop, and optional `SIM_TRUTH_LOG` NDJSON output.

**How to run**

```sh
pnpm --filter @twin/simulator test:coverage
pnpm --filter @twin/simulator start
```

**Evidence**

- Byte-identical JSON output verified for same seed across all 5 scenarios.
- Offline acceptance tests (`createSimulator` -> `createTwin` + `createAlertEngine`) pass across
  multiple seeds for all five scenarios (AT1–AT5).
- HTTP control routes and ingest client verified via in-process handler and mock-fetch tests
  (loopback socket test guarded by `canUseLoopback()`).

**Not verified**

- Live integration with `apps/api` (W6) and Docker Compose build/healthcheck (no Docker in sandbox).

**Deviations from the plan**

- None. No change to `packages/shared`.

### W4: Core, alert engine (done 2026-11-27)

**Built** (all in `packages/twin-core` + `docs/adr/0009-residual-alert-threshold.md`)

- `config/w4-params.ts` and `config/demo-asset.ts`: sourced parameters for EWMA smoothing (`N = 3`,
  `alpha = 0.5`), hysteresis (`delta = 0.05`), consecutive on/off delays (`N_on = 3` warning/info,
  `N_on = 2` critical, `N_off = 2`), ADR-9 top-oil residual (`8.0 K`), rate-of-rise rules (`C2H2`,
  `PD`), health thresholds (`60` / `40`), and ISA-18.2 / EEMUA 191 KPI targets.
- `alerts/params.ts`: parameter resolver reusing `resolveLoadingLimits` (`110 °C` TUP / `98 °C`
  NORMAL continuous limit) and surfacing `.unavailable` flags on blanks.
- `alerts/engine.ts`: pure rule engine (`stepAlerts`, `ackAlert`, `createAlertEngine`) implementing
  all spec 7.3 rules + ADR-9 top-oil residual rule, rate-of-rise evaluation, per-rule de-duplication,
  dropout hold behaviour, JSON-safe `AlertEngineState`, and `raised -> acknowledged -> cleared` state
  machine with `evidence` for the explain drawer.
- `alerts/kpis.ts`: `computeAlarmKpis` computing alarms per 10 min, daily rate, flood detection
  (`> 10` in 10 min), chattering count, stale alarms (`> 24 h`), priority split, and spec 7.2
  target checks.
- `docs/adr/0009-residual-alert-threshold.md` and `explain/registry.ts`: documented ADR-9 (`8.0 K`,
  `ours`) and wired its threshold/source into `explain('thermal.topOilResidualC')`.

**How to run**

```sh
pnpm --filter @twin/twin-core test:coverage   # 151 tests, 98.35% line coverage
pnpm lint && pnpm typecheck && pnpm test:ci
```

**Evidence**

- AT1 3-day normal-scenario replay (864 ticks × 5 min with daily cycle, ~2.5 K plant mismatch, 15%
  DGA noise, PD scatter): `0` critical alerts, `< 1` alarm per 10 min, `0` chattering, no flood,
  all spec 7.2 targets met.
- Unit tests cover threshold anti-flicker/hysteresis, ADR-7 single-tick DGA noise suppression,
  AT4 C2H2/PD/Health alerts, AT5 residual alert, sensor dropout hold, snapshot determinism,
  `ackAlert` transitions, and flood/chattering/stale KPI detection.
- `lint`, `typecheck`, and `test:ci` clean across all workspace packages.

**Not verified**

- Not yet integrated into `apps/api` (W6) or `apps/simulator` (W5).

**Deviations from the plan**

- None. No change to `packages/shared`.

### W3: Core, PD, health, forecast, explain (done 2026-11-27)

**Built** (`packages/shared` CC-003 + `packages/twin-core`)

- `packages/shared/src/schemas/twin-output.ts` (`CC-003`): optional `forecast` block on `TwinOutput`
  (`rulHoursProjected`, `projectedFaa`, `gasTimeToLimit`, `healthTrend`) plus forecast metric IDs in
  `METRIC_IDS`.
- `config/w3-params.ts` and `config/demo-asset.ts`: sourced config parameters for PD tracking, Health
  Index weights/bands/caps/sub-scores (ADR-8), and forecasts.
- `math/linear.ts`: shared piecewise-linear interpolation and OLS trend helpers.
- `pd/`: unit-relative baseline tracking (initial quiet window + slow EWMA frozen during bursts),
  `baselineRatio`, OLS `activitySlopePerHour`, and missing-sample flags (`physics-spec.md` 5.2).
- `health/` and `docs/adr/0008-health-subscores.md`: piecewise-linear sub-scores (`gas`, `thermal`,
  `life`, `pd`), weighted Health Index (`0.40/0.20/0.20/0.20`), spec 6.1 bands, spec 6.3 override
  caps (`25` and `45`), and ADR-8 weight sensitivity check.
- `forecast/`: `whatIf(snapshot, scenario)` (thermal/aging roll-forward, steady state, headroom
  bisection to `<= 120 °C` with dynamic check, `rulHoursAtRate`), plus online `rulHoursProjected`,
  `gasTimeToLimit` (with SE band), `projectGasPpm`, and `healthTrend` (`"if the trend continues"`).
- `explain/`: `explain(out, metricId)` registry for all 35 `METRIC_IDS` with formulas, inputs,
  thresholds, and `verified`/`ours` sources.
- `twin.ts`: `createTwin(cfg)` and `restoreTwin(snapshot)` implementing `TwinCoreApi` with JSON-safe
  `TwinSnapshot` round-tripping and flag propagation (`aging.lNormal.assumedForNormalPaper`, dropouts,
  unavailable DGA cells).

**How to run**

```sh
pnpm test:ci    # twin-core: 139 tests, 98.66% line coverage; shared: 81 tests, 97.2% line coverage
pnpm check      # format:check, lint, typecheck, test
```

**Evidence**

- Spec 9.2 / AT7 what-if check: `K = 1.2`, `30 °C` ambient rises monotonically toward `~127.49 °C`
  hot-spot (`~62.51 K` top-oil rise).
- Spec 9.2 override check: `C2H2` at `2 ppm` Table 2 limit forces `HI <= 25` (`cap.value = 25`).
- Explain registry passes `ExplainEntrySchema` across all 35 `METRIC_IDS` for normal, arcing, and
  unavailable outputs.
- Whole repo: `format`, `lint`, `typecheck`, and `test:ci` clean across all 5 workspace packages.

**Not verified**

- Fixed site-specific PD limits (`physics-spec.md` 5.2) remain optional/omitted in the default demo
  asset.
- Not yet integrated into `apps/api` (W6) or `apps/simulator` (W5).

**Deviations from the plan**

- `CC-003` added optional `forecast` and forecast metric IDs to `packages/shared` (keeping full
  `contracts-v1` backwards compatibility).

### W2: Core, gas analysis (done 2026-11-26)

**Built** (all in `packages/twin-core`)

- `config/dga-tables.json` and `config/dga-table.ts`: C57.104-2019 Tables 1 to 4 (all columns/rows
  from `physics-spec.md` 4.1 with blanks preserved as `null` / `unavailable`) plus IEC 60599 ratio
  table (4.4) and ADR-7 online rate parameters wired into `buildAssetConfig`.
- `dga/params.ts`: per-gas threshold resolution preserving blanks as `unavailable` per gas.
- `dga/tdcg.ts`: Total Dissolved Combustible Gas (`H2 + CH4 + C2H6 + C2H4 + C2H2 + CO`, excluding
  `CO2`), returning `null` when any combustible gas is missing.
- `dga/duval.ts`: Duval Triangle 1 percentages and classifier (`PD` checked before `T1`, all 7 zones).
- `dga/iec.ts`: IEC 60599 ratio classifier driven by `dga-tables.json`, including dual `['D1', 'D2']`.
- `dga/rate.ts`: trailing-window OLS regression in `ppm/year` with slope SE and residual SE.
- `dga/status.ts` and `dga/model.ts`: C57.104-2019 Tables 1–4 status engine, `stepDga` with
  JSON-safe `DgaState`, hold-last-value on unsampled ticks, dropout flags, normal-status gating,
  and worst-gas-wins `overallStatus` (`3` wins even when another gas has a blank cell).
- `packages/twin-core/scripts/rate-sweep.ts`, ADR-7 (`docs/adr/0007-dga-rate-adaptation.md`),
  `docs/status/w2.md`: 200-seed z-sweep justifying `minSamples = 6, z = 5.0`.

**How to run**

```sh
pnpm --filter @twin/twin-core test:coverage   # 107 tests, 99.73% line coverage
pnpm --filter @twin/shared exec tsx ../../packages/twin-core/scripts/rate-sweep.ts
```

**Evidence**

- All 6 Duval Triangle 1 test vectors from `physics-spec.md` 9.3 pass.
- All 6 IEC 60599 cases plus the dual `['D1', 'D2']` overlap pass.
- Every C57.104-2019 status path (1, 2, 3), blank-cell `null` + flag behavior, and Status 3 dominance
  over blank cells tested.
- 200-seed z-sweep: `minSamples = 6, z = 5.0` produces `18 / 172,800` (`0.010%`) false Status 3 ticks
  over 3-day noisy baselines while detecting 100% of developing `C2H4` ramps (median 10 ticks).
- `twin-core`: 107 tests passing, 99.73% line coverage; `shared`: 80 tests passing; format, lint,
  and workspace typecheck clean.

**Not verified**

- Blank C57.104-2019 cells and IEC 60599:2022 remain unverified in `physics-spec.md`.
- Not yet wired into `TwinCoreApi` (`createTwin`, W3) or simulator (`apps/simulator`, W5).

**Deviations from the plan**

- No change to `packages/shared`. `o2n2Basis` and `ageClass` are validated in `twin-core`.

### W1: Core, thermal and aging (done 2026-11-25)

**Built** (all in `packages/twin-core`; commit `072c3dc`)

- `config/`: every parameter is `{ value, unit, source, tag }` with tag `verified` or `ours`. The spec
  2.3 thermal table is kept as data with its blanks. Demo asset TR-01 (TUP, ONAF, outdoor) from spec 2.4,
  loading limits from 2.6, aging constants from section 3. Readers return the blanks as
  `<key>.unavailable` flags and never guess.
- `thermal/`: exact exponential update (spec 2.1), steady state, steady-state initial state (2.5), virtual
  hot-spot, top-oil residual, loading limits.
- `aging/`: TUP and NORMAL aging factor, accumulation, LOL%, RUL, equivalent aging factor. The 273/383
  pair is checked together at load time.
- `thermal-aging.ts`: `advance(params, state, input, dtMin)` steps both, with aging integrated on
  sub-steps of at most 1 minute (config, tag ours).
- ADR-2 (thermal update form), ADR-6 (config with sources), CC-002 (proposal), `docs/status/w1.md`.

**How to run**

```sh
pnpm --filter @twin/twin-core test:coverage   # 73 tests, enforces 90% lines
pnpm check                                    # everything
```

**Evidence**

- **Golden test (spec 9.1): passes.** The five published steps match to 3.6e-7 °C, far inside three
  decimals.
- Steady state: K = 1 at 20 °C gives 98.1 °C hot-spot. K = 1.2 at 30 °C gives 62.5 K top-oil rise and
  127.5 °C hot-spot (the AT7 numbers).
- Aging: TUP gives 1 at 110 °C, 0.285 at 98.1 °C, 5.54 at 127.5 °C; NORMAL gives 1.259921 at 100 °C.
- Spec 2.2's claim reproduced independently: explicit Euler is off by 6.22 K at 15-minute steps and
  0.211 K at 1-minute steps (spec: about 6.2 and 0.21).
- The tests catch real faults: I broke the model three ways (dropped `k11`, the rounded R = 2.29, a
  hot-spot ignoring `dtheta_h2`) and each was caught. The model was restored afterwards.
- Whole repo: format, lint, typecheck and 160 tests green; `twin-core` line coverage 100%.

**Not verified**

- **Only ONAF is usable.** The spec leaves `k21` blank for every other cooling mode, so those give
  "unavailable". The spec also says the Table 2.3 column layout is unconfirmed. Not something W1 can fix.
- **NORMAL paper life:** the spec gives 180,000 h only at the 110 °C reference. I applied it to NORMAL
  paper as an assumption, tagged `ours` and flagged `aging.lNormal.assumedForNormalPaper`.
- **Parameters are `verified` as far as the spec says.** Several are single-source (marked in each
  `source` string), and the spec itself asks that they be checked against the standard. I could not open
  the standards.
- Not yet run inside the API or simulator (W5, W6). CI has never run.

**Deviations from the plan**

- R is derived from the two loss values (160 kW, 70 kW) instead of stored as 2.29.
- Aging is integrated on 1-minute sub-steps while the temperatures use one exact step per tick (they give
  identical temperatures; the sub-steps only affect aging). This is the plan's ADR-2 default.
- No change to `packages/shared`.

**No invented numbers.** Everything in config traces to a spec section. The only values that are
`ours`: the 1-minute sub-step, the 0% initial life consumed, and L_normal for NORMAL paper.

### W0: Platform and contracts (done 2026-11-24)

**Built**

- pnpm workspace with a shared version catalog; TypeScript `strict` (plus `noUncheckedIndexedAccess`);
  ESLint with `no-explicit-any`; Prettier; EditorConfig.
- Commit hooks: lint-staged on commit, and a Conventional Commits check on the message.
- `packages/shared` (`@twin/shared`), the contract package:
  - zod schemas and inferred types for `Reading`, `TwinOutput`, `AlertEvent`, `ExplainEntry`,
    `AssetConfig`, `TwinSnapshot`, what-if, and every REST request and response body.
  - `TwinCoreApi` types (what W1 to W4 implement), `apiPaths` and route patterns, SSE encode and
    decode helpers, error classes with an HTTP status map, units and time helpers.
  - `@twin/shared/mocks` (typed factories) and 14 JSON fixtures generated from them.
- `packages/twin-core`: empty skeleton with a folder per module and the 90% line-coverage gate.
- Stub services `apps/api`, `apps/simulator`, `apps/web`, each answering `/health`, so Compose has
  something to run.
- `docker-compose.yml` (mongo, api, simulator, web with healthchecks), `Dockerfile`, `.env.example`.
- GitHub Actions CI: format, lint, typecheck, tests with coverage on Node 20 and 22, and a Compose
  validation job. PR template that asks for evidence and a contract-change note.
- Docs: ADR template and index, ADR-10 (shared packages export source), ADR-11 (zod is the contract
  source), ADR-12 (toolchain pins), `docs/contract-changes.md` (CC-001), `docs/status/w0.md`.

**How to run**

```sh
pnpm install
pnpm check                                  # format, lint, typecheck, test
pnpm test:ci                                # tests with coverage
pnpm --filter @twin/shared fixtures         # regenerate fixtures from the typed mocks
docker compose up --build                   # see "Not verified" below
```

**Evidence**

- `pnpm check` is green in a **fresh clone** (frozen lockfile): format, lint, typecheck and 89 tests
  (80 shared, 3 web, 2 each for api, simulator and twin-core).
- `@twin/shared` line coverage is 97%.
- The contract types are checked against the plan's section 3 interfaces at compile time. I broke
  one interface on purpose and confirmed `pnpm typecheck` failed, then restored it.
- The commit hooks work: the commit ran lint-staged, and a non-conventional message was rejected.
- The three stubs were started with the same `start` script the containers use and each answered
  `/health`; the web stub also served its placeholder page.

**Not verified**

- **Docker images were never built or run.** The sandbox has no Docker daemon. `docker compose config`
  validates the file, but the `Dockerfile` build and container healthchecks (which use `wget` in
  `node:22-alpine`) are untested. First thing to try on a machine with Docker.
- GitHub Actions has never run (no remote). It mirrors commands that pass locally.
- The fresh-clone test ran on Linux with a warm package cache, so the 5-second figure is not a
  cold-machine time. The plan's "under 5 minutes" target is a G4 item and is still open.

**Deviations from the plan**

Every addition beyond plan section 3 is listed in `docs/contract-changes.md`, CC-001. The main ones:
a `Tick` type (reading plus output) returned by `/state` and the SSE `tick` event; SSE `alert` and
`sim` events; `at` on the alerts query for replay; `POST /api/sim/speed` and `GET /api/sim/status`;
`restoreTwin` standing in for the static `Twin.restore`; and stable `METRIC_IDS` for the explain
drawer. One assumption is tagged "ours": health scores run 0 to 100.

**No invented numbers.** Mock and fixture values are illustrative placeholders, labelled as such and
kept out of config. The only domain constant added is the 365-day year used to convert ppm to ppm per
year, tagged "ours" as part of the open ADR-7.

## Next step

All W0–W9 engineering deliverables and local Gate G4 checks are complete. Remaining external submission items: host `api`, `simulator`, and `web` against a managed MongoDB (`docs/deploy.md`) and record the ~3-minute walkthrough video (`docs/demo-script.md`).

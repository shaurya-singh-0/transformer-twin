# Transformer Digital Twin: End-to-End Build Plan (v1.0)

Written from two seats: **senior developer** (architecture, contracts, quality) and **product manager** (scope, sequencing, gates, risks).
Audience: the tech lead (you) and any builder or worker that picks up a slice of this project.

**Source of truth for all physics, parameters and thresholds: `physics-spec.md` v0.2.** This plan never restates numbers that live there.

---

## 1. Product definition

### 1.1 What we are building

A web application that shows the **live condition of one power transformer** (TR-01, a simulated asset), computed by a physics-based model, with alerts, history, replay and a what-if simulator. Every computed number can explain itself (formula, standard, thresholds).

### 1.2 Why (the brief)

Issued by Rugged Monitoring. Must-haves: live health view from simulated sensor data (temperatures, load, dissolved gas, partial discharge); alerts when health degrades; history you can look back through. Graded on: domain research depth, working end-to-end flow, design decisions and trade-offs, code quality, clarity of explanation. Submit: research note, repo + deployed link or demo video, README.

### 1.3 Users and jobs

| User                         | Job to be done                                 | Where it is served              |
| ---------------------------- | ---------------------------------------------- | ------------------------------- |
| Reliability / asset engineer | "Is this transformer healthy, and why?"        | Overview, explain drawer        |
| Reliability engineer         | "What is developing, and how fast?"            | Gas analysis, trends, forecasts |
| Operations engineer          | "Can I load it harder tonight?"                | What-if, headroom               |
| Supervisor / reviewer        | "What happened last week, and what did we do?" | History, replay, alerts         |

### 1.4 Scope (MoSCoW)

| Priority   | Item                                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------------------------- |
| **Must**   | Simulated sensors (load, ambient, top-oil, 7 gases, PD) with five scenarios                                       |
| **Must**   | Physics twin: thermal (virtual hot-spot), aging and remaining life, DGA status, Duval, health score with override |
| **Must**   | Alerts with severity, hysteresis, acknowledge                                                                     |
| **Must**   | Live dashboard, history with time range, replay slider                                                            |
| **Must**   | README, research note, deployed link or demo video                                                                |
| **Should** | What-if simulator and loading headroom                                                                            |
| **Should** | "Explain this number" drawer                                                                                      |
| **Should** | Model-vs-measured top-oil residual alert (needed for the cooling-failure scenario)                                |
| **Should** | Short-term forecasts (gas time-to-limit, health trend)                                                            |
| **Could**  | IEC ratio panel, moisture multiplier, alarm-health KPI panel, Duval pentagon                                      |
| **Won’t**  | Real 3D model, ML models, real device protocols, multi-asset fleet, authentication                                |

### 1.5 Success measures

- A reviewer can clone the repo, run one command, and see a live twin within 5 minutes.
- All five scenarios behave as specified in section 8.
- Every number on screen is traceable to a spec section or labelled "assumption (ours)".
- The golden thermal test (spec section 9.1) passes to three decimals.

---

## 2. Architecture

### 2.1 Stack

**MERN with TypeScript end to end** (Node 20+, Express, MongoDB, React + Vite).

| Concern      | Choice                                                                 | Reason                                  |
| ------------ | ---------------------------------------------------------------------- | --------------------------------------- |
| Monorepo     | pnpm workspaces                                                        | One repo, shared types, simple          |
| Language     | TypeScript, `strict`                                                   | Contracts enforced at compile time      |
| Validation   | zod                                                                    | Runtime validation matches shared types |
| Tests        | Vitest (all packages), Supertest (API), Playwright (e2e)               | One runner for most things              |
| Storage      | MongoDB, time-series collections for readings and twin states          | Native to MERN, fits sensor data        |
| Live updates | Server-sent events                                                     | One-way feed, simpler than WebSocket    |
| Charts       | Recharts or ECharts for time series; custom SVG for the Duval Triangle | Speed of build                          |
| Logging      | pino                                                                   | Structured logs                         |
| Packaging    | Docker Compose (mongo, api, simulator, web)                            | One-command run                         |

### 2.2 Repository layout

```
/
├─ packages/
│  ├─ shared/        types, zod schemas, API contract, units          (W0)
│  └─ twin-core/     pure TS physics: thermal, aging, dga, pd, health,
│                    alerts, forecast, explain registry, config         (W1-W4)
├─ apps/
│  ├─ simulator/     scenario engine, simulated clock, seeded RNG      (W5)
│  ├─ api/           ingestion, twin service, persistence, SSE, what-if (W6)
│  └─ web/           React dashboard                                   (W7, W8)
├─ scripts/          fixtures generator (Python, one-off), seed tools
├─ docs/             research note, ADRs, status, demo script          (W9)
├─ physics-spec.md   source of truth
├─ docker-compose.yml
└─ README.md
```

### 2.3 Data flow

```
simulator ──POST /api/ingest──▶ api ──▶ twin-core.step(reading) ──▶ TwinOutput
                                 │                                    │
                                 ├─ persist reading + twin state (Mongo time-series)
                                 ├─ alert engine (rules, hysteresis) ─▶ alerts collection
                                 └─ SSE broadcast ──▶ web (live) ; REST ──▶ web (history, replay, what-if)
```

### 2.4 Principles (senior-developer rules)

1. **Physics lives in `twin-core` only.** Pure functions and serialisable state; no I/O, no clocks, no randomness. This makes it testable and reusable.
2. **Contracts first.** `packages/shared` is frozen before parallel work starts (gate G0). Changes need a contract-change note.
3. **Mock first, integrate second.** Every worker can run and test against fixtures or mocks of its neighbours.
4. **Determinism.** Simulated clock + seeded RNG: the same seed gives the same run. Replay and tests depend on it.
5. **No invented numbers.** Parameters and thresholds live in config files as `{ value, source, tag }`. A blank is represented as "unavailable", never guessed (see section 6).
6. **Plant is not the twin.** The simulator’s "true" physics uses slightly perturbed parameters, so the twin has a model-vs-measured residual (otherwise the twin would check itself against itself).
7. **Hot-spot is virtual.** Sensors report top-oil, load, ambient, gases and PD. The hot-spot comes only from the twin (this is the "virtual sensing" idea the client emphasises).

### 2.5 Key decisions (record each as an ADR in `docs/adr/`)

| #     | Decision                                                | Default                                                   | Note                                                                                                                                                                                            |
| ----- | ------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADR-1 | Physics in a pure TS package                            | Yes                                                       |                                                                                                                                                                                                 |
| ADR-2 | Thermal update form                                     | Exact exponential, sub-stepped to ≤ 1 min (spec 2.1, 2.2) |                                                                                                                                                                                                 |
| ADR-3 | Simulator as a separate process posting to the API      | Yes                                                       | Mimics a real gateway                                                                                                                                                                           |
| ADR-4 | SSE over WebSocket                                      | SSE                                                       |                                                                                                                                                                                                 |
| ADR-5 | State stored per tick                                   | Yes                                                       | Makes replay a lookup                                                                                                                                                                           |
| ADR-6 | Config-with-sources and "unavailable" handling          | Yes                                                       | Section 6                                                                                                                                                                                       |
| ADR-7 | **DGA rate adaptation for online data**                 | **Open; must be decided by W2**                           | Table 4 rates are defined for 3 to 6 samples over 4 to 24 months. Our demo runs days. Proposal: regression over a trailing window converted to ppm/year, **labelled as ours, not per standard** |
| ADR-8 | Health sub-score mappings                               | **Open; must be decided by W3**                           | Not defined in the spec; propose simple piecewise-linear mappings anchored to verified thresholds                                                                                               |
| ADR-9 | Residual alert threshold (measured vs modelled top-oil) | **Open; W4 proposes**                                     | Label as ours                                                                                                                                                                                   |

---

## 3. Contracts (freeze at gate G0)

These shapes are the minimum. W0 finalises them in `packages/shared` with zod schemas.

```ts
export type GasKey = 'H2' | 'CH4' | 'C2H6' | 'C2H4' | 'C2H2' | 'CO' | 'CO2';
export type Level = 'info' | 'warning' | 'critical';

export interface Reading {
  // what a gateway sends
  assetId: string;
  ts: string; // ISO, simulated clock
  loadK: number; // per unit of rated
  ambientC: number;
  topOilC: number | null; // null = dropout
  gas: Partial<Record<GasKey, number | null>>; // ppm; missing = not sampled this tick
  pd: { qPc: number; rateHz?: number } | null;
}

export interface TwinOutput {
  assetId: string;
  ts: string;
  thermal: { topOilModelC: number; hotSpotC: number; topOilResidualC: number | null };
  aging: { faa: number; lolPct: number; rulHours: number };
  dga: {
    overallStatus: 1 | 2 | 3 | null;
    perGas: Partial<
      Record<GasKey, { ppm: number; status: 1 | 2 | 3 | null; ratePerYear: number | null }>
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
  flags: string[]; // data-quality and "parameter unavailable" notes
}

export interface AlertEvent {
  id: string;
  assetId: string;
  ruleId: string;
  level: Level;
  raisedAt: string;
  ackedAt?: string;
  clearedAt?: string;
  message: string;
  evidence: { metric: string; value: number; threshold: number; sourceRef?: string };
}

export interface ExplainEntry {
  metricId: string;
  label: string;
  value: number | string;
  unit?: string;
  formula: string; // human-readable
  inputs: Record<string, number | string>;
  thresholds?: Record<string, number | string>;
  sources: { ref: string; tag: 'verified' | 'ours' }[];
}
```

`twin-core` public API (pure, serialisable state):

```ts
createTwin(cfg: AssetConfig): Twin
twin.step(reading: Reading, dtMin: number): TwinOutput
twin.snapshot(): TwinSnapshot            // JSON-safe
Twin.restore(snapshot: TwinSnapshot): Twin
whatIf(snapshot: TwinSnapshot, s: { loadK: number; ambientC: number; durationMin: number }):
  { trace: { tMin: number; topOilC: number; hotSpotC: number; faa: number }[];
    steady: { topOilC: number; hotSpotC: number; faa: number };
    headroomLoadK: number | null; rulHoursAtRate: number | null }
explain(out: TwinOutput, metricId: string): ExplainEntry
```

REST API (owned by W6):

| Method     | Path                                            | Purpose                                   |
| ---------- | ----------------------------------------------- | ----------------------------------------- |
| POST       | `/api/ingest` and `/api/ingest/batch`           | Receive readings (batch for fast-forward) |
| GET        | `/api/assets`, `/api/assets/:id`                | Asset config and parameter provenance     |
| GET        | `/api/assets/:id/state?at=ISO`                  | Latest or at-time twin output             |
| GET        | `/api/assets/:id/history?from&to&points`        | Downsampled time series                   |
| GET        | `/api/assets/:id/stream`                        | SSE live feed                             |
| GET / POST | `/api/assets/:id/alerts`, `/api/alerts/:id/ack` | Alerts                                    |
| POST       | `/api/assets/:id/whatif`                        | What-if and headroom                      |
| GET        | `/api/assets/:id/explain/:metricId?at=ISO`      | Explain entry                             |
| POST       | `/api/sim/scenario`, `/api/sim/reset`           | Control (proxied to the simulator)        |

---

## 4. Work breakdown and workers

Ten workers, grouped by component. Each worker owns a path and does not edit outside it without a contract-change note.

| ID  | Worker                                      | Owns                                            | Size (est. days, one dev) | Depends on             |
| --- | ------------------------------------------- | ----------------------------------------------- | ------------------------- | ---------------------- |
| W0  | Platform and contracts                      | repo, tooling, CI, `shared`, Docker             | 1 to 1.5                  | none                   |
| W1  | Core: thermal and aging                     | `twin-core/thermal`, `aging`                    | 2                         | W0                     |
| W2  | Core: gas analysis                          | `twin-core/dga`                                 | 3                         | W0                     |
| W3  | Core: PD, health, forecast, explain         | `twin-core/pd`, `health`, `forecast`, `explain` | 2.5                       | W0 (W1, W2 types)      |
| W4  | Core: alert engine                          | `twin-core/alerts`                              | 2                         | W0                     |
| W5  | Simulator                                   | `apps/simulator`                                | 3                         | W0, W1 (plant physics) |
| W6  | API and persistence                         | `apps/api`                                      | 4                         | W0, core API           |
| W7  | Web: live dashboard and alerts              | `apps/web` (overview, alerts, shell)            | 3                         | W0, mock API           |
| W8  | Web: history, replay, what-if, gas, explain | `apps/web` (other pages)                        | 4                         | W0, mock API           |
| W9  | QA, docs, research note, deploy             | `docs/`, e2e, CI deploy                         | 4                         | all                    |

Total estimate about 28 developer-days. These are planning estimates; re-baseline at gate G1.

### 4.1 Rules for every worker

1. Read `physics-spec.md` v0.2 first. Use only the sections listed in your brief.
2. Do not invent a number, citation, clause or edition. If something is blank in the spec, represent it as "unavailable" and keep going (section 6).
3. Every formula function has a docstring: what it computes, the spec section, and its tag (verified or ours).
4. TypeScript `strict`; no `any` in public APIs; lint and format clean.
5. Tests ship with the code; coverage on `twin-core` stays at or above 90% of lines.
6. Open a PR per deliverable with: what changed, how to run it, evidence (test output or screenshot), and any contract-change note.
7. If blocked more than half a day, write the blocker in `docs/status/<worker>.md` and escalate to the tech lead.

---

## 5. Worker briefs

### W0 — Platform and contracts

**Goal:** a repo where every other worker can start immediately.
**Deliverables**

- pnpm workspace, TS base config, ESLint, Prettier, Vitest, commit hooks, `.editorconfig`.
- `packages/shared`: types and zod schemas from section 3, units helpers, error types.
- CI (GitHub Actions): install, lint, typecheck, test on every PR.
- `docker-compose.yml` with mongo, api, simulator, web (services can be stubs); `.env.example`.
- Fixture folder with sample `Reading` and `TwinOutput` JSON for mocks.
- ADR template and `docs/status/` folder.
  **Acceptance:** `pnpm i && pnpm test` green on a fresh clone; contract v1 tagged (`contracts-v1`); gate G0 passed.

### W1 — Core: thermal and aging

**Spec:** sections 2.1 to 2.6, 3.
**Deliverables**

- `thermal`: exact exponential update with internal sub-stepping to ≤ 1 min, steady-state function, loading limits.
- `aging`: `paper_type` flag; TUP formula with the 273/383 offset; NORMAL formula; accumulation, `LOL%`, `RUL`.
- Asset parameter config: demo asset defaults from spec 2.4 with sources.
- Tests: **golden test (spec 9.1) to three decimals**; steady-state check (K = 1, 20 °C gives about 98.1 °C); aging checks (spec 3.4, 9.2).
  **Acceptance:** all tests green; docstrings cite spec sections; no hardcoded parameters outside config.

### W2 — Core: gas analysis

**Spec:** sections 4.1 to 4.5, test vectors 9.3.
**Deliverables**

- Status engine for C57.104-2019 Tables 1 to 4 driven by **config JSON generated from the spec tables, blanks preserved**. Where a needed cell is blank, return status `null` plus a flag; never substitute.
- Default basis: O₂/N₂ ≤ 0.2, unknown age (the only fully confirmed column).
- TDCG, rate regression, change-since-last-sample.
- Duval Triangle 1 classifier with all spec test vectors.
- IEC 60599 ratio classifier, including the dual D1/D2 case.
- **ADR-7:** propose and document the rate adaptation for online data; label it as ours.
  **Acceptance:** all Duval vectors pass; status logic has unit tests for each status path; blank cells covered by a test that proves "unavailable" behaviour.

### W3 — Core: PD, health, forecast, explain

**Spec:** sections 5, 6, 8; explain metadata from every section.
**Deliverables**

- PD module: baseline tracking, baseline ratio, activity trend (no fixed pC alarm limit; spec 5.2).
- Health module: weights and caps from spec 6.3; **ADR-8** for sub-score mappings (propose, document, label as ours); band mapping.
- Forecast module: spec 8 formulas (what-if via W1’s thermal, headroom bisection, gas time-to-limit, remaining life, health trend).
- `explain` registry: one `ExplainEntry` generator per metric (hot-spot, F_AA, LOL, RUL, each gas status, Duval zone, health score and cap, forecasts), each listing formula, inputs, thresholds and sources with tags.
- `whatIf` function matching section 3 contract.
  **Acceptance:** what-if at K = 1.2, 30 °C ambient approaches about 127.5 °C hot-spot steady state (spec 9.2); override test (acetylene at limit forces score ≤ 25); every metric has an explain entry.

### W4 — Core: alert engine

**Spec:** section 7.
**Deliverables**

- Pure rule engine: EWMA smoothing, hysteresis, on-delay, rule table from 7.3, rate-of-rise rules, severity, de-duplication, state machine (raised, acknowledged, cleared).
- **ADR-9:** residual rule (measured vs modelled top-oil), threshold labelled as ours.
- Alarm KPI calculator (alarms per 10 minutes, flood detection, chattering count) per spec 7.2.
- Each alert carries `evidence` for the explain drawer.
  **Acceptance:** replaying the normal scenario produces under 1 alarm per 10 minutes and zero chattering; hysteresis tests; no alert flicker around thresholds.

### W5 — Simulator

**Spec:** sections 2.4, 4.5, 5.2 and the scenario table in section 8 of this plan.
**Deliverables**

- Simulated clock (tick = 5 simulated minutes) with speed control; seeded RNG; deterministic runs.
- "Plant" model using thermal equations with **perturbed parameters** (plant is not the twin); ground-truth hot-spot written to a dev-only channel for validation, never sent as a sensor value.
- Load and ambient generators (daily cycle, seasonal offset, heatwave, noise).
- Five scenarios with gas production **recipes designed to land in the intended Duval zone** (spec 4.5).
- Sensor effects: noise, resolution, dropouts, occasional stale values. Noise levels are labelled as ours.
- Batch mode for fast-forward; HTTP control (`scenario`, `reset`, `speed`); posts to `/api/ingest`.
  **Acceptance:** same seed gives byte-identical output; each scenario meets its acceptance test in section 8 when run through `twin-core` offline.

### W6 — API and persistence

**Spec:** n/a (service layer). Uses `twin-core` and `shared`.
**Deliverables**

- Express + TS service: routes from section 3, zod validation, pino logging, `/health`.
- Ingestion pipeline: validate, load asset snapshot, `twin.step`, persist reading and twin state, evaluate alerts, broadcast over SSE.
- MongoDB: time-series collections for readings and twin states; collections for assets, alerts, snapshots; indexes.
- History endpoint with **server-side downsampling** (bucket aggregation) so 24 h and 7 d views stay light.
- State-at-time lookup (replay), what-if and explain endpoints, simulator control proxy, reset endpoint.
- Idempotent ingestion (duplicate `ts` is ignored); out-of-order handling documented.
  **Acceptance:** Supertest suite green; ingest-to-SSE latency under 200 ms locally; replay returns exactly what was streamed at that time (AT6).

### W7 — Web: live dashboard and alerts

**Spec:** sections 6, 7 for presentation labels.
**Deliverables**

- App shell, routing, API client, SSE hook, theme (light and dark), "Simulated data" banner, scenario control and speed control.
- Overview page: health gauge with sub-scores and cap warning, KPI tiles (top-oil, virtual hot-spot, load, PD), live temperature and load chart, gas bars with status colours.
- Alerts page and panel: list, severity, acknowledge, filter, "alarm health" mini-panel (optional).
- Explain drawer trigger wired on every number (drawer component supplied by W8).
- Works against a mock API first.
  **Acceptance:** all live panels update from SSE; accessible colour contrast; mobile and desktop layouts; Playwright smoke test.

### W8 — Web: history, replay, what-if, gas, explain

**Spec:** sections 4, 8.
**Deliverables**

- History page: range selector (2 h, 8 h, 24 h, 7 d), multi-series chart, alert markers.
- Replay: slider that sets the "as-of" time; **all panels show that moment** (shared context with W7).
- Gas analysis page: gas table with status and rate, Duval Triangle in custom SVG with trail of recent points, IEC ratio result.
- What-if page: load and ambient sliders, projected hot-spot trace, aging speed, headroom, remaining life, with assumptions shown.
- Explain drawer: formula, inputs, thresholds, sources with "verified" or "ours" badges.
  **Acceptance:** Duval point positions match test vectors; replay agrees with API (AT6); what-if matches API output (AT7); Playwright tests for history, replay and what-if.

### W9 — QA, docs, research note, deploy

**Deliverables**

- **Research note** (short): problem, sources (grouped), key domain findings, design, decisions and trade-offs, what we did not build, references. Draft from `physics-spec.md`; cite only what was read.
- **README:** what it is, screenshots, quick start (Docker Compose), manual start, scenarios walkthrough, architecture diagram, link to spec and ADRs, known limitations.
- Acceptance-test suite (section 8) as automated e2e where possible, scripted otherwise.
- Fresh-clone test on a clean machine or container.
- Deployment: API and web hosted with a managed MongoDB, **plus** a recorded demo video (about 3 minutes) as a safety net.
- Demo script and talking points for the review.
  **Acceptance:** gate G4 (section 7).

---

## 6. Handling blanks and unverified values

The spec deliberately leaves some cells blank. Builders must follow this contract:

| Situation                      | Required behaviour                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| A config value is blank        | Loader marks it `unavailable`; dependent output is `null` and `flags` gets a message such as `dga.table2.col.unavailable` |
| UI receives `null` or a flag   | Shows "not available" with a tooltip, never zero and never a guess                                                        |
| Someone wants to fill a blank  | Needs a source opened and cited in the spec first; then update config and the spec together                               |
| A value is "assumption (ours)" | Config carries tag `ours`; the explain drawer shows the "ours" badge                                                      |

Default configuration for the first release: TUP paper, ONAF, outdoor, O₂/N₂ ≤ 0.2, unknown age (spec section 10).

---

## 7. Phases, milestones and gates

| Phase                    | Goal                     | Work in parallel                                                         | Gate (exit criteria)                                                                                                   |
| ------------------------ | ------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| **P0 Foundation**        | Repo and contracts       | W0                                                                       | **G0:** fresh clone runs `pnpm test` green; `contracts-v1` tagged; mocks and fixtures available                        |
| **P1 Build in parallel** | Components against mocks | W1, W2, W3, W4, W5 (needs W1 early), W6 (core mocked), W7, W8 (mock API) | **G1:** golden thermal test passes; Duval vectors pass; each package green in CI; each worker demo-able alone          |
| **P2 Integrate**         | Thin vertical slice      | W6 with real core; W5 posting live; W7 and W8 on real API                | **G2:** normal scenario runs end to end: simulator → API → twin → live dashboard → history                             |
| **P3 Differentiate**     | Scenarios and features   | W3, W4, W5 scenarios; W7 and W8 features                                 | **G3:** all five scenario acceptance tests pass; what-if, replay and explain work                                      |
| **P4 Harden and ship**   | Quality and delivery     | W9 leads; all fix                                                        | **G4:** fresh-clone run in under 5 minutes; deployed link and video ready; README and research note complete; CI green |

Sequencing notes:

- W1 should land its thermal module early in P1; W5 depends on it for the plant model.
- W6 starts with a mocked `twin-core` (fixtures) so it is not blocked.
- Integration is **continuous after G1**, not a big-bang at the end.
- Re-baseline estimates at G1 using real throughput.

### Solo track (if you build it yourself)

Order: W0 → W1 → W2 → W3 → W4 → W5 → W6 → W7 → W8 → W9. Cut line if time runs short: drop "Could" items first, then the forecast and what-if depth, then the residual alert. Never cut the golden test, the explain drawer, the override rule or the README.

---

## 8. Scenarios and acceptance tests

Targets in this table are planning targets (◇ ours); thresholds themselves come from the spec.

| ID   | Scenario or test         | Setup                                                              | Pass criteria                                                                                                                                    |
| ---- | ------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| AT1  | Normal operation         | Daily load cycle, small noise, several simulated days              | No critical alerts; health stays in the top two bands; hot-spot stays below the 120 °C limit; alarm rate under 1 per 10 minutes; zero chattering |
| AT2  | Heatwave overload        | High ambient plus high load                                        | Hot-spot crosses 120 °C and raises a warning; aging factor exceeds 1 and is shown; recovers when load falls; no gas alerts                       |
| AT3  | Developing thermal fault | Slow C₂H₄ and CH₄ growth, recipe to move Duval T1 → T2 → T3        | DGA status progresses; a warning then a critical alert; health falls with the cap rule when T3 is reached                                        |
| AT4  | Arcing event             | Sudden C₂H₂ and H₂, PD burst                                       | Critical alert on C₂H₂ within a few ticks; Duval D1 or D2; health capped at 25 or lower                                                          |
| AT5  | Cooling failure          | Plant top-oil rises faster than the model expects at the same load | Residual alert fires; virtual hot-spot rises; no false gas alert                                                                                 |
| AT6  | Replay determinism       | Run, then query state at an earlier time                           | Returned state equals what was streamed at that time                                                                                             |
| AT7  | What-if                  | K = 1.2, 30 °C ambient (spec 9.2)                                  | Steady-state hot-spot about 127.5 °C; trace rises monotonically toward it                                                                        |
| AT8  | Alarm health             | Normal scenario                                                    | KPIs within spec 7.2 targets                                                                                                                     |
| AT9  | Fresh clone              | Clean machine                                                      | `docker compose up` works; README steps succeed in under 5 minutes                                                                               |
| AT10 | Missing parameter        | Blank a config cell                                                | Output is `null` plus a flag; UI shows "not available"; nothing crashes                                                                          |

---

## 9. Quality and engineering standards

- **Branching:** trunk-based with short-lived feature branches; PR required; squash merge; conventional commit messages.
- **Reviews:** tech lead reviews contract changes and any change to `twin-core`; others peer-review.
- **Definition of done (any task):** code merged, tests added, docs updated, lint and typecheck clean, demonstrated in a PR with evidence.
- **Testing pyramid:** unit tests on every formula (golden and hand-computed vectors), contract tests between packages, API tests, a small set of Playwright e2e tests.
- **Observability:** structured logs, `/health` endpoint, error boundaries in the UI.
- **Performance targets (◇):** 1 tick per second live; history of 7 days returns fewer than 1,000 points; UI stays responsive at 30 ticks per second in fast-forward.
- **Security basics:** input validation on every route, CORS locked to the web origin, no secrets in the repo.

---

## 10. Risks and mitigations

| Risk                                                        | Impact            | Mitigation                                                                                              | Owner     |
| ----------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------- | --------- |
| Contract drift between workers                              | Integration pain  | Freeze at G0; contract-change notes; contract tests                                                     | Tech lead |
| Blank spec cells block a feature                            | Delay             | "Unavailable" behaviour (section 6); default config uses fully confirmed columns                        | W2, W3    |
| Twin looks perfect because plant equals model               | Weak credibility  | Perturbed plant parameters; residual metric                                                             | W5        |
| Table 4 rate semantics (months) do not fit a days-long demo | Misleading status | ADR-7: documented adaptation labelled "ours"                                                            | W2        |
| Health sub-scores look arbitrary                            | Review criticism  | ADR-8 with rationale and a small sensitivity test                                                       | W3        |
| Scope creep (3D, ML, extras)                                | Missed deadline   | MoSCoW list; "Won’t" list defended in the write-up                                                      | PM        |
| Late integration surprises                                  | Rework            | Continuous integration after G1; thin slice at G2                                                       | Tech lead |
| Demo fails live                                             | Bad review        | Recorded video plus hosted link plus local Docker                                                       | W9        |
| Licence entanglement with the Alliander package (MPL 2.0)   | Legal ambiguity   | Implement from the equations, do not port its code; use it only to generate fixtures (not legal advice) | W1        |
| Standards are paywalled                                     | Weak citations    | Cite only what was read; show "verified" vs "ours" tags; list unread standards in the note              | W9        |
| Simulation unrealistic                                      | Weak domain score | Scenario recipes tied to Duval zones and the spec; documented noise assumptions                         | W5        |

---

## 11. Communication and tracking

- **Board columns:** Backlog, Ready, In progress, In review, Done, Blocked.
- **Status:** each worker updates `docs/status/<worker>.md` at the end of each work session: done, next, blockers, contract-change requests.
- **Decisions:** every non-obvious decision becomes a short ADR (context, options, decision, consequences). The research note will draw from them.
- **Gate reviews:** at each gate the tech lead runs the exit checklist; the next phase does not start until it passes.

---

## 12. Immediate next actions

1. Confirm the three defaults that need a "yes": SSE for live updates, simulator as a separate process, and the hot-spot being virtual (not sensed).
2. Start **W0** and, in parallel, **W1** (the golden thermal test is the first proof point).
3. Assign owners for ADR-7 (W2), ADR-8 (W3) and ADR-9 (W4) so those decisions are made early.
4. Schedule gate G0.

# Transformer Digital Twin (`TR-01`)

A physics-based digital twin web application for a simulated power transformer (`TR-01`, ONAF, thermally upgraded paper), computing **virtual winding hot-spot temperature**, **insulation aging (`F_AA`, `LOL%`, `RUL`)**, **IEEE C57.104-2019 dissolved gas analysis & Duval Triangle 1 / IEC 60599**, **unit-relative partial discharge tracking**, **composite Health Index with safety overrides**, **ISA-18.2 / EEMUA 191 alerting**, **time-travel replay**, and **what-if loading headroom**.

Every number in the UI can explain itself—displaying its formula, live inputs, thresholds, and epistemic provenance (**`verified`** from open standards/literature vs **`ours`** engineering assumptions).

> **Status:** W0–W9 complete (platform/contracts, pure physics core, simulator, Express + MongoDB API, live & analytical React dashboard, QA acceptance suite, research note, and multi-stage Docker build). See [`project.md`](./project.md) and [`docs/status/w9.md`](./docs/status/w9.md).

---

## Screenshots

### Live Condition Overview (`AT1` Normal & `AT4` Arcing Cap)

| Healthy operation (`SSE LIVE`)                                | Arcing event (`C2H2 >= 2 ppm`, Health capped at `25`)         |
| ------------------------------------------------------------- | ------------------------------------------------------------- |
| ![Live Overview Normal](docs/screenshots/overview-normal.png) | ![Live Overview Arcing](docs/screenshots/overview-arcing.png) |

### Gas Analysis & Duval Triangle 1 (`AT3` `T1 → T2 → T3`) & Explain Drawer

| Gas Analysis, Duval SVG & IEC 60599 Ratios                | "Explain this number" Drawer (`verified` / `ours` tags) |
| --------------------------------------------------------- | ------------------------------------------------------- |
| ![Gas and Duval Triangle](docs/screenshots/gas-duval.png) | ![Explain Drawer](docs/screenshots/explain-drawer.png)  |

### History & Time-Travel Replay (`AT6`) & What-If Headroom (`AT7`)

| History & Synchronised Replay (`AT2` Heatwave)             | What-If Simulator (`K = 1.2, 30 °C → 127.5 °C`) |
| ---------------------------------------------------------- | ----------------------------------------------- |
| ![History and Replay](docs/screenshots/history-replay.png) | ![What-If AT7](docs/screenshots/whatif-at7.png) |

---

## Quick Start (Docker Compose — Under 5 Minutes)

Requires Docker Desktop / Docker Engine with Compose v2.

```sh
git clone https://github.com/shaurya-singh-0/transformer-twin.git
cd transformer-twin
cp .env.example .env   # optional, defaults work out of the box
docker compose up -d --build --wait
```

Open:

- **Web Dashboard:** <http://localhost:5173>
- **API Health:** <http://localhost:4000/health>
- **Simulator Health:** <http://localhost:4001/health>

### Standalone Mock Mode (No Docker / MongoDB Required)

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @twin/web dev
```

Open <http://localhost:5173/?mock=1> to run the full dashboard against the deterministic in-browser simulation engine.

---

## Manual Start (Local Node + MongoDB)

Requires **Node.js `>= 22.22.1`**, **pnpm 10** (`corepack enable`), and **MongoDB 7** listening on `mongodb://localhost:27017`:

```sh
pnpm install --frozen-lockfile

# Terminal 1 — API (:4000)
MONGO_URL=mongodb://localhost:27017 SIMULATOR_URL=http://localhost:4001 pnpm --filter @twin/api start

# Terminal 2 — Simulator (:4001)
API_URL=http://localhost:4000 pnpm --filter @twin/simulator start

# Terminal 3 — Web UI (:5173)
pnpm --filter @twin/web dev
```

---

## Architecture

```mermaid
flowchart LR
  Sim["apps/simulator<br/>Perturbed Plant Model + 5 Scenarios<br/>(5-min ticks, seeded PRNG)"] -->|POST /api/ingest| Api["apps/api<br/>Express 5 + Zod + AlertEngine"]
  Api -->|pure step & whatIf| Core["packages/twin-core<br/>Thermal, Aging, DGA, PD,<br/>Health, Forecast, Explain"]
  Core -->|TwinOutput + Alerts| Api
  Api -->|time-series & snapshots| Mongo[("MongoDB 7<br/>readings, twin_states,<br/>alerts, snapshots")]
  Api -->|SSE /stream + REST| Web["apps/web<br/>React 19 + Vite + Recharts + SVG"]
  Shared["packages/shared<br/>Zod Contracts, Units, Paths, Mocks"] -.->|types & schemas| Sim
  Shared -.->|types & schemas| Api
  Shared -.->|types & schemas| Core
  Shared -.->|types & schemas| Web
```

**Design highlights:**

- **Plant != Twin:** `apps/simulator` perturbs thermal parameters (`±5%` `dtheta_or`, `±8%` `tau_o`, `±3%` `dtheta_hr`) and keeps ground-truth hot-spot on a dev-only channel so the twin observes a realistic `topOilResidualC`.
- **Virtual hot-spot sensing:** Sensors send only load `K`, ambient `°C`, top-oil `°C`, 7 gases, and PD `pC`; winding hot-spot is inferred solely by `twin-core`.
- **Config provenance & blanks (`ADR-6`):** Every parameter carries `{ value, unit, source, tag }`. Blank spec cells stay `null` (`unavailable`) rather than being guessed.

### Repository Layout

```text
packages/shared      Zod contracts, REST paths, SSE framing, units, typed mocks & fixtures
packages/twin-core   Pure TypeScript physics (thermal, aging, DGA, PD, health, alerts, forecast, explain)
apps/simulator       Deterministic plant simulator, scenario engine, HTTP control server
apps/api             Express ingestion pipeline, MongoDB 7 time-series store, SSE hub, replay/what-if
apps/web             React dashboard (Overview, Alerts, History/Replay, Gas/Duval SVG, What-if, Explain)
scripts/             Commit hook checks and full-stack AT1–AT10 acceptance verifier
docs/                Research note, ADRs, contract changes, deployment guide, demo script, screenshots
```

---

## Scenarios Walkthrough (`AT1`–`AT10`)

Switch scenarios live from the top bar or run the automated verifier against the running Compose stack:

```sh
pnpm test:acceptance                 # Runs AT1–AT10 against API (:4000) + Web (:5173)
pnpm --filter @twin/web test:e2e:live  # Playwright Chromium E2E against live Docker stack
```

| ID       | Scenario / Test              | What happens                                                                                                                                                                            |
| -------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AT1**  | **Normal operation**         | 3-day daily load cycle with realistic noise & dropouts; `0` critical alerts, Health stays in `very_good`/`good`, hot-spot `< 120 °C`, `< 1` alarm per 10 min, `0` chattering.           |
| **AT2**  | **Heatwave overload**        | High ambient + high load drives virtual hot-spot `> 120 °C` and aging factor `F_AA > 1`; raises `thermal.hotspot.normal_cyclic` warning, clears on recovery, `0` gas alerts.            |
| **AT3**  | **Developing thermal fault** | Slow `C2H4` + `CH4` ramp moves Duval Triangle 1 through `T1 → T2 → T3`; DGA raises warning then critical alert and caps Health at `<= 45` on reaching `T3`.                             |
| **AT4**  | **Arcing event**             | Sudden `C2H2` + `H2` surge and PD burst trigger `dga.c2h2.rising` critical alert within ticks of onset, land in Duval `D2`, and cap Health at `<= 25`.                                  |
| **AT5**  | **Cooling failure**          | Plant top-oil rises faster than the twin expects at equal load; `thermal.top_oil_residual.high` (`>= 8.0 K` EWMA, `ADR-9`) fires and virtual hot-spot climbs with `0` false gas alerts. |
| **AT6**  | **Replay determinism**       | Querying `GET /api/assets/TR-01/state?at=ISO` (and scrubbing the History Replay slider) returns the exact `Reading` + `TwinOutput` streamed over SSE at that moment.                    |
| **AT7**  | **What-if headroom**         | `K = 1.2`, `30 °C` ambient (`physics-spec.md` §9.2) converges monotonically to `127.5 °C` hot-spot (`F_AA ≈ 5.54×`) and computes `<= 120 °C` loading headroom.                          |
| **AT8**  | **Alarm health**             | Normal 3-day run meets ISA-18.2 / EEMUA 191 KPIs (`<= 1` alarm/10 min, no flood, `0` chattering).                                                                                       |
| **AT9**  | **Fresh clone & health**     | `docker compose up -d --build --wait` brings all 4 containers healthy in under 5 minutes.                                                                                               |
| **AT10** | **Missing parameter**        | Blank DGA cells return `status: null` + `.unavailable` flag (`"Not available"` in UI); blank thermal `k21` raises `UnavailableParameterError` (HTTP `422`) without crashing.            |

---

## Documentation & Verification Commands

- **Research & Domain Basis:** [`docs/research-note.md`](./docs/research-note.md) · [`physics-spec.md`](./physics-spec.md) · [`build-plan.md`](./build-plan.md)
- **Architecture Decisions & Contracts:** [`docs/adr/README.md`](./docs/adr/README.md) (`ADR-1`–`ADR-12`) · [`docs/contract-changes.md`](./docs/contract-changes.md) (`CC-001`–`CC-004`)
- **Operations & Review:** [`docs/deploy.md`](./docs/deploy.md) · [`docs/demo-script.md`](./docs/demo-script.md) · [`project.md`](./project.md)

| Command                                 | Purpose                                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm check`                            | Prettier check, ESLint, TypeScript typecheck, and all workspace Vitest suites |
| `pnpm test:ci`                          | Full test suite with coverage (`twin-core` enforces `>= 90%` line coverage)   |
| `pnpm test:acceptance`                  | Automated `AT1`–`AT10` acceptance verification against live stack             |
| `pnpm --filter @twin/web test:e2e`      | Mock-mode Playwright Chromium E2E tests (desktop + mobile viewports)          |
| `pnpm --filter @twin/web test:e2e:live` | Live-stack Playwright Chromium E2E tests (real API + Mongo + Simulator + Web) |

---

## Known Limitations

- **Single simulated asset, no auth:** Scoped to `TR-01` with CORS origin locking (`CORS_ORIGIN`); no multi-asset fleet UI, device protocols (Modbus/IEC 61850), or user authentication.
- **Paywalled standards & default DGA basis:** Unread paywalled editions (`IEEE C57.91-2025` clauses, `C57.104-2019` cells beyond `O2/N2 <= 0.2, unknown age`, `IEC 60599:2022`, `IEC 60076-7` non-ONAF `k21`) remain intentionally blank (`unavailable`).
- **Online DGA rate & health sub-scores (`ours`):** Adapted for minute-level demo runs (`ADR-7`, `ADR-8`, `ADR-9`) and explicitly tagged `ours` in config and the Explain drawer.

# Transformer Digital Twin: project log

Updated after each job (W0 to W9). Source of truth for scope and sequencing is `build-plan.md`;
for physics it is `physics-spec.md` v0.2.

**Last updated:** 2026-11-24 · **Repo:** `transformer-twin/` · **Current phase:** P0 Foundation

## Where we are

| Job | Worker                              | Status      | Gate                                  |
| --- | ----------------------------------- | ----------- | ------------------------------------- |
| W0  | Platform and contracts              | **Done**    | G0 criteria met, awaiting your review |
| W1  | Core: thermal and aging             | Not started | Needs `physics-spec.md`               |
| W2  | Core: gas analysis                  | Not started | Needs `physics-spec.md`               |
| W3  | Core: PD, health, forecast, explain | Not started | Needs a forecast contract decision    |
| W4  | Core: alert engine                  | Not started |                                       |
| W5  | Simulator                           | Not started | Needs W1 thermal                      |
| W6  | API and persistence                 | Not started |                                       |
| W7  | Web: live dashboard and alerts      | Not started |                                       |
| W8  | Web: history, replay, what-if, gas  | Not started |                                       |
| W9  | QA, docs, research note, deploy     | Not started |                                       |

**G0 (Foundation) exit criteria:** fresh clone runs `pnpm test` green ✅ · `contracts-v1` tagged ✅
(local tag, commit `a4700e8`) · mocks and fixtures available ✅. The gate review itself is yours.

## Needs your attention

1. **`physics-spec.md` v0.2 is not in the project.** Only `build-plan.md` is. W0 did not need it, but
   W1 to W4 cannot start without it. Add it to the project and to the repo root (the plan's layout
   puts it there).
2. **Forecasts have no contract.** `TwinOutput` has no forecast field and the REST table has no
   forecast endpoint, although W3 owns a forecast module and forecasts are "Should" scope. Decide
   between an optional `forecast` block on `TwinOutput` or a `GET /api/assets/:id/forecast` endpoint
   before W3. Details in `docs/contract-changes.md`, CC-001, open question 1.
3. **Confirm the three defaults** (plan section 12, item 1): SSE, simulator as a separate process,
   hot-spot is virtual. The contracts already assume all three; a "no" changes `sse.ts`,
   `/api/ingest` or `Reading`.
4. **Assign owners and dates** for ADR-7 (W2), ADR-8 (W3), ADR-9 (W4). They are listed as open in
   `docs/adr/README.md`.
5. **Decision I made for you:** the plan says Node 20+. I kept that, but only by pinning TypeScript
   to 6.0 and Vitest to 4.1 (TypeScript 7 is not supported by `typescript-eslint`; Vitest 5 needs
   Node 22.12+). If you would rather drop Node 20, Vitest 5 becomes available. See ADR-12.

## Job log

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

## Next job

**W1 (thermal and aging) and W2 (gas analysis)** can run in parallel once `physics-spec.md` is
available. W1's first proof point is the golden thermal test (spec 9.1, three decimals), and W5
needs W1's thermal module early. Before W3 starts, resolve the forecast contract question above.

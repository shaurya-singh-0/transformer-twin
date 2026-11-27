# Transformer Digital Twin

A web app that shows the live condition of one simulated power transformer (TR-01), computed by a
physics-based model, with alerts, history, replay and a what-if simulator. Every number can explain
itself (formula, standard, thresholds).

> **Status: work in progress.** W0 (platform and contracts), W1 (thermal + aging), W2 (DGA),
> W3 (PD, health, forecast, explain), W4 (alert engine), W5 (simulator), and W6 (API and
> persistence) are done. The web dashboard is still a stub. W9 replaces this README with the full
> version. Track progress in [`project.md`](./project.md).

## Quick start

Requires Node 22.22.1 or newer and pnpm 10 (`corepack enable` installs the pinned version).

```sh
pnpm install
pnpm check        # format check, lint, typecheck, tests
```

With Docker:

```sh
cp .env.example .env   # optional, defaults work
docker compose up --build
```

The stack starts MongoDB and three stub services. Open <http://localhost:5173> for the placeholder
page, or <http://localhost:4000/health> for the API.

## Layout

```
packages/shared      contracts: types, zod schemas, REST paths, SSE helpers, units, mocks   (W0)
packages/twin-core   pure TypeScript physics                                                (W1 to W4)
apps/simulator       scenario engine, simulated clock, seeded RNG                           (W5)
apps/api             ingestion, twin service, persistence, SSE, what-if                     (W6)
apps/web             React dashboard                                                        (W7, W8)
docs/                ADRs, status notes, contract changes, research note                    (W9)
```

## Useful commands

| Command                                  | What it does                                      |
| ---------------------------------------- | ------------------------------------------------- |
| `pnpm check`                             | Format check, lint, typecheck and tests           |
| `pnpm test:ci`                           | Tests with coverage (twin-core must stay at 90%)  |
| `pnpm format`                            | Format everything with Prettier                   |
| `pnpm --filter @twin/shared fixtures`    | Regenerate the JSON fixtures from the typed mocks |
| `pnpm --filter @twin/<package> <script>` | Run a script in one package                       |

## For builders

- Physics spec and build plan: [`physics-spec.md`](./physics-spec.md) and
  [`build-plan.md`](./build-plan.md).
- Contracts live in `packages/shared`. Changes need an entry in
  [`docs/contract-changes.md`](./docs/contract-changes.md).
- Use `@twin/shared/mocks` and `packages/shared/fixtures/*.json` to work against mock data. These
  numbers are illustrative placeholders, not model output.
- Decisions are recorded in [`docs/adr/`](./docs/adr/README.md).
- Commit messages follow Conventional Commits (a hook checks them).

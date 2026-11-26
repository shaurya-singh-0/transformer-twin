# ADR-12: Toolchain version pins

- **Status:** Accepted (updated 2026-11-26 for Node >=22.22.1 floor)
- **Date:** 2026-11-24
- **Owner:** W0

## Context

The build plan says "Node 20+, TypeScript strict, Vitest". The newest releases of some tools do not
fit together or do not support Node 20. Additionally, `lint-staged@17.6.2` in `pnpm-lock.yaml`
declares `engines.node >= 22.22.1`, which breaks pre-commit hooks on Node 20.

## Findings (checked on 2026-11-24; Node floor updated 2026-11-26)

| Tool           | Latest | Constraint found                                                | Pinned to   |
| -------------- | ------ | --------------------------------------------------------------- | ----------- |
| TypeScript     | 7.0    | `typescript-eslint` 8.74 supports TypeScript `>=4.8.4 <6.1.0`   | `~6.0.3`    |
| Vitest         | 5.1    | Requires Node `^22.12 \|\| ^24 \|\| >=26`; 4.1 supports Node 20 | `^4.1.12`   |
| ESLint         | 10.15  | Requires Node `^20.19 \|\| ^22.13 \|\| >=24`                    | `^10.15.0`  |
| lint-staged    | 17.6.2 | Requires Node `>=22.22.1`                                       | `^17.6.2`   |
| Node (engines) |        | Strictest of the above is `lint-staged`                         | `>=22.22.1` |

## Decision

Pin TypeScript to 6.0 and Vitest to 4.1 for toolchain stability, and raise `engines.node` to
`>=22.22.1` (`.nvmrc`: `22.22.1`, CI matrix: `[22]`, Docker image: `node:22-alpine`) so
`lint-staged@17.6.2` pre-commit hooks and CI succeed cleanly.

## Consequences

- Revisit when `typescript-eslint` supports TypeScript 7, and at G4. Node 20 was scheduled to reach end
  of life in April 2026 (check the Node release schedule); dropping it would allow Vitest 5.
- TypeScript 6 sets `types` to empty by default, so each package lists `"types": ["node"]` itself.

## Tags

No model numbers involved.

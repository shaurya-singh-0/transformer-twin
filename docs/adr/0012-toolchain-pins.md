# ADR-12: Toolchain version pins

- **Status:** Accepted
- **Date:** 2026-11-24
- **Owner:** W0

## Context

The build plan says "Node 20+, TypeScript strict, Vitest". The newest releases of some tools do not
fit together or do not support Node 20.

## Findings (checked on 2026-11-24)

| Tool           | Latest | Constraint found                                                | Pinned to   |
| -------------- | ------ | --------------------------------------------------------------- | ----------- |
| TypeScript     | 7.0    | `typescript-eslint` 8.74 supports TypeScript `>=4.8.4 <6.1.0`   | `~6.0.3`    |
| Vitest         | 5.1    | Requires Node `^22.12 \|\| ^24 \|\| >=26`; 4.1 supports Node 20 | `^4.1.12`   |
| ESLint         | 10.15  | Requires Node `^20.19 \|\| ^22.13 \|\| >=24`                    | `^10.15.0`  |
| Node (engines) |        | Strictest of the above is ESLint 10                             | `>=20.19.0` |

## Decision

Pin TypeScript to 6.0 and Vitest to 4.1 so the plan's "Node 20+" holds. Declare
`engines.node >= 20.19.0`. CI tests on Node 20 and 22. The Docker image uses Node 22 (a supported LTS
line).

## Consequences

- Revisit when `typescript-eslint` supports TypeScript 7, and at G4. Node 20 was scheduled to reach end
  of life in April 2026 (check the Node release schedule); dropping it would allow Vitest 5.
- TypeScript 6 sets `types` to empty by default, so each package lists `"types": ["node"]` itself.

## Tags

No model numbers involved.

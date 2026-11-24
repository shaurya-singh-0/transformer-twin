# ADR-10: Shared packages export TypeScript source

- **Status:** Accepted
- **Date:** 2026-11-24
- **Owner:** W0

## Context

`@twin/shared` and `@twin/twin-core` are used by the API, the simulator and the web app (build plan
section 2.2). Each consumer needs types and runtime code.

## Options considered

1. Build each package to `dist/` with `tsc` and point `exports` at the output. Needs a build step
   and a watch mode before anyone can work.
2. Point `exports` at `src/index.ts`. No build step. Consumers must transpile TypeScript.

## Decision

Option 2. Vitest, Vite and `tsx` all transpile TypeScript from workspace packages, so every planned
consumer already can.

## Consequences

- Edits to a shared package are visible to consumers immediately, with no watch process.
- The API and simulator run through `tsx` (also inside Docker) rather than plain `node`.
- If W9 wants compiled production images, add a bundler step (for example `tsup`) per app. The
  package `exports` do not need to change.

## Tags

No numbers involved.

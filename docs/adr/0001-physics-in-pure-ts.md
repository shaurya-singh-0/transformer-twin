# ADR-1: Physics in a pure TypeScript package

- **Status:** Accepted (build plan §2.5 default)
- **Date:** 2026-11-26
- **Owner:** Tech lead

## Context

The digital twin runs thermal, aging, DGA, PD, health, forecast, and alert calculations (build plan
§2.2, §2.4 principle 1). These calculations are shared across the API ingestion loop, what-if
simulations, offline acceptance checks, and unit tests.

## Options considered

1. Put physics inside `apps/api` coupled to Express and MongoDB. Harder to test deterministically and
   cannot be imported cleanly by the simulator or offline scripts.
2. Isolate all physics in `packages/twin-core` as pure TypeScript functions with serialisable state,
   no I/O, no wall clock, and no randomness.

## Decision

Option 2. All domain physics lives in `packages/twin-core` (`@twin/twin-core`), operating purely on
validated inputs and JSON-safe state (`TwinSnapshot`).

## Consequences

- Every formula is unit-testable in isolation without databases or HTTP servers, enabling the 90%
  line-coverage gate.
- `apps/simulator` can reuse `twin-core` thermal/aging primitives with perturbed parameters so the
  simulated plant and the twin remain distinct (build plan §2.4 principle 6).
- Any non-pure concern (persistence, timers, SSE, logging) stays in `apps/api` or `apps/simulator`.

## Tags

No model numbers decided here.

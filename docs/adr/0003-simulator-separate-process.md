# ADR-3: Simulator as a separate process posting to the API

- **Status:** Accepted (build plan §2.5 default; awaiting tech lead confirmation per §12)
- **Date:** 2026-11-26
- **Owner:** Tech lead

## Context

The twin requires a continuous stream of simulated sensor readings (load, ambient, top-oil, 7 gases,
PD) that mirrors a real field gateway (build plan §2.3, §2.4 principle 3).

## Options considered

1. Embed the simulator loop inside `apps/api`. Fewer processes, but blurs the boundary between sensor
   generation ("plant") and twin inference.
2. Run `apps/simulator` as a separate service process that posts readings over HTTP to
   `POST /api/ingest` and `/api/ingest/batch`.

## Decision

Option 2. `apps/simulator` runs independently and sends readings to `apps/api` via the REST ingest
contract defined in `@twin/shared`.

## Consequences

- Mirrors a real edge gateway and forces clean contract validation at the HTTP boundary.
- The simulator's "plant" model can evolve independently with perturbed parameters and sensor noise
  without leaking ground-truth state (such as true hot-spot) into the twin.
- Docker Compose and local dev start an extra container/process (`simulator`) plus control proxy
  endpoints (`/api/sim/scenario`, `/api/sim/reset`, `/api/sim/speed`).

## Tags

No model numbers decided here.

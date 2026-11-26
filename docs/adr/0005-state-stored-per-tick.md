# ADR-5: Twin state stored per tick for replay

- **Status:** Accepted (build plan §2.5 default)
- **Date:** 2026-11-26
- **Owner:** W6

## Context

Operators and reviewers need to scrub through history ("as-of" replay) and inspect exact past
metrics, alerts, and explain entries (`GET /api/assets/:id/state?at=ISO`, AT6 in build plan §8).

## Options considered

1. Store only raw readings and recompute `TwinOutput` on demand from the beginning of the run. Avoids
   storing derived fields, but makes arbitrary-time replay slow and sensitive to later code edits.
2. Persist both the reading and the computed `TwinOutput` per tick in MongoDB time-series
   collections, plus snapshots for resuming.

## Decision

Option 2. Persist each tick's `Reading` and `TwinOutput` together so replay (`?at=ISO`) is a direct
indexed lookup.

## Consequences

- Guarantees replay determinism (AT6): querying an earlier timestamp returns the exact values that
  were streamed at that time.
- Enables fast server-side downsampling (`GET /api/assets/:id/history`) over 24 h and 7 d windows.
- Increases storage footprint modestly per tick; acceptable for a single-asset demo at 5-minute
  simulated ticks.

## Tags

No model numbers decided here.

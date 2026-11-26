# ADR-4: Server-Sent Events (SSE) over WebSocket

- **Status:** Accepted (build plan §2.5 default; awaiting tech lead confirmation per §12)
- **Date:** 2026-11-26
- **Owner:** Tech lead

## Context

The web dashboard needs live updates of ticks (`reading` + `TwinOutput`), alert transitions, and
simulator status changes as readings are ingested (build plan §2.1, §2.3, CC-001).

## Options considered

1. WebSockets. Bidirectional, but requires custom connection management, heartbeats, and separate
   upgrade handling.
2. Server-Sent Events (`GET /api/assets/:id/stream`) for server-to-client push, paired with standard
   REST endpoints for commands, history, replay, and what-if.

## Decision

Option 2. Live updates use SSE (`sse.ts` in `@twin/shared`), while client actions use plain REST.

## Consequences

- Native browser `EventSource` support with automatic reconnects and simple Express response
  streaming.
- Shared wire encoding/decoding (`formatSseEvent`, `parseStreamEvent`) is already frozen in
  `@twin/shared`.
- Unidirectional only; all user controls (acknowledge alerts, what-if, scenario changes) go over
  standard HTTP POST/GET routes.

## Tags

No model numbers decided here.

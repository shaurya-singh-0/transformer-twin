# Architecture decision records

One short file per non-obvious decision, named `NNNN-title.md`, based on
[`0000-template.md`](./0000-template.md). The research note is drafted from these.

ADR-1 to ADR-9 are the decisions listed in build plan section 2.5. ADR-10 onwards are decisions
made while building.

| ADR | Decision                                                                                      | Status                              | Owner     |
| --- | --------------------------------------------------------------------------------------------- | ----------------------------------- | --------- |
| 1   | [Physics in a pure TypeScript package](./0001-physics-in-pure-ts.md)                          | Accepted (build plan default)       | Tech lead |
| 2   | [Thermal update: exact exponential, sub-stepped to 1 min](./0002-thermal-update-form.md)      | Accepted, evidence in ADR           | W1        |
| 3   | [Simulator is a separate process posting to the API](./0003-simulator-separate-process.md)    | Accepted, awaiting tech lead "yes"  | Tech lead |
| 4   | [SSE over WebSocket for live updates](./0004-sse-over-websocket.md)                           | Accepted, awaiting tech lead "yes"  | Tech lead |
| 5   | [Twin state stored per tick (replay is a lookup)](./0005-state-stored-per-tick.md)            | Accepted (build plan default)       | W6        |
| 6   | [Config with sources and "unavailable" handling](./0006-config-with-sources.md)               | Accepted (W2 extends to gas tables) | W1, W2    |
| 7   | [DGA rate adaptation for online data](./0007-dga-rate-adaptation.md)                          | Accepted (W2)                       | W2        |
| 8   | [Health index sub-score mappings](./0008-health-subscores.md)                                 | Accepted (W3)                       | W3        |
| 9   | [Residual alert threshold (measured vs modelled top-oil)](./0009-residual-alert-threshold.md) | Accepted (W4)                       | W4        |
| 10  | [Shared packages export TypeScript source](./0010-shared-packages-export-source.md)           | Accepted                            | W0        |
| 11  | [Zod schemas are the single source of contract types](./0011-zod-is-contract-source.md)       | Accepted                            | W0        |
| 12  | [Toolchain version pins](./0012-toolchain-pins.md)                                            | Accepted (updated for Node 22.22.1) | W0        |

Decisions 3 and 4, plus "hot-spot is virtual" (principle 7), are the three defaults that build plan
section 12 asks the tech lead to confirm. The contracts already assume all three.

# ADR-2: Thermal update form

- **Status:** Accepted
- **Date:** 2026-11-25
- **Owner:** W1

## Context

The thermal model (physics-spec.md section 2) gives the top-oil and hot-spot temperatures from load
and ambient. The twin ticks every 5 simulated minutes, and replay and the plant model (W5) need it
to be deterministic. The spec offers two update forms and says the step-size rule is about
accuracy, not only stability (section 2.2).

## Options considered

1. **Explicit Euler at the tick size.** Simple, but inaccurate: about 6.2 K of hot-spot error at
   15-minute steps (spec 2.2).
2. **Explicit Euler sub-stepped to 1 minute.** About 0.21 K of error, and 15 times the work per tick.
3. **Exact exponential update (spec 2.1).** Each state moves toward its ultimate value by
   `1 - exp(-dt / tau)`. Exact for any step when load and ambient are held constant.

## Decision

Option 3 for the temperatures. In addition, a tick is split into sub-steps of at most
`thermal.maxSubstepMin` (1 minute, config, tag ours) when the **aging** is accumulated.

The sub-stepping does not change the temperatures at the end of a tick (the update is exact;
verified by test, 15 one-minute steps equal one 15-minute step to 1e-9). It matters because
`F_AA` is steep and nonlinear in the hot-spot, and the hot-spot moves within a tick. During a
15-minute heat-up, charging the tick's final `F_AA` for the whole step overstates aging; the test
`accumulates aging on every sub-step` shows the difference.

Load and ambient are held constant over a tick (zero-order hold). This is how the golden test is
defined, and it is what the simulator will send.

## Evidence (2026-11-25)

- **Golden test (spec 9.1):** the exact form matches the published output with a largest difference
  of 3.6e-7 °C over the five published steps, so it passes at three decimals with room to spare.
- **Spec 2.2 error figures reproduced:** Euler against the exact form over the full 288-step golden
  profile gives 6.22 K at 15-minute steps and 0.211 K at 1-minute steps. These agree with the
  spec's "about 6.2 K" and "about 0.21 K". See `thermal.test.ts`, "why the exact form".

## Consequences

- **R must be the exact loss ratio.** With R = 160/70 = 2.285714 the golden test passes. With the
  rounded 2.29 printed in spec 2.4 it misses by 0.009 °C and fails at three decimals. Config stores
  the two losses and derives R.
- Aging output depends on the sub-step size. It is a config value, and any change to it is a change
  to the numbers on screen.
- The forecast and what-if (W3) can call the same `advance` with a longer horizon.
- If a source other than the simulator ever sends interpolated load, revisit the zero-order hold.

## Tags

- Exact exponential form: verified [S1].
- 1-minute sub-step for aging integration: ours (spec 2.2 asks for sub-stepping on coarse input).
- Starting the run at steady state for the first load (spec 2.5): ours.

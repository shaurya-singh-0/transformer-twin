# ADR-7: DGA rate adaptation for online data

- **Status:** Accepted
- **Date:** 2026-11-27
- **Owner:** W2

## Context

IEEE C57.104-2019 Table 4 defines gassing rate thresholds in `ppm/year` (`physics-spec.md` section 4.1) using linear regression over 3 to 6 lab samples collected across 4 to 24 months (with separate columns for 4–9 months and 10–24 months).

Our digital twin runs on an online monitor (default 5-minute ticks) with scenarios spanning hours to a few days (AT1–AT5 in `build-plan.md` section 8). Waiting 4 months is impossible, yet scaling small short-window noise directly to `ppm/year` (`MINUTES_PER_YEAR`, 365-day year in `@twin/shared`) inflates a 0.5 ppm fluctuation over 30 minutes into thousands of `ppm/year` and causes false Status 3 alarms during normal operation.

## Options considered

1. **Raw OLS slope over a short 3–6 sample window compared directly to Table 4.** Simple, but sensor noise over minutes or hours produces false Status 3 spikes on flat baselines.
2. **Disable Table 4 in online mode and rely only on Tables 1–3.** Avoids false positives, but drops rate-of-rise detection for developing faults before concentrations cross 95th-percentile limits.
3. **Trailing-window OLS regression (`W = 36` samples, `minSamples = 6`) with a one-sided lower confidence bound (`slope - z * SE > Table 4`, `z = 5.0`) against the `4–9 mo` Table 4 column.** Reports the raw OLS slope in `ratePerYear`, keeps Table 4 active for real trends, and suppresses noise-dominated fluctuations across multi-day runs.

## Sweep evidence (`packages/twin-core/scripts/rate-sweep.ts`)

Simulated 200 deterministic seeds × 864 ticks (3 days at 5-minute ticks) of an AT1-like normal baseline with 15% relative Gaussian noise (`physics-spec.md` 4.2; `C2H2 = 0`), plus 200 seeds × 144 ticks of an AT3-like thermal ramp (`C2H4 +5 ppm/h`, `CH4 +2 ppm/h` with 15% noise):

| `minSamples` | `z`     | AT1 false runs (3 d) | AT1 false ticks (`172,800` total) | AT1 full-window false ticks | AT3 `C2H4` Table 4 detected (median latency) |
| ------------ | ------- | -------------------- | --------------------------------- | --------------------------- | -------------------------------------------- |
| 3            | 1.0     | 200/200 (100.0%)     | 111,947 (64.784%)                 | 107,605 (62.271%)           | 100.0% (3 ticks)                             |
| 3            | 2.0     | 200/200 (100.0%)     | 26,053 (15.077%)                  | 24,696 (14.292%)            | 100.0% (4 ticks)                             |
| 3            | 3.0     | 200/200 (100.0%)     | 2,742 (1.587%)                    | 2,360 (1.366%)              | 100.0% (5 ticks)                             |
| 3            | 4.0     | 140/200 (70.0%)      | 325 (0.188%)                      | 137 (0.079%)                | 100.0% (7 ticks)                             |
| 3            | 5.0     | 92/200 (46.0%)       | 133 (0.077%)                      | 6 (0.003%)                  | 100.0% (9 ticks)                             |
| 6            | 1.0     | 200/200 (100.0%)     | 111,483 (64.516%)                 | 107,605 (62.271%)           | 100.0% (6 ticks)                             |
| 6            | 2.0     | 200/200 (100.0%)     | 25,760 (14.907%)                  | 24,696 (14.292%)            | 100.0% (6 ticks)                             |
| 6            | 3.0     | 199/200 (99.5%)      | 2,542 (1.471%)                    | 2,360 (1.366%)              | 100.0% (7 ticks)                             |
| 6            | 4.0     | 72/200 (36.0%)       | 177 (0.102%)                      | 137 (0.079%)                | 100.0% (8 ticks)                             |
| **6**        | **5.0** | **10/200 (5.0%)**    | **18 (0.010%)**                   | **6 (0.003%)**              | **100.0% (10 ticks)**                        |

Reproduce with:

```sh
pnpm --filter @twin/shared exec tsx ../../packages/twin-core/scripts/rate-sweep.ts
```

At `minSamples = 3`, small-sample OLS (`df = 1..3`) has heavy Student-t tails and produces false Status 3 spikes in 46% of 3-day runs even at `z = 5.0`. Requiring `minSamples = 6` (the upper bound of C57.104's "3 to 6 samples") with `z = 5.0` cuts false ticks to `0.010%` (`0.003%` once the 36-sample window fills) while still detecting 100% of developing thermal ramps within a median of 10 ticks (50 minutes).

## Decision

We chose Option 3:

- Fit OLS linear regression of concentration (`ppm`) against elapsed simulated years (`MINUTES_PER_YEAR = 365 * 24 * 60`) over a trailing window of up to `W = 36` samples (`3` hours at 5-minute ticks), requiring at least `minSamples = 6` samples across a positive time span.
- Expose the raw OLS slope as `ratePerYear` (and `slopeSePerYear`, `residualStdError` in diagnostics for W3 forecasts).
- Evaluate Table 4 exceedance using the one-sided lower confidence bound `slopePerYear - z * slopeSePerYear > limit` (with `z = 5.0`, and `> 0` for acetylene's `any_increasing_rate`), using the shorter-interval `4–9 mo` Table 4 column by default (`10–24 mo` remains selectable via config).

## Consequences

- **Easier:** Normal operation with 15% sensor noise (AT1) keeps false Status 3 ticks at `0.010%` (readily suppressed to zero latched alarms by W4's on-delay), while steady developing faults (AT3) trigger Table 4 within ~50 minutes and zero-noise unit tests trigger cleanly from sample 6. W3's gas time-to-limit forecast gets `residualStdError` directly from the same regression.
- **Harder:** Step changes on noisy data take at least 6 samples before Table 4 activates (Table 3 catches single-step jumps in the meantime). All adapted parameters (`ratePeriod`, `rateWindowSamples`, `rateZScore`, 365-day year) must be surfaced in the UI explain drawer with the `ours` badge.

## Tags

- `dga.rateMinSamples = 6`: `verified` (`physics-spec.md` 4.1: "3 to 6 samples").
- `dga.ratePeriod = '4_to_9_mo'`, `dga.rateWindowSamples = 36`, `dga.rateZScore = 5.0`, `MINUTES_PER_YEAR = 525600`: `ours` (online adaptation per build plan section 2.5 ADR-7 and section 6).

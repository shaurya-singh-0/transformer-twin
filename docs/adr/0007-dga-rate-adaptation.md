# ADR-7: DGA rate adaptation for online data

- **Status:** Accepted
- **Date:** 2026-11-26
- **Owner:** W2

## Context

IEEE C57.104-2019 Table 4 defines gassing rate thresholds in `ppm/year` (`physics-spec.md` section 4.1) using linear regression over 3 to 6 lab samples collected across 4 to 24 months (with separate columns for 4–9 months and 10–24 months).

Our digital twin runs on an online monitor (default 5-minute ticks) with scenarios spanning hours to a few days (AT1–AT5 in `build-plan.md` section 8). Waiting 4 months is impossible, yet scaling small short-window noise directly to `ppm/year` (`MINUTES_PER_YEAR`, 365-day year in `@twin/shared`) inflates a 0.5 ppm fluctuation over 30 minutes into thousands of `ppm/year` and causes false Status 3 alarms during normal operation.

## Options considered

1. **Raw OLS slope over a short 3–6 sample window compared directly to Table 4.** Simple, but sensor noise over minutes or hours produces false Status 3 spikes on flat baselines.
2. **Disable Table 4 in online mode and rely only on Tables 1–3.** Avoids false positives, but drops rate-of-rise detection for developing faults before concentrations cross 95th-percentile limits.
3. **Trailing-window OLS regression (`W = 36` samples, `minSamples = 3`) with a one-sided lower confidence bound (`slope - z * SE > Table 4`, `z = 3.0`) against the `4–9 mo` Table 4 column.** Reports the raw OLS slope in `ratePerYear`, keeps Table 4 active for real trends, and suppresses noise-dominated fluctuations whose standard error spans zero or the threshold.

## Decision

We chose Option 3:

- Fit OLS linear regression of concentration (`ppm`) against elapsed simulated years (`MINUTES_PER_YEAR = 365 * 24 * 60`) over a trailing window of up to `W = 36` samples (`3` hours at 5-minute ticks), requiring at least `minSamples = 3` samples across a positive time span.
- Expose the raw OLS slope as `ratePerYear` (and `slopeSePerYear`, `residualStdError` in diagnostics for W3 forecasts).
- Evaluate Table 4 exceedance using the one-sided lower confidence bound `slopePerYear - z * slopeSePerYear > limit` (with `z = 3.0`, and `> 0` for acetylene's `any_increasing_rate`), using the shorter-interval `4–9 mo` Table 4 column by default (`10–24 mo` remains selectable via config).

## Consequences

- **Easier:** Normal operation with sensor noise (AT1) stays Status 1 without false Table 4 trips, while steady developing faults (AT3) and zero-noise unit tests trigger Table 4 reliably. W3's gas time-to-limit forecast gets `residualStdError` directly from the same regression.
- **Harder:** Step changes on noisy data take a few samples before the linear trend exceeds `z * SE` (Table 3 catches single-step jumps in the meantime). All adapted parameters (`ratePeriod`, `rateWindowSamples`, `rateZScore`, 365-day year) must be surfaced in the UI explain drawer with the `ours` badge.

## Tags

- `dga.rateMinSamples = 3`: `verified` (`physics-spec.md` 4.1: "3 to 6 samples").
- `dga.ratePeriod = '4_to_9_mo'`, `dga.rateWindowSamples = 36`, `dga.rateZScore = 3.0`, `MINUTES_PER_YEAR = 525600`: `ours` (online adaptation per build plan section 2.5 ADR-7 and section 6).

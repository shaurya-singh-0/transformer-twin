# ADR-9: Top-oil residual alert threshold (measured vs modelled)

- **Status:** Accepted
- **Date:** 2026-11-27
- **Owner:** W4

## Context

`build-plan.md` section 2.4 Principle 6 specifies that the simulator's plant model uses slightly perturbed thermal parameters so the digital twin observes a realistic model-vs-measured top-oil residual (`topOilResidualC = topOilMeasuredC - topOilModelC`). In acceptance test AT5 (`build-plan.md` section 8), a cooling failure causes the plant's top-oil temperature to rise faster than the twin expects at the same load, and a residual alert must fire without false gas alerts. Meanwhile, in AT1 (normal operation with daily load cycles and sensor noise), the residual alert must not fire or chatter (`< 1` alarm per 10 minutes, zero chattering).

`physics-spec.md` defines no standard threshold for model-vs-measured top-oil residual (`build-plan.md` section 2.5 ADR-9).

## Options considered

1. **Low raw threshold (e.g., `residual >= 4 K` on a single tick).** Sensitive to early drift, but a ±5–8% parameter mismatch during daily load swings (`~2.5–4 K` transient residual) plus `±1.5 K` sensor noise produces frequent false warnings and chattering in AT1.
2. **High static threshold (e.g., `residual >= 15 K`).** Zero false alarms in normal operation, but misses moderate cooling degradation (e.g., partial fan bank loss where top-oil rise increases by `10–15 K`) until very late.
3. **EWMA-smoothed positive residual (`N = 3`, `alpha = 0.50`) with threshold `>= 8.0 K`, hysteresis `delta = 0.05` (clears `<= 7.6 K`), on-delay `N_on = 3` ticks (15 min), and off-delay `N_off = 2` ticks.** Smooths single-tick measurement noise, sits cleanly above normal perturbed-plant mismatch (`<= 4–5 K`), and triggers reliably on cooling degradation (`+10 to +25 K` residual) within ~15 minutes of crossing `8.0 K`.

## Decision

We chose Option 3:

- Monitor signed positive residual `topOilResidualC = measured - modelled` (K), since cooling failure drives measured top-oil above the twin's healthy-cooling prediction.
- Smooth `topOilResidualC` with EWMA (`alerts.ewma.windowN = 3`, `alpha = 0.50`), trigger `thermal.top_oil_residual.high` (`warning`) when `ewma >= 8.0 K` for `3` consecutive ticks (`15 min` at 5-min ticks), and clear when `ewma <= 8.0 * (1 - 0.05) = 7.6 K` for `2` consecutive ticks.
- On sensor dropout (`topOilResidualC === null`), hold the EWMA and rule counters unchanged so brief dropouts never cause false clears or chattering.

## Sensitivity check (`packages/twin-core/scripts/residual-threshold-sweep.ts`)

Simulated 200 deterministic seeds across `{6.0, 8.0, 10.0, 12.0} K`:

- **AT1 (3 days, 864 ticks/seed = 172,800 ticks):** daily load/ambient cycle with perturbed plant parameters (`dtheta_or` ±5%, `tau_o` ±8%) and `0.8 K` Gaussian sensor noise.
- **AT5 (6 hours, 72 ticks/seed):** cooling degradation at tick 6 (`dtheta_or × 1.35`, `tau_o × 1.40` at `K = 0.9`, `25 °C` ambient) with `0.8 K` Gaussian sensor noise.

| Threshold   | AT1 false runs (3 d, 200 seeds) | AT5 detected  | AT5 median detection latency |
| ----------- | ------------------------------- | ------------- | ---------------------------- |
| `6.0 K`     | 0 / 200 (0 alarms)              | 200 / 200     | 11 ticks (55 min)            |
| **`8.0 K`** | **0 / 200 (0 alarms)**          | **200 / 200** | **16 ticks (80 min)**        |
| `10.0 K`    | 0 / 200 (0 alarms)              | 200 / 200     | 22 ticks (110 min)           |
| `12.0 K`    | 0 / 200 (0 alarms)              | 200 / 200     | 31 ticks (155 min)           |

Reproduce with:

```sh
pnpm --filter @twin/shared exec tsx ../../packages/twin-core/scripts/residual-threshold-sweep.ts
```

`8.0 K` preserves ~2x headroom above nominal plant-model mismatch (~3 K) plus 3σ sensor noise (~2.4 K) with zero false alarms, while detecting cooling degradation 30 minutes sooner than `10.0 K` and 75 minutes sooner than `12.0 K`.

## Consequences

- **Easier:** Normal operation with perturbed plant parameters and sensor noise stays well below `8.0 K`, while cooling failure (AT5) raises a warning promptly with `evidence.metric = 'thermal.topOilResidualC'` and `sourceRef` pointing to this ADR.
- **Harder:** Negative residuals (e.g., sensor drift reading too low or overcooling) are not alerted by this rule; if needed later, a symmetric sensor-fault rule can be added as a separate `ruleId`. All residual alert parameters carry the `ours` tag in config and the explain drawer.

## Tags

- `alerts.residual.topOilWarningK = 8.0`: `ours` (build plan section 2.5 ADR-9).
- `alerts.ewma.windowN = 3`, `alerts.hysteresis.delta = 0.05`, `alerts.onDelay.warningTicks = 3`, `alerts.offDelay.ticks = 2`: `ours` (`physics-spec.md` section 7.1).

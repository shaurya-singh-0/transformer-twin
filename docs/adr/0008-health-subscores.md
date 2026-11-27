# ADR-8: Health index sub-score mappings

- **Status:** Accepted
- **Date:** 2026-11-27
- **Owner:** W3

## Context

`physics-spec.md` section 6.1 defines the standard weighted Health Index formula (`HI = sum(K_j * HIF_j) / sum(4 * K_j) * 100`) and five condition bands (`85–100 very_good`, `70–85 good`, `50–70 fair`, `30–50 poor`, `0–30 very_poor`), and section 6.3 defines candidate weights (`gas 0.40`, `thermal 0.20`, `life 0.20`, `pd 0.20`) plus hard override caps (`25` and `45`).

However, the spec deliberately leaves the mapping from raw subsystem metrics (hot-spot temperature, DGA status/concentrations, `LOL%`, and PD `baselineRatio`) to 0–100 sub-scores unspecified (`build-plan.md` section 2.5 ADR-8 and section 10 risk table). We need transparent, non-arbitrary mappings anchored to verified spec thresholds, plus a sensitivity check showing how the weights and caps behave across scenarios.

## Options considered

1. **Discrete 5-step HIF buckets (A=100, B=75, C=50, D=25, E=0).** Simple, but creates large 25-point step jumps at thresholds and gives no early visual trend before a discrete bucket flips.
2. **Continuous piecewise-linear mappings anchored directly to verified thresholds from sections 2.6, 3.3, 4.1, and 5.2.** Smooth, monotonic, directly explainable (`inputs` and `thresholds` in the explain drawer), and algebraically equivalent to `HI` when `HIF_j = 4 * sub_j / 100`.

## Decision

We chose Option 2 with the following piecewise-linear anchors (all tagged `ours`, stored in `config/w3-params.ts`, and anchored to verified thresholds):

1. **Thermal (`weight = 0.20`):** Anchored to IEC 60076-7 limits (`physics-spec.md` 2.6):
   - `theta_h <= T_cont - 40 K` (`70 °C` TUP / `58 °C` NORMAL) -> `100`
   - `theta_h = T_cont` (`110 °C` TUP / `98 °C` NORMAL) -> `85` (`very_good` floor)
   - `theta_h = 120 °C` (normal cyclic limit) -> `55` (`fair`)
   - `theta_h = 140 °C` (long-term emergency limit) -> `25` (`very_poor`)
   - `theta_h >= 160 °C` (short-term emergency limit) -> `0`

2. **Gas (`weight = 0.40`):** Anchored to IEEE C57.104-2019 Status 1/2/3 (`physics-spec.md` 4.1) and each resolved gas's worst normalized ratio `u` relative to Table 1 (90th percentile, `u = 0.5`) and Table 2 (95th percentile, `u = 1.0`):
   - **Status 1:** `100` at `u = 0` down to `80` at `u = 0.5`
   - **Status 2:** `65` at `u = 0` down to `45` at `u = 1.0`
   - **Status 3:** `35` at `u = 0` down to `0` at `u >= 2.0`
   - When `overallStatus === null` due to a partial blank cell, available resolved gases still drive the sub-score (or hold the prior score if all gases are missing/unavailable).

3. **Life (`weight = 0.20`):** Anchored to `LOL%` (`0%` new to `100%` `L_normal`, `physics-spec.md` 3.3):
   - `(0%, 100) -> (25%, 85) -> (50%, 65) -> (75%, 40) -> (100%, 0)`

4. **PD (`weight = 0.20`):** Anchored to `baselineRatio = qPc / baselineQPc` (`physics-spec.md` 5.2, unit-relative since fixed pC limits are blank):
   - `(<= 1.2, 100) -> (2.0, 80) -> (5.0, 50) -> (10.0, 20) -> (>= 20.0, 0)`
   - On temporary PD dropout (`qPc === null`), the last valid PD sub-score is held (`100` prior to first sample).

5. **Hard override caps (`physics-spec.md` 6.3):**
   - **Cap 25:** Duval `D2` with rising `C2H2` (`delta > 0` or `ratePerYear > 0`), OR `hotSpotC > 140 °C`, OR `C2H2 >= Table 2 limit` (`2 ppm` for `O2/N2 <= 0.2`).
   - **Cap 45:** Duval `T3` or `D1` with `overallStatus === 3` ("above Status 2"), OR `hotSpotC > 120 °C`.

## Sensitivity check (`packages/twin-core/src/health/health.test.ts`)

Tested weight perturbations (`gas` in `[0.30, 0.40, 0.50]` with remaining weights split proportionally across `thermal`, `life`, `pd`) across five representative operating states (normal, heatwave overload, thermal fault T3, arcing D2, end-of-life):

- **Normal operation:** stays in `very_good` (`>= 85`) across all tested weights (`~95–97`).
- **Heatwave (`125 °C`, Status 1 gases):** weighted score stays `~85–90`, demonstrating why the `120 °C` override cap (`45`) is essential to prevent masking thermal overload.
- **Thermal fault T3 (Status 3) & Arcing D2 (`C2H2 >= 2 ppm`):** override caps (`45` and `25`) enforce `fair/poor` and `very_poor` limits regardless of weight choice.

## Consequences

- **Easier:** Every sub-score is bounded `[0, 100]`, smooth, configurable via `AssetConfig.params`, and directly traceable in `explain('health.*')`.
- **Harder:** All anchor points (`85, 55, 25`, etc.) carry the `ours` tag and must be shown with the `ours` badge in the explain drawer.

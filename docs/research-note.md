# Research Note: Physics-Based Transformer Digital Twin (`TR-01`)

**Scope:** Domain research, modelling choices, engineering trade-offs, and epistemic provenance behind the Transformer Digital Twin (`packages/twin-core`, `apps/simulator`, `apps/api`, `apps/web`).
**Source of truth:** [`physics-spec.md`](../physics-spec.md) v0.2 and [`docs/adr/`](./adr/README.md).
**Epistemic rule:** Every parameter, threshold, and formula in this project is tagged either **`verified`** (confirmed in an open source we directly read) or **`ours`** (our engineering assumption or adaptation). Paywalled standards we could not open are listed explicitly; blank cells are represented as `unavailable`, never guessed.

---

## 1. Problem

Power transformers fail slowly through insulation aging and dissolved gas accumulation, or rapidly through thermal runaway and internal arcing. A credible monitoring twin for a single simulated asset (`TR-01`) must answer four operator questions using only realistic gateway telemetry (load $K$, ambient temperature, top-oil temperature, seven dissolved gases, and partial discharge apparent charge):

1. **Thermal & aging state:** What is the **virtual winding hot-spot temperature** (never directly sensed on a standard unit), and how fast is insulation life being consumed?
2. **Gas & fault diagnostics:** Are dissolved gas concentrations or gassing rates abnormal under IEEE C57.104-2019, and what fault regime do Duval Triangle 1 and IEC 60599 ratios indicate?
3. **Actionable alerting without fatigue:** How do we catch real thermal, cooling, arcing, and PD events quickly while respecting ISA-18.2 / EEMUA 191 alarm-rate targets during noisy normal operation?
4. **Traceability & decision support:** How does an engineer inspect _why_ any number or health score has its current value, replay a past event deterministically, and evaluate "what-if" loading headroom?

---

## 2. Sources Consulted (Grouped)

We could not read paywalled standards directly (`IEEE C57.91`, `IEEE C57.104`, `IEC 60076-7`, `IEC 60599`, `CIGRE` technical brochures). All `verified` values come from open sources read during specification (`[S1]`–`[S34]` in [`physics-spec.md`](../physics-spec.md)):

| Group                                                          | Sources                                                                                                                                                                                                                                                                                                                                                       | What they supplied                                                                                                                                                                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Open standards samples & national adoptions**                | `[S2]` IEC 60076-7:2018 text sample, `[S3]` IEC 60076-7:2005/2018 preview pages, `[S6]` IS 2026-7 (2009)                                                                                                                                                                                                                                                      | Clause 8.2.2 reference to Table 4, `98 °C`/`110 °C` paper reference, `x`, `y`, `k11`, `k22`, `tau_o`, `tau_w`, ONAF `k21 = 2.0`, 23 K gradient example                                                                                      |
| **Open-source implementations**                                | `[S1]` `[S7]` `[S8]` `[S10]` Alliander Transformer Thermal Model docs & power-transformer example                                                                                                                                                                                                                                                             | IEC 60076-7:2018 eqs. (12), (15), (16), thermal limits (Table 2.6), NORMAL aging `1.259921` at `100 °C`, golden test vector (5 steps, 15-min profile)                                                                                       |
| **Peer-reviewed papers & technical magazines**                 | `[S4]` Hosseini & Stewart (ISH 2023), `[S11]` Aizpurua et al. (IEEE TIE 2018), `[S12]` arXiv:1909.06996, `[S21]` Energies 2023 DGA review, `[S22]` Duval (IEEE EIM 2002), `[S23]` Dessouky et al. 2016, `[S24]` Aizpurua et al. (EIC 2017), `[S25]` RDSO SMI 138, `[S26]` Korean IEC ratio paper, `[S30]` `[S32]` Transformers Magazine, `[S31]` Jasni et al. | IEEE C57.104-2019 Tables 1–4 logic, `TUP` `F_AA` formula (`273/383`), `L_normal = 180,000 h`, Duval Triangle 1 zone equations & vectors, earlier-edition IEC 60599 ratios, Health Index formula & bands, PD UHF/acoustic calibration caveat |
| **IEEE committee minutes & working-group docs**                | `[S5]` Fluids minutes (2006), `[S15]` Insulation Life minutes (2006), `[S16]` `[S17]` `[S18]` IEEE SA C57.91-2025 page/repo/slides, `[S28]` Annex L PD minutes (2024), `[S29]` Dielectric minutes (2007)                                                                                                                                                      | 1991 vs 2019 DGA context, TDCG definition, moisture effect on aging, C57.91-2025 publication/BSD-3 status & Annex G/Clause 7 restructuring, 250 pC factory acceptance proposal & PD non-correlation caveat                                  |
| **Utility / insurer / alarm-management guides**                | `[S19]` FM Global transformer data sheet, `[S33]` Emerson alarm management, `[S34]` ChemEngOnline                                                                                                                                                                                                                                                             | C57.104-2019 percentile tables & IEC 60599:2015 typical ranges, ISA-18.2 / EEMUA 191 KPI targets (`<= 1–2` alarms/10 min, flood `> 10`, zero chatter)                                                                                       |
| **Weak / partially garbled secondary sources (cross-checked)** | `[S13]` patent text, `[S14]` relay manual excerpt, `[S20]` BEEI 2024 paper                                                                                                                                                                                                                                                                                    | Cross-checks for `273/383` aging offset, C57.91-1995 life range (`65,000–150,000 h`), C57.104-2019 table cell confirmation                                                                                                                  |

**Unread / unverified standards & references (not cited as verified):**

- Paywalled primary standards: `IEC 60076-7:2018`, `IEEE C57.91-2025` (clauses/equations/constants beyond `[S16]`–`[S18]`), `IEEE C57.104-2019`, `IEC 60599:2022`, `IEC 60270:2025`, `IEEE C57.113-2023`, `IEC 60076-3`, `CIGRE TB 783` / `TB 939`, `EEMUA 191 Ed. 4`, `IEC 62682:2022`, `CNAIM v2.1`, `FIST 3-31`.
- Unopened vendor/secondary citations noted in `physics-spec.md`: Seetalabs, TriboTech, HV Assets, PAS DGA, ProcessVue, Honeywell, Vertiv, Marine Inspection, LAPSE-2023, MDPI Energies 2020, Alliander GitHub Discussion #144, and Scribd copies.

---

## 3. Key Domain Findings

1. **Thermal update accuracy depends on the form, not just stability:** Explicit Euler linearisation of the IEC 60076-7:2018 differential equations exhibits `~6.22 K` error at 15-minute steps and `~0.21 K` at 1-minute steps against the published Alliander profile (`physics-spec.md` §2.2, verified independently in `packages/twin-core`). Using the exact exponential update (`1 - exp(-dt/tau)`) eliminates temperature integration error for piecewise-constant load, while sub-stepping aging at `<= 1 min` captures steep exponential `F_AA` growth during heat-ups.
2. **Exact loss ratio $R$ matters for golden validation:** `physics-spec.md` §2.4 prints `160 kW / 70 kW` (`R = 2.29`). Using rounded `2.29` misses the published golden thermal vector by `0.009 °C`, failing a 3-decimal test; computing `R = 160 / 70 = 2.285714...` matches all five published steps to `3.6e-7 °C`.
3. **Consistent Kelvin reference for aging:** `TUP` aging (`F_AA = exp(15000/383 - 15000/(theta_h + 273))`) must pair `273` with `383`; mixing `383` with `273.15` shifts `F_AA(110 °C)` from `1.000` to `1.016`.
4. **DGA tables have intentional gaps outside the default basis:** Secondary open sources confirm `O2/N2 <= 0.2, unknown age` across all four C57.104-2019 tables, whereas `O2/N2 > 0.2` and older age classes in Tables 2–4 have unresolved or conflicting cells.
5. **No standardised in-service PD pC alarm limit exists:** The `250 pC` figure is an IEEE committee factory-acceptance proposal (`[S28]`), not an in-service threshold, and IEEE minutes (`[S29]`) note PD amplitude alone does not correlate closely with severity. In-service monitoring must track rise above the unit's own baseline.
6. **Weighted Health Indices can mask acute faults:** A pure weighted sum (`0.40 gas + 0.20 thermal + 0.20 life + 0.20 pd`) can leave an arcing or severely overheated unit in a high band (`[S32]` notes a `93.3` score despite very poor condition), necessitating hard override caps (`25` and `45`).

---

## 4. Architecture, Design Decisions & Trade-Offs

| Decision                                                        | Choice & Provenance                                                                                                                                                                            | Trade-off                                                                                                                                                             |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pure TS physics core (`ADR-1`)**                              | Isolated in `packages/twin-core` with zero I/O, clocks, or randomness (`contracts-v1` + `CC-003`).                                                                                             | Enables deterministic replay, `98%+` unit coverage, and reuse by the simulator plant; requires passing explicit `dtMin` and serialisable `TwinSnapshot` state.        |
| **Plant != Twin (`ADR-3`, `ADR-9`)**                            | `apps/simulator` runs perturbed thermal parameters (`±5%` `dtheta_or`, `±8%` `tau_o`, `±3%` `dtheta_hr`, `+45%` cooling failure) and keeps true hot-spot dev-only.                             | Produces a genuine `topOilResidualC = measured - modelled` signal for AT5 cooling-failure detection; requires a tuned residual threshold (`8.0 K` EWMA, `ADR-9`).     |
| **Config-with-sources & blanks (`ADR-6`, `CC-002`)**            | Every parameter carries `{ value, unit, source, tag }`. Blank DGA cells yield `null` status + `.unavailable` flag; blank thermal/aging cells fail startup with HTTP `422`.                     | Prevents silent guessing and exposes provenance in the UI Explain drawer; changing cooling mode from `ONAF` requires confirming `k21` in `IEC 60076-7` first.         |
| **Online DGA rate adaptation (`ADR-7`, `ours`)**                | Trailing `W = 36` sample OLS (`minSamples = 6`) with one-sided lower confidence bound `slope - 5.0 * SE > Table 4 (4–9 mo)`.                                                                   | Tested across 200 seeds: cuts 3-day 15%-noise false Status 3 ticks from `64.8%` (`z=1, n=3`) to `0.010%` while detecting `AT3` ramps in median `10` ticks (`50 min`). |
| **Piecewise-linear Health sub-scores + caps (`ADR-8`, `ours`)** | Continuous piecewise-linear anchors tied to §2.6 / §4.1 / §3.3 / §5.2 limits + hard caps (`25` for `D2`+rising `C2H2` / `>140 °C` / `C2H2 >= 2 ppm`; `45` for `T3`/`D1` Status 3 / `>120 °C`). | Eliminates 25-point discrete jumps and catches single-domain emergencies; all sub-score breakpoints are tagged `ours`.                                                |
| **Alert smoothing & rate chatter fix (`ADR-9`, post-W8)**       | EWMA (`N = 3`), `5%` hysteresis, `N_on = 3` (`2` critical), `N_off = 2`, plus 24 h EWMA-OLS window (`>= 15 min`, `>= 2.0 ppm` rise, `C2H2 >= 1.5 ppm`) for `dga.c2h2.rising`.                  | Zero chattering and `< 1` alarm/10 min in 20-seed 3-day `AT1` runs, while `AT4` arcing still raises critical `C2H2` within `<= 20 min` of onset.                      |
| **SSE + per-tick state persistence (`ADR-4`, `ADR-5`)**         | SSE stream for live ticks/alerts/sim status; MongoDB time-series collections (`readings`, `twin_states`) + server-side bucket aggregation (`points <= 1000`).                                  | Guarantees bit-exact replay (`AT6`: `?at=ISO` equals SSE frame) and fast 7-day charts; trades modest per-tick storage for deterministic lookup.                       |

---

## 5. What We Did Not Build (Intentional Exclusions)

- **Fleet / multi-asset management & authentication:** Scoped to one simulated asset (`TR-01`) with CORS-locked API access and no user login.
- **Real field protocols & ML predictors:** No Modbus/IEC 61850 ingestion or black-box ML; all diagnostics are transparent physics and rule logic.
- **3D visualisations or Duval Pentagon:** Custom SVG implements Duval Triangle 1 (most widely verified boundaries in open literature) and IEC 60599 ratios; Triangle 4/5 and Pentagon were excluded.
- **Unverified optional models:** `IEEE C57.91-2025` numerical solver (paywalled), `CIGRE TB 783` monitor tolerances, `NORMAL`-paper `L_normal` standard citation (uses `180,000 h` flagged `ours` when `NORMAL` is selected), moisture multiplier (`physics-spec.md` §3.3), and `CO2/CO` paper threshold (`~3` unverified, shown informational only).

---

## 6. References

All source URLs and verification notes are catalogued in [`physics-spec.md` §Sources](../physics-spec.md#sources) (`[S1]`–`[S34]`). Key implementation records:

- [`physics-spec.md`](../physics-spec.md) — Thermal, aging, DGA, PD, health, alerting, forecast equations, and test vectors.
- [`docs/adr/`](./adr/README.md) — Architecture Decision Records `ADR-1` through `ADR-12`.
- [`docs/contract-changes.md`](./contract-changes.md) — Contract evolution log (`CC-001` through `CC-004`).
- `packages/twin-core/scripts/rate-sweep.ts` & `residual-threshold-sweep.ts` — Reproducible 200-seed sweeps supporting `ADR-7` and `ADR-9`.

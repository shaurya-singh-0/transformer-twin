# Transformer Digital Twin: Physics Specification (v0.2)

Everything the model needs: equations, parameters, thresholds, forecast formulas, test vectors, and what is still missing.
Updated 24 Nov 2026 after reviewing the revised formulas file.

## How to read this

**Blank means "not confirmed in a source I opened". Blanks are intentional; do not fill them from memory.**

I could not read the paywalled standards themselves (IEEE C57.91, C57.104; IEC 60076-7, 60599; CIGRE briefs). Values come from open sources: open-source implementations, sample pages of the standards, IEEE working-group minutes, papers and vendor documents. Before a number goes into the research note, trace it to the standard's own table or clause where you can.

| Tag       | Meaning                                                             |
| --------- | ------------------------------------------------------------------- |
| ✔✔        | Confirmed in two or more independent sources                        |
| ✔         | Confirmed in one source; check against the standard                 |
| ◇         | Our own design choice or derivation (label as ours in the write-up) |
| blank / ? | Not confirmed, or value still missing                               |

Source IDs like [S3] point to the list at the end.

---

## 0. What changed since v0.1

| Area          | Change                                                                                                            |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| Thermal       | The exact exponential update is now the preferred form. Explicit Euler needs 1-minute sub-steps (section 2.2).    |
| Thermal table | It is Table 4 in the 2018 edition. Parameter rows are filled where I saw them; k21 stays blank except ONAF.       |
| Aging         | Added a `paper_type` flag, one consistent Kelvin offset (273 / 383), and verified-only C57.91-2025 facts.         |
| Gas tables    | All four C57.104-2019 tables are now laid out cell by cell, with unconfirmed cells blank.                         |
| IEC 60599     | Ratio table kept, marked "confirmed in earlier-edition copies". Typical ranges re-attributed to the 2015 edition. |
| PD            | The 250 pC wording is now an approved committee proposal, not a published-standard limit.                         |
| Forecast      | Added what-if, headroom and health-trend formulas (all ours).                                                     |
| Tests         | Added the Alliander golden test and Duval vectors.                                                                |

---

## 1. Signals the twin handles

| Group             | Signals                                                                          | Role                               |
| ----------------- | -------------------------------------------------------------------------------- | ---------------------------------- |
| Inputs            | Load K (per unit), ambient temperature                                           | Drive the thermal model            |
| Thermal           | Top-oil temperature, winding hot-spot temperature                                | Computed; also "sensed" with noise |
| Aging             | Aging factor, equivalent aging, life consumed, remaining life                    | From hot-spot                      |
| Gases             | H₂, CH₄, C₂H₆, C₂H₄, C₂H₂, CO, CO₂ (the seven gases in C57.104-2019 ✔✔ [S4, S5]) | Simulated, then interpreted        |
| Partial discharge | Apparent charge (pC), pulse rate                                                 | Simulated                          |
| Derived           | Fault type, health score, alerts, forecasts                                      | Computed                           |

---

## 2. Thermal model (IEC 60076-7:2018 form)

Source: the Alliander open-source implementation, whose documentation says its equations come from formulas (12), (15) and (16) of IEC 60076-7:2018 ✔ [S1]. I validated it numerically against its published output (section 9.1).

### 2.1 Preferred: exact exponential update (valid for any step size)

```
theta_o_inf[n]   = theta_a[n] + dtheta_or * ((1 + R*K[n]^2) / (1 + R))^x
dtheta_h1_inf[n] = k21 * dtheta_hr * K[n]^y
dtheta_h2_inf[n] = (k21 - 1) * dtheta_hr * K[n]^y

theta_o[n]   = theta_o[n-1]   + (theta_o_inf[n]   - theta_o[n-1])   * (1 - exp(-dt / (k11 * tau_o)))
dtheta_h1[n] = dtheta_h1[n-1] + (dtheta_h1_inf[n] - dtheta_h1[n-1]) * (1 - exp(-dt / (k22 * tau_w)))
dtheta_h2[n] = dtheta_h2[n-1] + (dtheta_h2_inf[n] - dtheta_h2[n-1]) * (1 - exp(-k22 * dt / tau_o))

theta_h[n]   = theta_o[n] + dtheta_h1[n] - dtheta_h2[n]
```

| Symbol        | Meaning                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------- |
| K             | Load as a per-unit ratio of rated (verified numerically as a plain ratio)                             |
| R             | Load loss / no-load loss                                                                              |
| dtheta_or     | Top-oil rise over ambient at rated load (K)                                                           |
| dtheta_hr     | Hot-spot-to-top-oil gradient at rated load (K); equals H × g_r in the Alliander notation              |
| x, y          | Oil and winding exponents                                                                             |
| k11, k21, k22 | Thermal model constants (IEC 60076-7:2018 Clause 8.2.2 refers to Table 4 for suggested values ✔ [S2]) |
| tau_o, tau_w  | Oil and winding time constants (min)                                                                  |

Steady state (for what-if and headroom):

```
theta_h_ult = theta_a + dtheta_or * ((1 + R*K^2)/(1 + R))^x + dtheta_hr * K^y
```

### 2.2 Explicit Euler (only if needed) and step size

Linearising `1 - exp(-dt/tau)` as `dt/tau` gives the explicit difference form. I ran it against the published Alliander example (◇, computed by us):

| Step size | Largest hot-spot error vs published output |
| --------- | ------------------------------------------ |
| 15 min    | about 6.2 K                                |
| 1 min     | about 0.21 K                               |

So the step-size rule is about **accuracy**, not just stability. Use the exact form of 2.1. If you use the Euler form, sub-step at 1 minute or finer. For coarse input profiles (e.g. 15-minute SCADA data), sub-step internally to ≤ 1 minute (◇).

### 2.3 Recommended thermal characteristics (IEC 60076-7 Table 4 in the 2018 edition)

The standard’s table has eight columns, including "restricted" oil-flow variants (windings with zigzag cooling and thin spacers). Rows below were read from text samples; **confirm the column layout against the table itself.**

| Parameter   | Dist. ONAN | Power ONAN | ONAN restr. | Power ONAF | ONAF restr. | OF  | OF restr. | OD  |
| ----------- | ---------- | ---------- | ----------- | ---------- | ----------- | --- | --------- | --- |
| x           | 0.8        | 0.8        | 0.8         | 0.8        | 0.8         | 1.0 | 1.0       | 1.0 |
| y           | 1.6        | 1.3        | 1.3         | 1.3        | 1.3         | 1.3 | 1.3       | 2.0 |
| k11         | 1.0        | 0.5        | 0.5         | 0.5        | 0.5         | 1.0 | 1.0       | 1.0 |
| k21         |            |            |             | 2.0        |             |     |           |     |
| k22         | 2.0        | 2.0        | 2.0         | 2.0        | 2.0         | 1.0 | 1.0       | 1.0 |
| tau_o (min) | 180        | 210        | 210         | 150        | 150         | 90  | 90        | 90  |
| tau_w (min) | 4          | 10         | 10          | 7          | 7           | 7   | 7         | 7   |

Sources: x, y, k11 rows from the 2005 edition sample [S3]; k22 row from India’s adoption of the 2005 edition [S6]; the tau rows appear in both the 2005 and 2018 samples [S2, S3]. Whether Table 4 (2018) equals Table 5 (2005) for every row is unconfirmed. ONAF k21 = 2.0 ✔✔ (standard’s worked example [S6]; Alliander example [S7]). **All other k21 cells are blank.**

### 2.4 Parameters for our demo asset

Use one documented, coherent set; do not mix sources.

| Parameter                | Value                       | Tag    | Note                                                                                  |
| ------------------------ | --------------------------- | ------ | ------------------------------------------------------------------------------------- |
| Cooling                  | ONAF                        | ◇      | Our choice                                                                            |
| Load loss / no-load loss | 160 kW / 70 kW, so R = 2.29 | ✔ [S7] | From the open-source example                                                          |
| dtheta_or                | 50.5 K                      | ✔ [S7] | A modern guarantee may be 60 K [S8]                                                   |
| g_r                      | 23 K                        | ✔ [S7] | The standard’s example table also shows 23 K at 20 °C ambient and 98 °C hot-spot [S3] |
| H                        | 1.2                         | ✔ [S7] | Typical range 1.1 to 1.3 [S8]                                                         |
| x, y, k11, k21, k22      | 0.8, 1.3, 0.5, 2.0, 2.0     | ✔✔     | Section 2.3                                                                           |
| tau_o, tau_w             | 150 min, 7 min              | ✔✔     | Section 2.3                                                                           |
| Ambient surcharge        | 0 K                         | ✔ [S8] | Outdoor unit; the example uses 10 K indoors                                           |

Check ◇: at K = 1 and 20 °C ambient, the hot-spot is 20 + 50.5 + 1.2 × 23 = 98.1 °C, matching the 98 °C design point.

An alternative set that appeared in the formulas file (S_R 60 to 150 MVA, rated top-oil rise 52 to 55 K, gradient 23 to 26 K, R = 5.5 to 6.0) is **assumption (ours)**: these are transformer-specific heat-run values, not IEC defaults. Use it only if stated as such.

### 2.5 Initial state

The open-source model starts at ambient and discards the first five oil time constants [S7]. For the twin, start at the steady state for the initial load ◇.

### 2.6 Thermal limits (alerts and headroom)

From IEC 60076-7 as summarised in the Alliander documentation ✔ [S8] (verify in the standard):

| Condition                | Top-oil limit   | Hot-spot limit                                      | Load limit (10 to 100 MVA) |
| ------------------------ | --------------- | --------------------------------------------------- | -------------------------- |
| Continuous at rated load | Rise under 60 K | 98 °C normal paper, 110 °C thermally upgraded paper | n/a                        |
| Normal cyclic            | 105 °C          | 120 °C                                              | 150%                       |
| Long-term emergency      | 115 °C          | 140 °C                                              | 150%                       |
| Short-term emergency     | 115 °C          | 160 °C                                              | 180%                       |

---

## 3. Insulation aging and remaining life

### 3.1 Paper type flag (◇ configuration)

`paper_type = TUP` (thermally upgraded paper) or `NORMAL`. The reference hot-spot is 110 °C for TUP and 98 °C for normal paper ✔ [S9, S10]. State the choice and keep the matching reference everywhere.

### 3.2 Aging rate

```
TUP:     F_AA = exp( 15000/383 - 15000/(theta_h + 273) )     [F_AA = 1 at 110 C]   ✔✔ [S11, S12, S13]
NORMAL:  V    = 2 ^ ( (theta_h - 98) / 6 )                    [V = 1 at 98 C]        ✔ [S10]
```

Use **273 and 383 together**. Mixing 383 with 383.15 makes F_AA(110 °C) equal 1.016 instead of 1.
For NORMAL, the Alliander library returns 1.259921 at 100 °C, which equals 2^(2/6) ✔ [S10]; the standard’s own equation excerpt was not opened.

### 3.3 Accumulated aging

```
F_EQA  = sum(F_AA[n] * dt[n]) / sum(dt[n])
LOL%   = F_EQA * sum(dt) / L_normal * 100
RUL[n] = RUL[n-1] - F_AA[n] * dt[n]            (hours)     ✔ [S11]
```

- `L_normal` = 180,000 h (about 20.55 years) at 110 °C ✔✔ [S12, S14].
- This is a recommended or user-selected value. The older C57.91-1995 lists other end-of-life criteria giving 65,000 to 150,000 h ✔ [S14, S15]. State which one we use.
- This is a **thermal-only** estimate. IEEE minutes say moisture strongly affects aging (roughly, doubling moisture doubles the rate, with the equations assuming about 0.5% moisture) ✔ [S15]. A moisture multiplier is optional ◇.

### 3.4 Hand-computed sanity values (◇, with 273/383)

| Hot-spot | F_AA (TUP)  |
| -------- | ----------- |
| 98.1 °C  | about 0.285 |
| 110 °C   | 1.00        |
| 127.5 °C | about 5.54  |

### 3.5 IEEE C57.91-2025 (verified facts only)

- Published 2026-03-05, supersedes C57.91-2011, incorporates open-source code under a BSD 3-Clause licence ✔ [S16].
- The repository exists at `opensource.ieee.org/inslife/ieee-c57.91-thermal-models`; its page showed only a README and licence, so I could not inspect the code ✔ [S17].
- The working group restructured the thermal model (Annex G and Clause 7 merged, solved numerically) ✔ [S18]. It is not just a Kelvin-offset change.
- Clause numbers, equation numbers and default constants of the 2025 edition: **blank** (paywalled, unread).

---

## 4. Dissolved gas analysis (DGA)

### 4.1 Status levels (IEEE C57.104-2019 method)

How the method works ✔ [S4]:

- **Table 1:** latest sample vs the 90th-percentile concentration.
- **Table 2:** vs the 95th percentile.
- **Table 3:** change since the previous sample vs the 95th percentile.
- **Table 4:** gassing rate (ppm/year) from a regression over 3 to 6 samples, vs the 95th percentile.
- Limits depend on the O₂/N₂ ratio (≤ 0.2 or > 0.2) and age (unknown, 1 to 9, 10 to 30, over 30 years).
- Output is Status 1, 2 or 3 per gas; **the worst gas sets the overall status.**
- Logic as I read it (verify in the standard): Status 1 when all tables pass; Status 2 when above the 90th percentile but below the 95th with the rest passing, or the change check fails while concentration and rate are fine; Status 3 when above the 95th percentile or the rate exceeds Table 4.

Tables are from open secondary sources [S4, S19, S20]. **Blank cells are unconfirmed or conflicting.** In Table 1, the H₂ value 75 for 1–9 and 10–30 years comes from a merged-cell reading.

**Table 1: 90th percentile (ppm), Status 1 → 2**

| Gas  | ≤0.2 Unk | ≤0.2 1–9 | ≤0.2 10–30 | ≤0.2 >30 | >0.2 Unk | >0.2 1–9 | >0.2 10–30 | >0.2 >30 |
| ---- | -------- | -------- | ---------- | -------- | -------- | -------- | ---------- | -------- |
| H₂   | 80       | 75       | 75         | 100      | 40       | 40       | 40         | 40       |
| CH₄  | 90       | 45       | 90         | 110      | 20       | 20       | 20         | 20       |
| C₂H₆ | 90       | 30       | 90         | 150      | 15       | 15       | 15         | 15       |
| C₂H₄ | 50       | 20       | 50         | 90       |          | 25       | 60         | 60       |
| C₂H₂ | 1        | 1        | 1          | 1        | 2        | 2        | 2          | 2        |
| CO   | 900      | 900      | 900        | 900      |          |          |            |          |
| CO₂  | 9,000    | 5,000    | 10,000     | 10,000   |          |          |            |          |

C₂H₄ for O₂/N₂ > 0.2, unknown age is blank: FM Global reads 15, while a slide deck reads 50 (unresolved).

**Table 2: 95th percentile (ppm), Status 2 → 3.** Only O₂/N₂ ≤ 0.2, unknown age and 1–9 years are confirmed. All other columns are blank.

| Gas  | ≤0.2 Unk | ≤0.2 1–9 |
| ---- | -------- | -------- |
| H₂   | 200      | 200      |
| CH₄  | 150      | 100      |
| C₂H₆ | 175      | 70       |
| C₂H₄ | 100      | 40       |
| C₂H₂ | 2        | 2        |
| CO   | 1,100    | 1,100    |
| CO₂  | 12,500   | 7,000    |

**Table 3: change since the previous sample (ppm).** O₂/N₂ > 0.2 is blank.

| Gas  | ≤0.2         |
| ---- | ------------ |
| H₂   | 40           |
| CH₄  | 30           |
| C₂H₆ | 25           |
| C₂H₄ | 20           |
| C₂H₂ | any increase |
| CO   | 250          |
| CO₂  | 2,500        |

**Table 4: gassing rate (ppm/year).** CO and CO₂ for O₂/N₂ > 0.2 are blank.

| Gas  | ≤0.2 (4–9 mo)       | ≤0.2 (10–24 mo)     | >0.2 (4–9 mo)       | >0.2 (10–24 mo)     |
| ---- | ------------------- | ------------------- | ------------------- | ------------------- |
| H₂   | 50                  | 20                  | 25                  | 10                  |
| CH₄  | 15                  | 10                  | 4                   | 3                   |
| C₂H₆ | 15                  | 9                   | 3                   | 2                   |
| C₂H₄ | 10                  | 7                   | 7                   | 5                   |
| C₂H₂ | any increasing rate | any increasing rate | any increasing rate | any increasing rate |
| CO   | 200                 | 100                 |                     |                     |
| CO₂  | 1,750               | 1,000               |                     |                     |

For comparison, the 1991 edition used four "conditions" (Condition 1: H₂ 100, CH₄ 120, C₂H₂ 35, C₂H₄ 50, C₂H₆ 65, CO 350, CO₂ 2,500, TDCG 720) ✔ [S5]. Do not use those as 2019 values.

### 4.2 Totals, rates and typical values

```
TDCG = H2 + CH4 + C2H6 + C2H4 + C2H2 + CO          (excludes CO2)   ✔ [S5]
Rate (ppm/day) = linear-regression slope over the last W samples      ◇
```

Typical in-service 90th-percentile ranges, **IEC 60599:2015** (not the 2022 edition) ✔✔ [S19, S21]:

| Gas  | Range (ppm)     |
| ---- | --------------- |
| H₂   | 50 to 150       |
| CH₄  | 30 to 130       |
| C₂H₆ | 20 to 90        |
| C₂H₄ | 60 to 280       |
| C₂H₂ | 2 to 20         |
| CO   | 400 to 600      |
| CO₂  | 3,800 to 14,000 |

Measurement noise: IEC 60599 suggests about 15% uncertainty well above the detection limit and about 30% near it ✔ [S4]. Online monitors differ, so use this as a starting point and say so ◇.

### 4.3 Duval Triangle 1

```
S      = CH4 + C2H4 + C2H2
%X     = 100 * X / S          for X in {CH4, C2H4, C2H2}
```

Zones (percent), consistent with Duval’s figure labels and two published numeric tables ✔✔ [S22, S23, S24]:

| Zone               | Rule                                                                 |
| ------------------ | -------------------------------------------------------------------- |
| PD                 | %CH₄ ≥ 98                                                            |
| T1 (under 300 °C)  | %C₂H₄ < 20 and %C₂H₂ < 4                                             |
| T2 (300 to 700 °C) | 20 ≤ %C₂H₄ < 50 and %C₂H₂ < 4                                        |
| T3 (over 700 °C)   | %C₂H₄ ≥ 50 and %C₂H₂ < 15                                            |
| D1                 | %C₂H₄ < 23 and %C₂H₂ ≥ 13                                            |
| D2                 | (%C₂H₄ ≥ 23 and %C₂H₂ ≥ 29) or (23 ≤ %C₂H₄ < 40 and 13 ≤ %C₂H₂ < 29) |
| DT                 | Everything else                                                      |

Rules and caveats:

- Mineral oil only, and only meaningful when gases are above normal levels ◇.
- Stray gassing of some oils can look like T1/T2 ✔ [S22].
- Do not use vendor explainer pages for boundaries.

### 4.4 IEC 60599 ratios

Basic ratios: C₂H₂/C₂H₄, CH₄/H₂, C₂H₄/C₂H₆. Paper involvement: CO₂/CO, with a threshold around 3 reported by a slide deck (unverified).

**Confirmed in earlier-edition copies; the 2022 edition is unverified** ✔✔ [S25, S26]:

| Case | C₂H₂/C₂H₄  | CH₄/H₂     | C₂H₄/C₂H₆ |
| ---- | ---------- | ---------- | --------- |
| PD   | NS         | < 0.1      | < 0.2     |
| D1   | > 1        | 0.1 to 0.5 | > 1       |
| D2   | 0.6 to 2.5 | 0.1 to 1   | > 2       |
| T1   | NS         | > 1 but NS | < 1       |
| T2   | < 0.1      | > 1        | 1 to 4    |
| T3   | < 0.2      | > 1        | > 4       |

NS = not significant. Logic implied by the table ◇: a sample can satisfy both D1 and D2 (C₂H₂/C₂H₄ between 1 and 2.5, CH₄/H₂ between 0.1 and 0.5, C₂H₄/C₂H₆ above 2), so report both.

### 4.5 Fault signatures (to design scenarios)

Key gases by fault ✔ [S27]:

| Fault                  | Dominant gases                                           |
| ---------------------- | -------------------------------------------------------- |
| Thermal, oil only      | C₂H₄, with smaller C₂H₆, CH₄, H₂                         |
| Thermal, oil and paper | CO, with C₂H₄ and others                                 |
| Partial discharge      | H₂, with some CH₄                                        |
| Arcing                 | H₂ and C₂H₂, minor CH₄, C₂H₄, C₂H₆; CO if paper involved |

Design recipe ◇: choose gas production ratios so the Duval point lands in the intended zone (for T3, make C₂H₄ over 50% of the three-gas total and C₂H₂ under 15%). Gases accumulate monotonically; only degassing or treatment lowers them.

### 4.6 Online monitor reality

The formulas file reports that CIGRE TB 783 groups monitored gases as five combustible, two carbon oxides and two atmospheric (O₂, N₂). I did not open TB 783 or that citation. Tolerance and minimum-evaluation figures in the file come from a vendor blog and are **unverified**; do not use them until TB 783 is read. Sampling interval: blank. Until then, simulate all seven gases and note that a real monitor may report fewer.

---

## 5. Partial discharge

### 5.1 Quantities (standard electrical definitions per the formulas file; IEC 60270 edition not verified)

```
n = m / T_ref                      pulse rate (pulses/s)
I = (1/T_ref) * sum |q_i|          average discharge current
P = (1/T_ref) * sum |q_i| * u_i    discharge power
D = (1/T_ref) * sum q_i^2          quadratic rate
```

### 5.2 What the evidence says about limits

- An IEEE Transformers Committee proposal approved in 2023 to 2024 sets a factory acceptance criterion of 250 pC with a maximum 50 pC rise (Class I) ✔ [S28]. **Whether this is in a published standard is unverified**, and older minutes referred to a higher figure (500 pC). It is a test criterion, not an in-service limit.
- IEEE dielectric minutes record that PD intensity cannot yet be closely correlated with severity or health impact ✔ [S29].
- Non-electrical methods (UHF, acoustic) cannot be calibrated in pC ✔ [S30].

**Consequence ◇:** no standardised in-service pC alarm limit. Alert on rise above the unit’s own baseline, sustained activity and rate of increase. Any fixed pC ceiling or baseline multiplier: blank (site-specific).

---

## 6. Health index

### 6.1 Formula

```
HI = sum(K_j * HIF_j) / sum(4 * K_j) * 100        HIF: A=4 (good) ... E=0 (very poor)      ✔✔ [S31, S32]
```

Higher is better; 100 is best. Commonly cited bands ✔ [S32]: 85 to 100 very good, 70 to 85 good, 50 to 70 fair, 30 to 50 poor, 0 to 30 very poor.

### 6.2 Known weakness (justifies our override)

Weighted scoring can hide one severe problem: one published example scores 93.3 with a very poor visual inspection ✔ [S32]. Scores also do not show urgency or consequence.

### 6.3 Our design ◇

Sub-scores: gas, hot-spot temperature, insulation life consumed, partial discharge.

| Candidate weights (justify and test for sensitivity) |      |
| ---------------------------------------------------- | ---- |
| Gas analysis                                         | 0.40 |
| Hot-spot temperature                                 | 0.20 |
| Insulation life consumed                             | 0.20 |
| Partial discharge                                    | 0.20 |

Override (hard cap), aligned to section 2.6 limits (the cap values themselves are our choice):

| Condition                                                                              | Cap  |
| -------------------------------------------------------------------------------------- | ---- |
| Duval D2 with rising C₂H₂, or hot-spot over 140 °C, or acetylene at or above its limit | 25   |
| Duval T3 or D1 above Status 2, or hot-spot over 120 °C                                 | 45   |
| Otherwise                                                                              | none |

The CNAIM failure-probability formula is not used (Asset Planner territory) and was not verified.

---

## 7. Alerting

### 7.1 Logic (standard practice, ◇)

```
EWMA:        x_hat[k] = a*x[k] + (1-a)*x_hat[k-1],   a = 2/(N+1)
Hysteresis:  on at x_hat >= T;  off at x_hat <= T*(1 - delta),  delta 0.05 to 0.10
On-delay:    latch only after N_on consecutive samples in violation
```

### 7.2 Alarm-fatigue targets (ISA-18.2 / EEMUA 191 as quoted in vendor papers) ✔✔ [S33, S34]

| Metric                   | Value                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| New alarms per 10 min    | About 1 very likely acceptable; 2 maximum manageable                                            |
| Per day                  | About 150 acceptable, about 300 maximum (1 or 2 per 10 min is 144 or 288 per day by arithmetic) |
| Flood                    | More than 10 alarms in 10 minutes                                                               |
| Priority split           | About 80% low, 15% medium, 5% high                                                              |
| Chattering alarms        | Zero                                                                                            |
| Stale alarms (over 24 h) | Fewer than 5                                                                                    |

### 7.3 Our alert rules ◇

| Rule                             | Level                                |
| -------------------------------- | ------------------------------------ |
| Hot-spot ≥ 110 °C                | Info or warning                      |
| Hot-spot ≥ 120 °C                | Warning (beyond normal cyclic)       |
| Hot-spot ≥ 140 °C                | Critical (long-term emergency limit) |
| DGA status 2 / status 3          | Warning / critical                   |
| Acetylene rising                 | Critical                             |
| PD above own baseline and rising | Warning                              |
| Health below 60 / below 40       | Warning / critical                   |

---

## 8. Forecast and what-if formulas (all ◇, derived by us; unit-test them)

| Feature                       | Formula                                                                                                          |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Hot-spot under a what-if load | Roll the section 2.1 model forward with the assumed K and ambient from the current state                         |
| Quick steady-state check      | `theta_h_ult` from section 2.1                                                                                   |
| Loading headroom              | Largest K with `theta_h_ult <= 120 C` (bisection), then confirm dynamically over the overload duration           |
| Aging under a scenario        | Sum `F_AA * dt` over the scenario; compare with the current rate                                                 |
| Remaining life                | `L_rem = L_normal * (1 - LOL%/100) / F_EQA_proj` hours, with constant projected aging                            |
| Gas time-to-limit             | `t = (Limit - C_now) / rate`, only if rate > 0 and C_now < Limit; show a band from the regression standard error |
| Gas projection                | `C(t + h) = C(t) + rate * h`                                                                                     |
| Health trend                  | Linear regression of HI over a recent window, labelled "if the trend continues"                                  |

Always label forecasts as projections under stated assumptions, with the assumptions shown in the "explain" panel.

---

## 9. Test vectors (unit tests)

### 9.1 Golden test (published Alliander example, strongest)

- Parameters: section 2.4, **but with ambient surcharge 10 K**; initial temperatures = ambient + surcharge = 30 °C ✔ [S7].
- Ambient 20 °C constant; nominal current 1600 A (K = load / 1600).
- Load (A): `500 + 500*sin(i * 900 * 2*pi / 43200)`, 15-minute steps, 288 steps.
- Expected, first five steps ✔ [S7]:

| Step | Top-oil (°C) | Hot-spot (°C) |
| ---- | ------------ | ------------- |
| 0    | 30.000000    | 30.000000     |
| 1    | 34.320281    | 42.410763     |
| 2    | 38.040463    | 49.499406     |
| 3    | 41.279628    | 54.502872     |
| 4    | 44.129399    | 58.550306     |

Our check ◇: the exact form of 2.1 reproduces these to three decimals.

### 9.2 Other checks

| Test                                             | Expected                                           | Tag             |
| ------------------------------------------------ | -------------------------------------------------- | --------------- |
| NORMAL paper aging at 100 °C                     | 1.259921                                           | ✔ [S10]         |
| TUP aging at 110 °C (273/383)                    | 1.000                                              | ✔ by definition |
| Steady state, K = 1, ambient 20 °C, no surcharge | Hot-spot about 98.1 °C                             | ◇               |
| Steady state, K = 1.2, ambient 30 °C             | Top-oil rise about 62.5 K, hot-spot about 127.5 °C | ◇               |
| Health override                                  | Acetylene at limit forces HI ≤ 25                  | ◇               |

### 9.3 Duval vectors (percent C₂H₂, CH₄, C₂H₄ unless noted)

| Input                                               | Expected | Source                                                                 |
| --------------------------------------------------- | -------- | ---------------------------------------------------------------------- |
| (7, 20, 73)                                         | T3       | Published example [S23]                                                |
| (10, 30, 60)                                        | T3       | Published example [S23]                                                |
| (36, 32, 32)                                        | D2       | Published example [S23]                                                |
| CH₄ 25, C₂H₄ 15, C₂H₂ 10 ppm (50 / 30 / 20 %)       | D2       | Cited by the formulas file; consistent with the zone rules (our check) |
| CH₄ 80, C₂H₄ 90, C₂H₂ 25 ppm (41.0 / 46.2 / 12.8 %) | DT       | Cited by the formulas file; consistent with the zone rules (our check) |
| C₂H₂ = 0, CH₄ 204, C₂H₄ 17 ppm                      | T1       | Cited by the formulas file; consistent with the zone rules (our check) |

---

## 10. What is still blank or missing

| #   | Item                                                                                                                                                                     | Needed for          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| 1   | k21 for all cooling modes except ONAF; confirm the Table 4 column layout                                                                                                 | Thermal parameters  |
| 2   | IEC 60076-7 equation excerpt for NORMAL paper aging                                                                                                                      | Aging               |
| 3   | C57.104-2019 Table 1 (CO, CO₂, one C₂H₄ cell for O₂/N₂ > 0.2); Table 2 (10–30 yr, >30 yr, and all O₂/N₂ > 0.2); Table 3 (O₂/N₂ > 0.2); Table 4 (CO, CO₂ for O₂/N₂ > 0.2) | DGA status          |
| 4   | IEC 60599:2022 ratio table and typical ranges                                                                                                                            | Ratio method        |
| 5   | C57.91-2025 clauses, equations and constants                                                                                                                             | Optional IEEE model |
| 6   | CIGRE TB 783 sampling intervals and tolerances (read the brief)                                                                                                          | Simulator realism   |
| 7   | PD in-service baseline practice and the status of the 250 pC criterion                                                                                                   | PD simulation       |
| 8   | Typical nameplate for a 50 MVA class unit                                                                                                                                | Demo asset          |
| 9   | Moisture multiplier (optional)                                                                                                                                           | Aging realism       |
| 10  | Health weight justification and sensitivity test                                                                                                                         | Research note       |
| 11  | Editions not verified: IEC 60270:2025, IEEE C57.113-2023, IEC 60076-3, CIGRE TB 939, EEMUA 191 Ed. 4, IEC 62682:2022, CNAIM v2.1, FIST 3-31                              | Citations           |

### Defaults I propose so development can start

| Choice     | Default                  | Why                                            |
| ---------- | ------------------------ | ---------------------------------------------- |
| Paper type | TUP                      | Modern units; the aging formula is verified    |
| Cooling    | ONAF                     | Only fully confirmed parameter set             |
| Site       | Outdoor (0 K surcharge)  | Matches the standard’s design context          |
| DGA basis  | O₂/N₂ ≤ 0.2, unknown age | The only column with all four tables confirmed |

---

## Sources

I opened these (or saw their text in search results). Weak sources are marked.

| ID  | Source                                                                                                                                                                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | Alliander Transformer Thermal Model, model description: https://alliander-opensource.github.io/transformer-thermal-model/theoretical_documentation/model_description/                                                                                          |
| S2  | IEC 60076-7:2018 text sample (the unofficial copy hosted at atecco.ir; prefer citing the standard or its official preview): https://atecco.ir/fa/wp-content/uploads/2025/09/IEC-60076-7-2018.pdf                                                               |
| S3  | IEC 60076-7:2005 sample and 2018 preview pages: https://www.normsplash.com/Samples/IEC/293184687/IEC-60076-7-2005-en-fr-2.pdf ; https://cdn.standards.iteh.ai/samples/22540/013e17b442e547a8a317649a48490f88/IEC-60076-7-2018.pdf                              |
| S4  | Hosseini and Stewart, ISH 2023 (C57.104-2019 method): https://strathprints.strath.ac.uk/89756/1/AAM_Hosseini_et_al._ISH2023-dissolved-gas-analysis-methodology-for-transformers.pdf                                                                            |
| S5  | IEEE Transformers Committee fluids minutes (1991 limits, TDCG): https://grouper.ieee.org/groups/transformers/meetings/f2006_montreal/Minutes/F06-Fluids.pdf                                                                                                    |
| S6  | IS 2026-7 (2009), India’s adoption of IEC 60076-7:2005: https://law.resource.org/pub/in/bis/S05/is.2026.7.2009.pdf                                                                                                                                             |
| S7  | Alliander power-transformer example (parameters and published output): https://alliander-opensource.github.io/transformer-thermal-model/examples/power_transformer_example/                                                                                    |
| S8  | Alliander "Model input" and "Thermal limits" pages: https://alliander-opensource.github.io/transformer-thermal-model/get_started/model_input/ ; https://alliander-opensource.github.io/transformer-thermal-model/theoretical_documentation/temperature_limits/ |
| S9  | IEC 60076-7:2018 text referencing 98 and 110 °C paper (via S2)                                                                                                                                                                                                 |
| S10 | Alliander aging API page: https://alliander-opensource.github.io/transformer-thermal-model/api_reference/aging/                                                                                                                                                |
| S11 | Aizpurua et al., IEEE TIE 2018: https://strathprints.strath.ac.uk/64723/1/Aizpurua_etal_TIE2018_Adaptive_power_transformer_lifetime_predictions_through_machine.pdf                                                                                            |
| S12 | Data-driven rating paper: https://arxiv.org/pdf/1909.06996                                                                                                                                                                                                     |
| S13 | Patent text quoting the aging formula (weak): https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11719760                                                                                                                                        |
| S14 | Relay manual excerpt quoting C57.91-1995 life values (weak): https://www.manualslib.com/manual/1208766/Ge-P642.html?page=176                                                                                                                                   |
| S15 | IEEE Insulation Life minutes: https://grouper.ieee.org/groups/transformers/meetings/s2006-costamesa/Minutes/S06_IL.pdf                                                                                                                                         |
| S16 | IEEE SA C57.91-2025 page: https://standards.ieee.org/ieee/C57.91/7163/                                                                                                                                                                                         |
| S17 | IEEE open-source repository page: https://opensource.ieee.org/inslife/ieee-c57.91-thermal-models                                                                                                                                                               |
| S18 | IEEE working-group slides on the C57.91 revision: https://grouper.ieee.org/groups/transformers/subcommittees/insulation_life/c57.91/F21-PC57.91-OlegRoizman-Clause7,AnnexA.pdf                                                                                 |
| S19 | FM Global transformer data sheet (percentile tables, rates): https://www.fm.com/FMAApi/data/ApprovalStandardsDownload?itemId=%7B0F6A82B2-9B17-41FD-938F-8D878A0E35F8%7D&isGated=false                                                                          |
| S20 | BEEI open-access paper on transformer fault diagnosis reproducing C57.104-2019 tables (garbled in places; title "Fault diagnosis of power transformer using random forest ..."): https://beei.org/index.php/EEI/article/download/7471/4014                     |
| S21 | Energies 2023 DGA review (typical values, key gases): https://openaccess.marmara.edu.tr/bitstreams/d3bcc708-3a64-4e77-8e31-a0346923daf2/download                                                                                                               |
| S22 | Duval, IEEE Electrical Insulation Magazine 18(3), 2002: https://pages.mtu.edu/%7Ebamork/EE5223/01014963.pdf                                                                                                                                                    |
| S23 | Dessouky et al. 2016 (numeric zone table and examples): https://yadda.icm.edu.pl/baztech/element/bwmeta1.element.baztech-ff2977bd-6a24-4ea5-8089-e78ead8f78f3/c/TEEE_2016_1_3_DESSOUKY_MODIFICATION.pdf                                                        |
| S24 | Aizpurua et al., EIC 2017 (numeric Duval table): https://strathprints.strath.ac.uk/60889/1/Aizpurua_etal_EIC_2017_Improving_the_accuracy_of_transformer_DGA_diagnosis.pdf                                                                                      |
| S25 | RDSO SMI 138 (IEC ratio table, earlier edition): https://rdso.indianrailways.gov.in/uploads/files/SMI%20138%20Rev-1(1).pdf                                                                                                                                     |
| S26 | Korean journal paper reproducing the IEC ratio table: https://www.koreascience.or.kr/article/JAKO201707356122016.pdf                                                                                                                                           |
| S27 | Energies 2023 DGA review (key gases): same as S21                                                                                                                                                                                                              |
| S28 | IEEE standards subcommittee minutes (PD 250 pC proposal): https://grouper.ieee.org/groups/transformers/meetings/S2024-Vancouver/Minutes/S24-AnnexLStandardsSC.pdf                                                                                              |
| S29 | IEEE dielectric minutes: https://grouper.ieee.org/groups/transformers/meetings/f2007_minneapolis/Minutes/F07-Dielectric.doc                                                                                                                                    |
| S30 | Transformers Magazine, PD tests and monitoring: https://hrcak.srce.hr/file/412843                                                                                                                                                                              |
| S31 | Jasni et al., health index paper: https://core.ac.uk/download/153830362.pdf                                                                                                                                                                                    |
| S32 | Das and Cheim, Transformers Magazine health index articles: https://hrcak.srce.hr/file/358149 ; https://hrcak.srce.hr/file/363642                                                                                                                              |
| S33 | Emerson, "Alarm management by the numbers": https://d1-live.emerson.com/documents/automation/article-alarm-management-by-numbers-deltav-en-38292.pdf                                                                                                           |
| S34 | ChemEngOnline alarm KPIs: https://www.chemengonline.com/alarm-management-numbers/                                                                                                                                                                              |

**Cited by the formulas file but not opened by me:** Seetalabs, TriboTech, HV Assets, PAS DGA, ProcessVue, Honeywell, Vertiv, Marine Inspection, LAPSE-2023, MDPI Energies 2020, Alliander GitHub README and Discussion #144, and Scribd copies. Treat anything resting only on these as unverified.

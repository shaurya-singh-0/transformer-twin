# Demo Script & Review Talking Points (~3 Minutes)

Target duration: **3 minutes**. Run against the live Docker Compose stack (`docker compose up --build`) at <http://localhost:5173>.

---

## Pre-demo setup (30 seconds before recording)

```sh
docker compose up -d --build --wait
# Seed 8 hours of clean normal history and start live playback
pnpm test:acceptance
```

Open <http://localhost:5173> at `1440x900` (browser zoom 100%) on the **Overview** tab. Confirm the top bar shows `SIMULATED DATA`, `TR-01`, and `SSE LIVE`.

---

## Timed Walkthrough

### 0:00 – 0:30 · Problem & Architecture Overview

- **Show:** Overview page in `AT1: Normal operation`.
- **Say:**
  > "This is a physics-based digital twin of power transformer `TR-01`. A separate simulator container models a real plant with slightly perturbed thermal parameters and realistic sensor noise, posting 5-minute ticks to an Express API. The pure TypeScript `twin-core` package computes virtual winding hot-spot temperature, insulation aging, DGA diagnostics, and a composite Health Index, persists every tick to MongoDB time-series collections, and streams live updates to React over Server-Sent Events."
- **Point out:** `SIMULATED DATA` banner, `Hot-spot temperature` labelled `VIRTUAL` (`~81 °C`, `F_AA < 1`), `Top-oil temperature` labelled `SENSED + MODEL` with a non-zero residual (`~1–2 K`, proving the plant is not identical to the twin).

### 0:30 – 1:05 · Explainability & Epistemic Provenance

- **Action:** Click the `?` Explain trigger on **Virtual hot-spot temperature** (`thermal.hotSpotC`).
- **Show:** The **Explain this number** drawer (`formula`, `inputs`, `thresholds`, `verified` badges). Then close it and click **Health Index** (`health.score`) to show both **`verified`** and **`ours`** badges.
- **Say:**
  > "Every number on screen explains itself with its exact formula, live inputs, thresholds, and provenance. Tags distinguish **`verified`** values from open standards and literature—such as IEC 60076-7 equations and IEEE C57.104 tables—from **`ours`** assumptions like our health sub-score breakpoints or online DGA rate adaptation."

### 1:05 – 1:45 · Fault Scenarios, Override Caps & Duval Triangle (`AT3` / `AT4`)

- **Action:** Switch the Scenario selector to **`AT4: Arcing event`**, set Speed to `10×` (or click Step/Wait ~15 ticks for onset).
- **Show:** Health Index drops and locks to **`25.0`** with the red **`Override cap active (<= 25)`** banner (`C2H2 >= 2 ppm`), and critical alerts appear (`dga.c2h2.rising`, `pd.activity.rising`).
- **Action:** Click **Gas & Duval** in the top nav.
- **Show:** Custom SVG **Duval Triangle 1** landing in `D2` (high-energy discharges), **IEC 60599** matching `D2`, and the 7-gas C57.104 table with ADR-7 online rates and `Time to Table 2 limit` uncertainty bands.
- **Say:**
  > "Weighted health indices alone can hide a severe single-domain fault. When acetylene crosses its IEEE C57.104 Table 2 limit or Duval enters `D2`, our safety override caps the Health Index at `25` regardless of the other sub-scores."

### 1:45 – 2:25 · History, Time-Travel Replay (`AT6`) & Cooling Failure (`AT5`)

- **Action:** Click **History** in the top nav, select `8 h` / `24 h`, and step the **Replay slider** backward onto an earlier timestamp (or alert marker).
- **Show:** The amber **`Replay mode`** banner appears; click **Overview** and **Gas & Duval** to show all panels synchronously reflecting that exact historical moment, then click **Return to live**.
- **Say:**
  > "Because every tick's reading and twin output are persisted in MongoDB, history downsamples server-side to under 1,000 points and replay is an exact timestamp lookup (`?at=ISO`)—every panel and Explain drawer agrees bit-for-bit with what was streamed at that moment."

### 2:25 – 3:00 · What-If Headroom (`AT7`) & Engineering Rigor

- **Action:** Click **What-if** in the top nav, then click **`Spec 9.2 preset (K=1.2, 30 °C, 20 h)`**.
- **Show:** Steady-state hot-spot **`127.5 °C`**, aging speed **`5.54×`**, loading headroom **`1.12 pu`** (keeping hot-spot `<= 120 °C`), remaining life at scenario rate, transient trace, and the **Stated Projection Assumptions (`ours`)** panel.
- **Wrap up:**
  > "Operators can test overload headroom before dispatching load, with all assumptions explicitly stated. Everything runs locally in one `docker compose up --build` command, backed by 289 unit/integration tests, automated `AT1`–`AT10` acceptance checks, and live Playwright verification."

---

## Q&A Talking Points

1. **Why exact exponential thermal update instead of Euler?**
   Explicit Euler has `~6.2 K` error at 15-minute steps (`~0.21 K` at 1-minute steps). Exact exponential updates are exact for piecewise-constant load at any step size, while `1-min` sub-stepping integrates nonlinear aging `F_AA` accurately (`ADR-2`).
2. **How did you avoid false alarms from IEEE C57.104 Table 4 in a 5-minute online stream?**
   Table 4 was designed for 3–6 lab samples over 4–24 months. Our 200-seed sweep (`ADR-7`) showed raw short-window OLS triggers false Status 3 on `64.8%` of noisy ticks; requiring `minSamples = 6` and `slope - 5.0 * SE > limit` cuts false ticks to `0.010%` while catching thermal ramps in ~50 minutes.
3. **Why separate `simulator` and `api`, and SSE instead of WebSockets?**
   Separating the simulator mirrors a real field gateway and lets the plant use perturbed parameters without leaking ground-truth hot-spot (`ADR-3`). SSE provides native browser reconnects over plain HTTP for a unidirectional feed (`ADR-4`).
4. **How are missing standard cells handled?**
   Paywalled/conflicting cells remain `null` in config (`ADR-6`). Missing DGA cells output `null` status + `.unavailable` flag and display `"Not available"` in the UI (`AT10`); missing required thermal parameters fail startup cleanly with HTTP `422` (`CC-002`).

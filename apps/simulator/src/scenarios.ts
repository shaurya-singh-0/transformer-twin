/**
 * Load, ambient, gas-production, and PD scenario generators (AT1 to AT5).
 *
 * Spec: physics-spec.md 4.5 (fault signatures & Duval zone recipes), 5.2 (PD),
 * and build-plan.md section 8 (AT1 to AT5).
 *
 * All gases accumulate monotonically (spec 4.5); scenario recipes set per-tick
 * increments and initial anchors designed to land in the intended Duval zones.
 */
import { clamp, GAS_KEYS, type GasKey, type ScenarioId } from '@twin/shared';
import { BASELINE_GAS_PPM, BASELINE_PD } from './config';

export interface ScenarioDriver {
  /** True load K (per unit of rated). */
  loadK: number;
  /** True outdoor ambient temperature (C). */
  ambientC: number;
  /** Whether cooling degradation is active on the plant thermal model. */
  coolingFailed: boolean;
  /** True PD apparent charge (pC) and pulse rate (Hz). */
  pdQPc: number;
  pdRateHz: number;
  /** Per-tick true gas production increments (ppm/tick), added monotonically. */
  gasDeltaPpm: Record<GasKey, number>;
  /**
   * Optional absolute gas floor applied on tick 0 of the scenario so standalone
   * fault scenarios enter their target regime cleanly while preserving monotonicity.
   */
  gasFloorPpm?: Partial<Record<GasKey, number>>;
}

function zeroGasDelta(): Record<GasKey, number> {
  return { H2: 0, CH4: 0, C2H6: 0, C2H4: 0, C2H2: 0, CO: 0, CO2: 0 };
}

/**
 * Daily sinusoidal load & ambient cycle with optional gentle multi-day seasonal
 * drift (tag: ours). Phase puts morning ramp near t=0 and afternoon peak ~t=6h.
 */
function normalLoadAndAmbient(
  totalTick: number,
  dtMin: number,
  options: { seasonalAmplitudeC?: number; baseLoad?: number; loadSwing?: number } = {},
): { loadK: number; ambientC: number } {
  const hours = (totalTick * dtMin) / 60;
  const dayPhase = (2 * Math.PI * (hours - 6)) / 24;
  const dailyCycle = Math.sin(dayPhase);
  const seasonalCycle = Math.sin((2 * Math.PI * hours) / (24 * 30));

  const baseLoad = options.baseLoad ?? 0.72;
  const loadSwing = options.loadSwing ?? 0.16;
  const seasonalAmp = options.seasonalAmplitudeC ?? 1.5;

  const loadK = clamp(baseLoad + loadSwing * dailyCycle, 0.3, 1.5);
  const ambientC = 20 + 4.5 * dailyCycle + seasonalAmp * seasonalCycle;
  return { loadK, ambientC };
}

/**
 * Scenario 1 (`normal`, AT1):
 * Daily load cycle (0.56..0.88 pu), outdoor ambient (14..26 C), quiet PD,
 * Status 1 gases with negligible background oxidation drift.
 */
function stepNormal(totalTick: number, dtMin: number): ScenarioDriver {
  const { loadK, ambientC } = normalLoadAndAmbient(totalTick, dtMin);
  return {
    loadK,
    ambientC,
    coolingFailed: false,
    pdQPc: BASELINE_PD.qPc,
    pdRateHz: BASELINE_PD.rateHz,
    gasDeltaPpm: {
      H2: 0,
      CH4: 0,
      C2H6: 0,
      C2H4: 0,
      C2H2: 0,
      CO: 0,
      CO2: 0,
    },
  };
}

/**
 * Scenario 2 (`heatwave`, AT2):
 * High ambient (36..39 C) + high afternoon peak load (~1.20 pu) driving virtual
 * hot-spot above 120 C (warning) and F_AA > 1, then cooling down to ~0.60 pu
 * and 24 C so hot-spot and alerts recover; gases stay Status 1.
 *
 * Uses a repeating 144-tick (12-hour) heatwave pulse after initial 6-tick warmup
 * so AT2 demonstrates overload, warning, F_AA > 1, and full recovery cleanly.
 */
function stepHeatwave(scenarioTick: number): ScenarioDriver {
  const cycleTick = scenarioTick % 144;
  let loadK: number;
  let ambientC: number;

  if (cycleTick < 6) {
    // 30-min initial normal baseline
    loadK = 0.78;
    ambientC = 26;
  } else if (cycleTick < 30) {
    // 2-hour ramp into peak heatwave overload
    const u = (cycleTick - 6) / 24;
    loadK = 0.78 + u * 0.42; // -> 1.20
    ambientC = 26 + u * 12; // -> 38 C
  } else if (cycleTick < 54) {
    // 2-hour peak heatwave: theta_h_ult ~ 133 C (> 120 C warning, < 140 C emergency)
    loadK = 1.2;
    ambientC = 38;
  } else if (cycleTick < 84) {
    // 2.5-hour evening load shedding & cooling
    const u = (cycleTick - 54) / 30;
    loadK = 1.2 - u * 0.6; // -> 0.60
    ambientC = 38 - u * 14; // -> 24 C
  } else {
    // Recovery plateau (hot-spot drops well below 114 C hysteresis floor)
    loadK = 0.6;
    ambientC = 24;
  }

  return {
    loadK,
    ambientC,
    coolingFailed: false,
    pdQPc: BASELINE_PD.qPc,
    pdRateHz: BASELINE_PD.rateHz,
    gasDeltaPpm: zeroGasDelta(),
  };
}

/**
 * Scenario 3 (`thermal_fault`, AT3):
 * Developing thermal fault progressing Duval T1 -> T2 -> T3 and DGA Status 1 -> 2 -> 3:
 * - Tick 0: Status 1 boundary anchor (CH4 ~ 80, C2H4 ~ 12) so status starts at 1.
 * - Ticks 1..15: Stage 1 (T1, <300 C): CH4 elevated to ~105 ppm (> Table 1 = 90,
 *   <= Table 2 = 150) while C2H4 holds ~18 ppm and C2H2 = 0 -> Status 2
 *   (`dga.status.warning`) fires first, Duval = T1.
 * - Ticks 16..51: Stage 2 (T2, 300-700 C): C2H4 climbs 18 -> 75 ppm and CH4 105 -> 122 ppm
 *   -> rate/concentration trigger Status 3 (`dga.status.critical`), Duval moves T1 -> T2.
 * - Ticks 52..115+: Stage 3 (T3, >700 C): C2H4 climbs 75 -> 225 ppm (> Table 2 = 100),
 *   CH4 122 -> 136 ppm, minor C2H2 up to ~1.1 ppm (%C2H4 >= 55%, %C2H2 < 1%) -> Duval T3,
 *   triggering the health cap at 45 (without tripping the 2 ppm C2H2 cap of 25).
 */
function stepThermalFault(scenarioTick: number, totalTick: number, dtMin: number): ScenarioDriver {
  const { loadK, ambientC } = normalLoadAndAmbient(totalTick, dtMin, {
    baseLoad: 0.78,
    loadSwing: 0.08,
  });
  const delta = zeroGasDelta();

  if (scenarioTick === 0) {
    return {
      loadK,
      ambientC,
      coolingFailed: false,
      pdQPc: BASELINE_PD.qPc,
      pdRateHz: BASELINE_PD.rateHz,
      gasDeltaPpm: delta,
      gasFloorPpm: { H2: 25, CH4: 80, C2H6: 20, C2H4: 12, CO: 180, CO2: 1400 },
    };
  }

  if (scenarioTick === 1) {
    return {
      loadK,
      ambientC,
      coolingFailed: false,
      pdQPc: BASELINE_PD.qPc,
      pdRateHz: BASELINE_PD.rateHz,
      gasDeltaPpm: delta,
      gasFloorPpm: { H2: 30, CH4: 105, C2H6: 24, C2H4: 18, CO: 190, CO2: 1450 },
    };
  }

  if (scenarioTick < 16) {
    // Hold T1 plateau so Status 2 & dga.status.warning latch cleanly before Status 3 escalation.
    return {
      loadK,
      ambientC,
      coolingFailed: false,
      pdQPc: BASELINE_PD.qPc,
      pdRateHz: BASELINE_PD.rateHz,
      gasDeltaPpm: delta,
    };
  }

  if (scenarioTick < 52) {
    // Stage 2 (T2): C2H4 rises 18 -> 75.6 ppm over 36 ticks (+1.6/tick), CH4 +0.45/tick
    delta.H2 = 0.6;
    delta.CH4 = 0.45;
    delta.C2H6 = 0.35;
    delta.C2H4 = 1.6;
    delta.CO = 1.2;
    delta.CO2 = 5;
  } else if (scenarioTick < 112) {
    // Stage 3 (T3): C2H4 climbs 75.6 -> 231.6 ppm (+2.6/tick), CH4 +0.25/tick, trace C2H2
    delta.H2 = 0.9;
    delta.CH4 = 0.25;
    delta.C2H6 = 0.3;
    delta.C2H4 = 2.6;
    delta.C2H2 = 0.015; // reaches ~0.9 ppm (< 1.0 Table 1, %C2H2 < 0.5%)
    delta.CO = 1.5;
    delta.CO2 = 6;
  } else {
    // Ongoing slow T3 creep if run beyond 112 ticks
    delta.H2 = 0.2;
    delta.CH4 = 0.1;
    delta.C2H4 = 0.35;
    delta.CO = 0.5;
  }

  return {
    loadK,
    ambientC,
    coolingFailed: false,
    pdQPc: BASELINE_PD.qPc * 1.1,
    pdRateHz: BASELINE_PD.rateHz * 1.1,
    gasDeltaPpm: delta,
  };
}

/**
 * Scenario 4 (`arcing`, AT4):
 * Brief quiet baseline (ticks 0..5 = 30 min) to establish unit PD baseline (~35 pC),
 * followed by sudden high-energy arcing: sharp C2H2 + H2 surge, D2 Duval coordinates
 * (%C2H4 >= 23, %C2H2 >= 29), and sustained PD burst (> 2500 pC).
 */
function stepArcing(scenarioTick: number, totalTick: number, dtMin: number): ScenarioDriver {
  const { loadK, ambientC } = normalLoadAndAmbient(totalTick, dtMin, {
    baseLoad: 0.85,
    loadSwing: 0.05,
  });
  const delta = zeroGasDelta();

  if (scenarioTick < 6) {
    return {
      loadK,
      ambientC,
      coolingFailed: false,
      pdQPc: BASELINE_PD.qPc,
      pdRateHz: BASELINE_PD.rateHz,
      gasDeltaPpm: delta,
    };
  }

  if (scenarioTick < 24) {
    // Rapid arcing burst (18 ticks = 1.5 h): reaches H2 ~ 660, CH4 ~ 152, C2H4 ~ 147, C2H2 ~ 252
    // Duval: S = 551, %CH4 = 27.6%, %C2H4 = 26.7% (>=23), %C2H2 = 45.7% (>=29) -> D2
    delta.H2 = 36;
    delta.CH4 = 8;
    delta.C2H6 = 1.5;
    delta.C2H4 = 8;
    delta.C2H2 = 14;
    delta.CO = 12;
    delta.CO2 = 25;
  } else {
    // Residual post-arcing gassing
    delta.H2 = 2;
    delta.CH4 = 0.5;
    delta.C2H4 = 0.5;
    delta.C2H2 = 1;
    delta.CO = 1;
  }

  return {
    loadK,
    ambientC,
    coolingFailed: false,
    pdQPc: 3200 + Math.min(scenarioTick - 6, 20) * 100,
    pdRateHz: 260,
    gasDeltaPpm: delta,
  };
}

/**
 * Scenario 5 (`cooling_failure`, AT5):
 * Moderate-to-high rising load (0.72 -> 0.98 pu) at 25 C ambient with degraded
 * plant cooling starting at tick 6. Plant top-oil climbs ~15-20 K higher than the
 * twin's healthy-cooling model expects, firing `thermal.top_oil_residual.high`
 * while the virtual hot-spot rises and gases stay normal (no false gas alerts).
 */
function stepCoolingFailure(scenarioTick: number): ScenarioDriver {
  const hours = (scenarioTick * 5) / 60;
  // Gentle ramp from 0.72 up toward 0.98 so virtual hot-spot rises without hitting 120 C
  const loadK = clamp(0.72 + 0.26 * (1 - Math.exp(-hours / 2.5)), 0.7, 1.0);
  const ambientC = 25 + 1.5 * Math.sin((2 * Math.PI * hours) / 24);

  return {
    loadK,
    ambientC,
    coolingFailed: scenarioTick >= 6,
    pdQPc: BASELINE_PD.qPc,
    pdRateHz: BASELINE_PD.rateHz,
    gasDeltaPpm: zeroGasDelta(),
  };
}

export function evaluateScenario(
  scenario: ScenarioId,
  scenarioTick: number,
  totalTick: number,
  dtMin: number,
): ScenarioDriver {
  switch (scenario) {
    case 'normal':
      return stepNormal(totalTick, dtMin);
    case 'heatwave':
      return stepHeatwave(scenarioTick);
    case 'thermal_fault':
      return stepThermalFault(scenarioTick, totalTick, dtMin);
    case 'arcing':
      return stepArcing(scenarioTick, totalTick, dtMin);
    case 'cooling_failure':
      return stepCoolingFailure(scenarioTick);
  }
}

export function cloneBaselineGas(): Record<GasKey, number> {
  const copy = {} as Record<GasKey, number>;
  for (const key of GAS_KEYS) {
    copy[key] = BASELINE_GAS_PPM[key];
  }
  return copy;
}

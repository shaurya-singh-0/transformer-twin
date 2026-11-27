import {
  addMinutes,
  type AlertEvent,
  alertState,
  type AlertsQuery,
  type AssetConfig,
  clamp,
  type ExplainEntry,
  type GasKey,
  type HistoryPoint,
  type HistoryQuery,
  type MetricId,
  roundTo,
  type ScenarioId,
  type SimStatus,
  type Tick,
  type WhatIfResult,
  type WhatIfScenario,
} from '@twin/shared';
import {
  makeAlertEvent,
  makeAssetConfig,
  makeExplainEntry,
  makeReading,
  makeSimStatus,
  makeTwinOutput,
  MOCK_ASSET_ID,
  MOCK_TS,
} from '@twin/shared/mocks';
import type {
  SimFastForwardRequest,
  SimStepRequest,
  StreamCallbacks,
  TwinApiClient,
} from './types';

export interface MockApiOptions {
  initialScenario?: ScenarioId;
  autoTick?: boolean;
  ticksPerSecond?: number;
}

const DEMO_THERMAL = {
  R: 160 / 70,
  dthetaOrK: 50.5,
  dthetaHrK: 1.2 * 23,
  x: 0.8,
  y: 1.3,
  k11: 0.5,
  k21: 2.0,
  k22: 2.0,
  tauOMin: 150,
  tauWMin: 7,
  lNormalH: 180000,
};

function computeMockWhatIf(latestTick: Tick | undefined, scenario: WhatIfScenario): WhatIfResult {
  const { loadK, ambientC, durationMin } = scenario;
  const p = DEMO_THERMAL;
  const topOilRiseInf = (k: number) => p.dthetaOrK * ((1 + p.R * k ** 2) / (1 + p.R)) ** p.x;
  const gradInf = (k: number) => p.dthetaHrK * k ** p.y;
  const tupFaa = (hsC: number) => Math.exp(15000 / 383 - 15000 / (hsC + 273));

  let topOilC = latestTick?.output.thermal.topOilModelC ?? ambientC + topOilRiseInf(0.8);
  const startHs = latestTick?.output.thermal.hotSpotC ?? topOilC + gradInf(0.8);
  const initialGrad = Math.max(0, startHs - topOilC);
  let dthetaH1K = p.k21 * initialGrad;
  let dthetaH2K = (p.k21 - 1) * initialGrad;

  const stepMin = 5;
  const stepCount = Math.max(1, Math.ceil(durationMin / stepMin - 1e-9));
  const dt = durationMin / stepCount;

  const trace: WhatIfResult['trace'] = [
    {
      tMin: 0,
      topOilC: roundTo(topOilC, 2),
      hotSpotC: roundTo(topOilC + dthetaH1K - dthetaH2K, 2),
      faa: roundTo(tupFaa(topOilC + dthetaH1K - dthetaH2K), 3),
    },
  ];

  const fracOil = 1 - Math.exp(-dt / (p.k11 * p.tauOMin));
  const fracH1 = 1 - Math.exp(-dt / (p.k22 * p.tauWMin));
  const fracH2 = 1 - Math.exp(-(p.k22 * dt) / p.tauOMin);

  const oilInf = ambientC + topOilRiseInf(loadK);
  const gInf = gradInf(loadK);
  const h1Inf = p.k21 * gInf;
  const h2Inf = (p.k21 - 1) * gInf;

  let eqHours = ((latestTick?.output.aging.lolPct ?? 0) / 100) * p.lNormalH;

  for (let i = 1; i <= stepCount; i += 1) {
    topOilC = topOilC + (oilInf - topOilC) * fracOil;
    dthetaH1K = dthetaH1K + (h1Inf - dthetaH1K) * fracH1;
    dthetaH2K = dthetaH2K + (h2Inf - dthetaH2K) * fracH2;
    const hs = topOilC + dthetaH1K - dthetaH2K;
    const faa = tupFaa(hs);
    eqHours += (faa * dt) / 60;
    trace.push({
      tMin: i === stepCount ? durationMin : roundTo(i * dt, 2),
      topOilC: roundTo(topOilC, 2),
      hotSpotC: roundTo(hs, 2),
      faa: roundTo(faa, 3),
    });
  }

  const steadyTopOil = ambientC + topOilRiseInf(loadK);
  const steadyHotSpot = steadyTopOil + gradInf(loadK);
  const steadyFaa = tupFaa(steadyHotSpot);

  // Headroom: largest K <= 2.0 keeping steady-state hotSpot <= 120 °C (physics-spec.md 8)
  let headroomLoadK: number | null = null;
  const ultHotSpotAt = (k: number) => ambientC + topOilRiseInf(k) + gradInf(k);
  if (ultHotSpotAt(0) <= 120) {
    if (ultHotSpotAt(2.0) <= 120) {
      headroomLoadK = 2.0;
    } else {
      let lo = 0;
      let hi = 2.0;
      for (let i = 0; i < 40; i += 1) {
        const mid = (lo + hi) / 2;
        if (ultHotSpotAt(mid) <= 120) lo = mid;
        else hi = mid;
      }
      headroomLoadK = roundTo(lo, 3);
    }
  }

  const remainingEqH = Math.max(0, p.lNormalH - eqHours);
  const rulHoursAtRate = steadyFaa > 1e-9 ? roundTo(remainingEqH / steadyFaa, 1) : null;

  return {
    trace,
    steady: {
      topOilC: roundTo(steadyTopOil, 2),
      hotSpotC: roundTo(steadyHotSpot, 2),
      faa: roundTo(steadyFaa, 3),
    },
    headroomLoadK,
    rulHoursAtRate,
  };
}

function buildMockExplain(tick: Tick | undefined, metricId: MetricId): ExplainEntry {
  const out = tick?.output;
  const valOrUnavail = (v: number | string | null | undefined): number | string =>
    v === null || v === undefined ? 'unavailable' : v;

  if (metricId.startsWith('dga.gas.')) {
    const gas = metricId.slice('dga.gas.'.length) as GasKey;
    const g = out?.dga.perGas[gas];
    return makeExplainEntry({
      metricId,
      label: `${gas} dissolved gas`,
      value: valOrUnavail(g?.ppm),
      unit: 'ppm',
      formula:
        'Status 3 if ppm > Table 2 or (slope - z*SE) > Table 4; Status 2 if ppm > Table 1 or delta > Table 3; else Status 1',
      inputs: {
        ppm: valOrUnavail(g?.ppm),
        status: valOrUnavail(g?.status),
        ratePerYear: valOrUnavail(g?.ratePerYear),
      },
      sources: [
        { ref: 'physics-spec.md 4.1 (IEEE C57.104-2019) [S4]', tag: 'verified' },
        { ref: 'docs/adr/0007-dga-rate-adaptation.md', tag: 'ours' },
      ],
    });
  }

  if (metricId.startsWith('forecast.gasTimeToLimit.')) {
    const gas = metricId.slice('forecast.gasTimeToLimit.'.length) as GasKey;
    const ttl = out?.forecast?.gasTimeToLimit[gas] ?? null;
    const g = out?.dga.perGas[gas];
    return makeExplainEntry({
      metricId,
      label: `${gas} time to Table 2 limit`,
      value: valOrUnavail(ttl?.hoursToLimit),
      unit: 'h',
      formula:
        't = ((Limit_T2 - C_now) / ratePerYear) * 8760 when ratePerYear > 0 and C_now < Limit_T2',
      inputs: {
        ppm: valOrUnavail(g?.ppm),
        ratePerYear: valOrUnavail(g?.ratePerYear),
        limitPpm: valOrUnavail(ttl?.limitPpm),
      },
      thresholds: ttl ? { table2LimitPpm: ttl.limitPpm } : undefined,
      sources: [
        { ref: 'physics-spec.md section 8', tag: 'ours' },
        { ref: 'physics-spec.md 4.1 (IEEE C57.104-2019) [S4]', tag: 'verified' },
      ],
    });
  }

  const map: Partial<Record<MetricId, ExplainEntry>> = {
    'thermal.hotSpotC': makeExplainEntry({
      metricId,
      label: 'Virtual winding hot-spot temperature',
      value: valOrUnavail(out?.thermal.hotSpotC),
      unit: '°C',
      formula:
        'theta_h = theta_o + dtheta_h1 - dtheta_h2 (virtual sensing; never directly measured)',
      inputs: {
        topOilModelC: valOrUnavail(out?.thermal.topOilModelC),
        loadK: valOrUnavail(tick?.reading.loadK),
      },
      thresholds: { continuousTupC: 110, normalCyclicC: 120, longTermEmergencyC: 140 },
      sources: [
        { ref: 'physics-spec.md 2.1 (IEC 60076-7:2018) [S1]', tag: 'verified' },
        { ref: 'physics-spec.md 2.6 [S8]', tag: 'verified' },
      ],
    }),
    'thermal.topOilModelC': makeExplainEntry({
      metricId,
      label: 'Modelled top-oil temperature',
      value: valOrUnavail(out?.thermal.topOilModelC),
      unit: '°C',
      formula:
        'theta_o[n] = theta_o[n-1] + (theta_o_inf - theta_o[n-1]) * (1 - exp(-dt / (k11 * tau_o)))',
      inputs: {
        topOilModelC: valOrUnavail(out?.thermal.topOilModelC),
        ambientC: valOrUnavail(tick?.reading.ambientC),
      },
      thresholds: { normalCyclicC: 105, emergencyC: 115 },
      sources: [
        { ref: 'physics-spec.md 2.1 (IEC 60076-7:2018) [S1]', tag: 'verified' },
        { ref: 'docs/adr/0002-thermal-update-form.md', tag: 'ours' },
      ],
    }),
    'thermal.topOilResidualC': makeExplainEntry({
      metricId,
      label: 'Top-oil residual (measured minus modelled)',
      value: valOrUnavail(out?.thermal.topOilResidualC),
      unit: 'K',
      formula: 'residual = topOilMeasuredC - topOilModelC (null on sensor dropout)',
      inputs: {
        topOilMeasuredC: valOrUnavail(tick?.reading.topOilC),
        topOilModelC: valOrUnavail(out?.thermal.topOilModelC),
      },
      thresholds: { warningK: 8 },
      sources: [{ ref: 'docs/adr/0009-residual-alert-threshold.md', tag: 'ours' }],
    }),
    'aging.faa': makeExplainEntry({
      metricId,
      label: 'Insulation aging acceleration factor (F_AA)',
      value: valOrUnavail(out?.aging.faa),
      unit: 'pu',
      formula: 'TUP: exp(15000 / 383 - 15000 / (theta_h + 273))',
      inputs: { hotSpotC: valOrUnavail(out?.thermal.hotSpotC) },
      thresholds: { referenceRate: 1 },
      sources: [{ ref: 'physics-spec.md 3.2-3.3 [S10, S11, S12]', tag: 'verified' }],
    }),
    'aging.lolPct': makeExplainEntry({
      metricId,
      label: 'Cumulative loss of insulation life',
      value: valOrUnavail(out?.aging.lolPct),
      unit: '%',
      formula: 'LOL% = sum(F_AA * dt) / L_normal * 100',
      inputs: { faa: valOrUnavail(out?.aging.faa), lNormalH: 180000 },
      thresholds: { endOfLifePct: 100 },
      sources: [{ ref: 'physics-spec.md 3.2-3.3 [S10, S11, S12]', tag: 'verified' }],
    }),
    'aging.rulHours': makeExplainEntry({
      metricId,
      label: 'Thermal remaining useful life',
      value: valOrUnavail(out?.aging.rulHours),
      unit: 'h',
      formula: 'RUL = L_normal * (1 - LOL% / 100) / max(F_AA, eps)',
      inputs: { lolPct: valOrUnavail(out?.aging.lolPct), faa: valOrUnavail(out?.aging.faa) },
      sources: [
        { ref: 'physics-spec.md 3.3 [S12, S14]', tag: 'verified' },
        { ref: 'physics-spec.md section 8', tag: 'ours' },
      ],
    }),
    'dga.overallStatus': makeExplainEntry({
      metricId,
      label: 'Overall IEEE C57.104 DGA status',
      value: valOrUnavail(out?.dga.overallStatus),
      formula: 'Worst per-gas status across Tables 1-4 (Status 3 overrides blank cells)',
      inputs: {
        overallStatus: valOrUnavail(out?.dga.overallStatus),
        tdcgPpm: valOrUnavail(out?.dga.tdcg),
      },
      thresholds: { normal: 1, caution: 2, action: 3 },
      sources: [
        { ref: 'physics-spec.md 4.1 (IEEE C57.104-2019) [S4]', tag: 'verified' },
        { ref: 'docs/adr/0007-dga-rate-adaptation.md', tag: 'ours' },
      ],
    }),
    'dga.tdcg': makeExplainEntry({
      metricId,
      label: 'Total dissolved combustible gas (TDCG)',
      value: valOrUnavail(out?.dga.tdcg),
      unit: 'ppm',
      formula: 'TDCG = H2 + CH4 + C2H6 + C2H4 + C2H2 + CO (excludes CO2)',
      inputs: {
        H2: valOrUnavail(out?.dga.perGas.H2?.ppm),
        CH4: valOrUnavail(out?.dga.perGas.CH4?.ppm),
        C2H4: valOrUnavail(out?.dga.perGas.C2H4?.ppm),
        C2H2: valOrUnavail(out?.dga.perGas.C2H2?.ppm),
      },
      sources: [{ ref: 'physics-spec.md 4.2 [S5]', tag: 'verified' }],
    }),
    'dga.duval': makeExplainEntry({
      metricId,
      label: 'Duval Triangle 1 fault zone',
      value:
        out?.dga.duval !== null && out?.dga.duval !== undefined
          ? out.dga.duval
          : out?.dga.overallStatus === 1
            ? 'not applicable (DGA Status 1)'
            : 'unavailable',
      formula: '%X = 100 * X / (CH4 + C2H4 + C2H2); classified into PD, T1, T2, T3, D1, D2, DT',
      inputs: {
        CH4: valOrUnavail(out?.dga.perGas.CH4?.ppm),
        C2H4: valOrUnavail(out?.dga.perGas.C2H4?.ppm),
        C2H2: valOrUnavail(out?.dga.perGas.C2H2?.ppm),
      },
      sources: [{ ref: 'physics-spec.md 4.3 (Duval Triangle 1) [S22, S23, S24]', tag: 'verified' }],
    }),
    'dga.iec': makeExplainEntry({
      metricId,
      label: 'IEC 60599 gas ratio fault cases',
      value:
        out && out.dga.iecCases.length > 0
          ? out.dga.iecCases.join(', ')
          : out?.dga.overallStatus === 1
            ? 'not applicable (DGA Status 1)'
            : 'no match',
      formula: 'Ratio matching on C2H2/C2H4, CH4/H2, C2H4/C2H6 against IEC 60599 table',
      inputs: {
        H2: valOrUnavail(out?.dga.perGas.H2?.ppm),
        CH4: valOrUnavail(out?.dga.perGas.CH4?.ppm),
        C2H6: valOrUnavail(out?.dga.perGas.C2H6?.ppm),
        C2H4: valOrUnavail(out?.dga.perGas.C2H4?.ppm),
        C2H2: valOrUnavail(out?.dga.perGas.C2H2?.ppm),
      },
      sources: [{ ref: 'physics-spec.md 4.4 (IEC 60599 earlier ed.) [S25, S26]', tag: 'verified' }],
    }),
    'pd.qPc': makeExplainEntry({
      metricId,
      label: 'Partial discharge apparent charge',
      value: valOrUnavail(out?.pd.qPc),
      unit: 'pC',
      formula:
        'Measured apparent charge q (no fixed in-service pC alarm limit; tracked vs baseline)',
      inputs: {
        qPc: valOrUnavail(out?.pd.qPc),
        baselineRatio: valOrUnavail(out?.pd.baselineRatio),
      },
      sources: [{ ref: 'physics-spec.md 5.2 (no fixed in-service pC limit)', tag: 'ours' }],
    }),
    'pd.baselineRatio': makeExplainEntry({
      metricId,
      label: 'Partial discharge baseline ratio',
      value: valOrUnavail(out?.pd.baselineRatio),
      unit: 'x',
      formula: 'baselineRatio = qPc / unitBaselineQPc (quiet baseline frozen during bursts)',
      inputs: {
        qPc: valOrUnavail(out?.pd.qPc),
        baselineRatio: valOrUnavail(out?.pd.baselineRatio),
      },
      sources: [{ ref: 'physics-spec.md 5.2 (no fixed in-service pC limit)', tag: 'ours' }],
    }),
    'health.score': makeExplainEntry({
      metricId,
      label: 'Composite Health Index',
      value: valOrUnavail(out?.health.score),
      unit: '/ 100',
      formula: 'HI = min(cap ?? 100, 0.40*gas + 0.20*thermal + 0.20*life + 0.20*pd)',
      inputs: {
        gas: valOrUnavail(out?.health.sub.gas),
        thermal: valOrUnavail(out?.health.sub.thermal),
        life: valOrUnavail(out?.health.sub.life),
        pd: valOrUnavail(out?.health.sub.pd),
        cap: out?.health.cap ? out.health.cap.value : 'none',
      },
      thresholds: { very_good: 85, good: 70, fair: 50, poor: 30 },
      sources: [
        { ref: 'physics-spec.md 6.1 [S32]', tag: 'verified' },
        { ref: 'physics-spec.md 6.3 & ADR-8', tag: 'ours' },
      ],
    }),
    'health.cap': makeExplainEntry({
      metricId,
      label: 'Health index override cap',
      value: out?.health.cap ? out.health.cap.value : 'none',
      unit: '/ 100',
      formula:
        'Cap 25 on D2 + rising C2H2, hotSpot > 140 °C, or C2H2 >= limit; Cap 45 on T3/D1 > Status 2 or hotSpot > 120 °C',
      inputs: {
        hotSpotC: valOrUnavail(out?.thermal.hotSpotC),
        duval: valOrUnavail(out?.dga.duval),
        reason: out?.health.cap?.reason ?? 'none',
      },
      thresholds: { severeCap: 25, moderateCap: 45 },
      sources: [{ ref: 'physics-spec.md 6.3 & ADR-8', tag: 'ours' }],
    }),
    'forecast.healthTrend': makeExplainEntry({
      metricId,
      label: 'Health index trend projection ("if the trend continues")',
      value: valOrUnavail(out?.forecast?.healthTrend?.slopePerDay),
      unit: 'pts/day',
      formula: 'OLS linear regression of HI over trailing window ("if the trend continues")',
      inputs: {
        currentScore: valOrUnavail(out?.health.score),
        projectedIn24h: valOrUnavail(out?.forecast?.healthTrend?.projectedIn24h),
        projectedIn7d: valOrUnavail(out?.forecast?.healthTrend?.projectedIn7d),
      },
      sources: [{ ref: 'physics-spec.md section 8', tag: 'ours' }],
    }),
  };

  return (
    map[metricId] ??
    makeExplainEntry({
      metricId,
      label: metricId,
      value: valOrUnavail(out?.health.score),
      formula: 'Computed by @twin/twin-core from physics-spec.md',
      sources: [{ ref: 'physics-spec.md 6.3 & ADR-8', tag: 'ours' }],
    })
  );
}

function buildMockTick(stepIdx: number, scenario: ScenarioId, ts: string): Tick {
  const phase = (stepIdx * Math.PI) / 18;
  const loadK =
    scenario === 'heatwave'
      ? roundTo(clamp(1.12 + 0.14 * Math.sin(phase), 0.6, 1.32), 2)
      : roundTo(clamp(0.76 + 0.16 * Math.sin(phase), 0.45, 1.05), 2);
  const ambientC =
    scenario === 'heatwave'
      ? roundTo(36 + 3 * Math.sin(phase), 1)
      : roundTo(18 + 4 * Math.sin(phase), 1);

  const topOilModelC =
    scenario === 'heatwave'
      ? roundTo(84 + 7 * Math.sin(phase), 1)
      : roundTo(57 + 5 * Math.sin(phase), 1);
  const topOilResidualC =
    scenario === 'cooling_failure' && stepIdx >= 3 ? roundTo(9.2 + 0.4 * Math.sin(phase), 1) : 0.4;
  const topOilC = roundTo(topOilModelC + topOilResidualC, 1);

  const hotSpotC =
    scenario === 'heatwave'
      ? roundTo(123.5 + 4 * Math.sin(phase), 1)
      : roundTo(topOilModelC + 14 + 4 * loadK, 1);

  const faa =
    hotSpotC >= 120
      ? roundTo(2.4 + (hotSpotC - 120) * 0.25, 2)
      : roundTo(clamp(0.15 + Math.max(0, hotSpotC - 65) * 0.02, 0.08, 1.5), 2);

  const lolPct = roundTo(0.8 + stepIdx * 0.002 * faa, 3);
  const rulHours = Math.round(180000 * (1 - lolPct / 100));

  const isArcing = scenario === 'arcing' && stepIdx >= 2;
  const isThermalFault = scenario === 'thermal_fault' && stepIdx >= 2;

  const baseGases: Record<GasKey, { ppm: number; status: 1 | 2 | 3; ratePerYear: number }> = {
    H2: {
      ppm: isArcing ? roundTo(220 + stepIdx * 6, 1) : roundTo(14 + stepIdx * 0.15, 1),
      status: isArcing ? 3 : 1,
      ratePerYear: isArcing ? 3200 : 1.8,
    },
    CH4: {
      ppm: isThermalFault
        ? roundTo(80 + stepIdx * 1.8, 1)
        : isArcing
          ? roundTo(95 + (stepIdx % 12), 1)
          : roundTo(9 + stepIdx * 0.08, 1),
      status: isThermalFault ? 2 : isArcing ? 2 : 1,
      ratePerYear: isThermalFault ? 420 : 0.7,
    },
    C2H6: {
      ppm: isThermalFault ? roundTo(45 + stepIdx * 1.1, 1) : 7,
      status: 1,
      ratePerYear: isThermalFault ? 180 : 0.4,
    },
    C2H4: {
      ppm: isThermalFault
        ? roundTo(160 + stepIdx * 4.5, 1)
        : isArcing
          ? roundTo(110 + (stepIdx % 10), 1)
          : 4,
      status: isThermalFault ? 3 : isArcing ? 2 : 1,
      ratePerYear: isThermalFault ? 1400 : 0.3,
    },
    C2H2: {
      ppm: isArcing ? roundTo(42 + stepIdx * 1.4, 1) : 0,
      status: isArcing ? 3 : 1,
      ratePerYear: isArcing ? 950 : 0,
    },
    CO: { ppm: roundTo(155 + stepIdx * 0.3, 1), status: 1, ratePerYear: 12 },
    CO2: { ppm: roundTo(1210 + stepIdx * 1.2, 1), status: 1, ratePerYear: 55 },
  };

  const tdcg = roundTo(
    baseGases.H2.ppm +
      baseGases.CH4.ppm +
      baseGases.C2H6.ppm +
      baseGases.C2H4.ppm +
      baseGases.C2H2.ppm +
      baseGases.CO.ppm,
    1,
  );

  const gasSub = isArcing ? 18 : isThermalFault ? 42 : 95;
  const thermalSub = hotSpotC >= 120 ? 48 : scenario === 'cooling_failure' ? 68 : 90;
  const lifeSub = 93;
  const pdQPc = isArcing ? Math.round(3800 + stepIdx * 40) : Math.round(34 + 6 * Math.sin(phase));
  const pdBaselineRatio = roundTo(pdQPc / 35, 2);
  const pdSub = isArcing ? 18 : 90;

  let cap: { value: number; reason: string } | null = null;
  if (isArcing) {
    cap = { value: 25, reason: 'Acetylene at or above Table 2 limit / Duval D2 with rising C2H2' };
  } else if (isThermalFault || hotSpotC > 120) {
    cap = {
      value: 45,
      reason:
        hotSpotC > 120 ? 'Virtual hot-spot exceeded 120 °C limit' : 'Duval T3 with Status 3 gas',
    };
  }

  const weightedScore = roundTo(gasSub * 0.4 + thermalSub * 0.2 + lifeSub * 0.2 + pdSub * 0.2, 1);
  const score = cap ? Math.min(weightedScore, cap.value) : weightedScore;
  const band =
    score >= 85
      ? 'very_good'
      : score >= 70
        ? 'good'
        : score >= 50
          ? 'fair'
          : score >= 30
            ? 'poor'
            : 'very_poor';

  const reading = makeReading({
    ts,
    loadK,
    ambientC,
    topOilC,
    gas: {
      H2: baseGases.H2.ppm,
      CH4: baseGases.CH4.ppm,
      C2H6: baseGases.C2H6.ppm,
      C2H4: baseGases.C2H4.ppm,
      C2H2: baseGases.C2H2.ppm,
      CO: baseGases.CO.ppm,
      CO2: baseGases.CO2.ppm,
    },
    pd: { qPc: pdQPc, rateHz: isArcing ? 260 : 12 },
  });

  const output = makeTwinOutput({
    ts,
    thermal: { topOilModelC, hotSpotC, topOilResidualC },
    aging: { faa, lolPct, rulHours },
    dga: {
      overallStatus: isArcing || isThermalFault ? 3 : 1,
      perGas: baseGases,
      tdcg,
      duval: isArcing ? 'D2' : isThermalFault ? 'T3' : null,
      iecCases: isArcing ? ['D2'] : isThermalFault ? ['T3'] : [],
    },
    pd: { qPc: pdQPc, baselineRatio: pdBaselineRatio },
    health: {
      score,
      band,
      sub: { gas: gasSub, thermal: thermalSub, life: lifeSub, pd: pdSub },
      cap,
    },
    forecast: {
      rulHoursProjected: rulHours,
      projectedFaa: faa,
      gasTimeToLimit: isThermalFault
        ? {
            CH4: {
              limitPpm: 150,
              limitTable: 2,
              hoursToLimit: 420,
              lowHours: 340,
              highHours: 510,
            },
          }
        : {},
      healthTrend: {
        slopePerHour: isArcing ? -4.2 : -0.05,
        slopePerDay: isArcing ? -100.8 : -1.2,
        sampleCount: 12,
        projectedIn24h: roundTo(clamp(score + (isArcing ? -25 : -0.5), 0, 100), 1),
        projectedIn7d: roundTo(clamp(score + (isArcing ? -80 : -2), 0, 100), 1),
        label: 'if the trend continues',
      },
    },
    flags: [],
  });

  return { reading, output };
}

function projectMockAlertAsOf(alert: AlertEvent, atMs: number): AlertEvent | null {
  if (Date.parse(alert.raisedAt) > atMs) return null;
  const projected: AlertEvent = {
    ...alert,
    evidence: { ...alert.evidence },
  };
  if (projected.ackedAt !== undefined && Date.parse(projected.ackedAt) > atMs) {
    delete projected.ackedAt;
  }
  if (projected.clearedAt !== undefined && Date.parse(projected.clearedAt) > atMs) {
    delete projected.clearedAt;
  }
  return projected;
}

export function createMockApiClient(options: MockApiOptions = {}): TwinApiClient {
  let scenario: ScenarioId = options.initialScenario ?? 'normal';
  let seed = 1;
  let ticksPerSecond = options.ticksPerSecond ?? 1;
  let running = options.autoTick ?? true;
  let stepIdx = 0;
  let simTime = MOCK_TS;

  const assetConfig: AssetConfig = makeAssetConfig({
    name: 'Transformer TR-01 (mock simulated)',
  });

  const ticks: Tick[] = [];
  const alerts: AlertEvent[] = [];
  const subscribers = new Set<StreamCallbacks>();
  let timer: ReturnType<typeof setInterval> | null = null;

  function evaluateMockAlerts(tick: Tick): AlertEvent[] {
    const changed: AlertEvent[] = [];
    const { output } = tick;

    const upsertRule = (
      ruleId: string,
      active: boolean,
      level: AlertEvent['level'],
      message: string,
      evidence: AlertEvent['evidence'],
    ): void => {
      const openIdx = alerts.findIndex((a) => a.ruleId === ruleId && a.clearedAt === undefined);
      if (active && openIdx === -1) {
        const created = makeAlertEvent({
          id: `alr-${String(alerts.length + 1).padStart(4, '0')}`,
          ruleId,
          level,
          raisedAt: output.ts,
          message,
          evidence,
        });
        alerts.unshift(created);
        changed.push(created);
      } else if (!active && openIdx !== -1) {
        const existing = alerts[openIdx]!;
        const cleared: AlertEvent = { ...existing, clearedAt: output.ts };
        alerts[openIdx] = cleared;
        changed.push(cleared);
      }
    };

    upsertRule(
      'thermal.hotspot.warning',
      output.thermal.hotSpotC >= 120,
      'warning',
      'Virtual hot-spot exceeded 120 °C normal cyclic limit',
      {
        metric: 'thermal.hotSpotC',
        value: output.thermal.hotSpotC,
        threshold: 120,
        sourceRef: 'physics-spec.md 7.3',
      },
    );

    const c2h2 = output.dga.perGas.C2H2?.ppm ?? 0;
    upsertRule(
      'dga.c2h2.critical',
      c2h2 >= 2,
      'critical',
      'Acetylene (C2H2) above Status 3 limit — possible arcing',
      {
        metric: 'dga.gas.C2H2',
        value: c2h2,
        threshold: 2,
        sourceRef: 'physics-spec.md 4.1 & 7.3',
      },
    );

    const residual = output.thermal.topOilResidualC ?? 0;
    upsertRule(
      'thermal.residual.warning',
      Math.abs(residual) >= 8,
      'warning',
      'Measured vs modelled top-oil residual >= 8.0 K (possible cooling degradation)',
      {
        metric: 'thermal.topOilResidualC',
        value: residual,
        threshold: 8,
        sourceRef: 'docs/adr/0009-residual-alert-threshold.md',
      },
    );

    return changed;
  }

  function seedInitialTicks(): void {
    ticks.length = 0;
    alerts.length = 0;
    // Seed 96 ticks (8 simulated hours at 5-min steps) so History & Replay have a real window.
    for (let i = 0; i < 96; i += 1) {
      const ts = addMinutes(MOCK_TS, i * 5);
      stepIdx = i;
      simTime = ts;
      const tick = buildMockTick(i, scenario, ts);
      ticks.push(tick);
      evaluateMockAlerts(tick);
    }
  }

  seedInitialTicks();

  function getStatus(): SimStatus {
    return makeSimStatus({
      scenario,
      seed,
      ticksPerSecond,
      tickMinutes: 5,
      simTime,
      running,
    });
  }

  function advanceTicks(count: number): Tick[] {
    const emitted: Tick[] = [];
    for (let i = 0; i < count; i += 1) {
      stepIdx += 1;
      simTime = addMinutes(simTime, 5);
      const tick = buildMockTick(stepIdx, scenario, simTime);
      ticks.push(tick);
      if (ticks.length > 2500) ticks.shift();
      const alertChanges = evaluateMockAlerts(tick);
      emitted.push(tick);
      for (const sub of subscribers) {
        sub.onTick(tick);
        for (const alert of alertChanges) {
          sub.onAlert(alert);
        }
      }
    }
    return emitted;
  }

  function broadcastSim(): void {
    const s = getStatus();
    for (const sub of subscribers) sub.onSim(s);
  }

  function syncTimer(): void {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    if (running && subscribers.size > 0 && options.autoTick !== false) {
      const intervalMs = Math.max(40, Math.round(1000 / ticksPerSecond));
      timer = setInterval(() => {
        advanceTicks(1);
      }, intervalMs);
    }
  }

  function findTickAt(at?: string): Tick | undefined {
    if (ticks.length === 0) return undefined;
    if (at === undefined) return ticks[ticks.length - 1];
    const targetMs = Date.parse(at);
    let match: Tick | undefined;
    for (const t of ticks) {
      if (Date.parse(t.output.ts) <= targetMs) match = t;
    }
    return match;
  }

  return {
    mode: 'mock',
    baseUrl: 'mock://local',

    getHealth: async () => ({
      status: 'ok',
      service: 'mock-api',
      time: new Date().toISOString(),
    }),

    listAssets: async () => [{ assetId: MOCK_ASSET_ID, name: assetConfig.name }],

    getAsset: async () => assetConfig,

    getState: async (_assetId, at) => findTickAt(at) ?? null,

    getHistory: async (assetId, query: HistoryQuery) => {
      const fromMs = Date.parse(query.from);
      const toMs = Date.parse(query.to);
      const filtered = ticks.filter((t) => {
        const ms = Date.parse(t.output.ts);
        return ms >= fromMs && ms <= toMs;
      });
      const maxPts = Math.min(1000, Math.max(1, query.points ?? 500));
      const stride = filtered.length > maxPts ? Math.ceil(filtered.length / maxPts) : 1;
      const sampled =
        stride > 1
          ? filtered.filter((_, idx) => idx % stride === 0 || idx === filtered.length - 1)
          : filtered;

      const points: HistoryPoint[] = sampled.map((t) => ({
        ts: t.output.ts,
        loadK: t.reading.loadK,
        ambientC: t.reading.ambientC,
        topOilC: t.reading.topOilC,
        topOilModelC: t.output.thermal.topOilModelC,
        hotSpotC: t.output.thermal.hotSpotC,
        faa: t.output.aging.faa,
        lolPct: t.output.aging.lolPct,
        healthScore: t.output.health.score,
        dgaStatus: t.output.dga.overallStatus,
        gas: t.reading.gas,
        pdQPc: t.output.pd.qPc,
      }));
      return {
        assetId,
        from: query.from,
        to: query.to,
        points,
        alerts: alerts
          .filter((a) => {
            const ms = Date.parse(a.raisedAt);
            return ms >= fromMs && ms <= toMs;
          })
          .sort((a, b) => Date.parse(a.raisedAt) - Date.parse(b.raisedAt)),
      };
    },

    getAlerts: async (_assetId, query: AlertsQuery = {}) => {
      const atMs = query.at !== undefined ? Date.parse(query.at) : null;
      const results: AlertEvent[] = [];
      for (const a of alerts) {
        const projected = atMs === null ? a : projectMockAlertAsOf(a, atMs);
        if (!projected) continue;
        if (query.level && projected.level !== query.level) continue;
        if (query.state) {
          const st = alertState(projected);
          if (query.state === 'open') {
            if (st === 'cleared') continue;
          } else if (st !== query.state) {
            continue;
          }
        }
        results.push(projected);
      }
      return results;
    },

    ackAlert: async (alertId) => {
      const idx = alerts.findIndex((a) => a.id === alertId);
      if (idx === -1) throw new Error(`Alert ${alertId} not found`);
      const existing = alerts[idx]!;
      const updated: AlertEvent = {
        ...existing,
        ackedAt: existing.ackedAt ?? simTime,
      };
      alerts[idx] = updated;
      for (const sub of subscribers) sub.onAlert(updated);
      return { alert: updated };
    },

    runWhatIf: async (_assetId, whatIfScenario: WhatIfScenario) =>
      computeMockWhatIf(ticks[ticks.length - 1], whatIfScenario),

    getExplain: async (_assetId, metricId: MetricId, at): Promise<ExplainEntry> =>
      buildMockExplain(findTickAt(at), metricId),

    getSimStatus: async () => getStatus(),

    setSimScenario: async (req) => {
      scenario = req.scenario;
      if (req.seed !== undefined) seed = req.seed;
      advanceTicks(1);
      broadcastSim();
      return getStatus();
    },

    resetSim: async (req = {}) => {
      if (req.seed !== undefined) seed = req.seed;
      seedInitialTicks();
      broadcastSim();
      const latest = ticks[ticks.length - 1];
      if (latest) {
        for (const sub of subscribers) sub.onTick(latest);
      }
      return getStatus();
    },

    setSimSpeed: async (req) => {
      ticksPerSecond = req.ticksPerSecond;
      syncTimer();
      broadcastSim();
      return getStatus();
    },

    startSim: async () => {
      running = true;
      syncTimer();
      broadcastSim();
      return getStatus();
    },

    stopSim: async () => {
      running = false;
      syncTimer();
      broadcastSim();
      return getStatus();
    },

    stepSim: async (req: SimStepRequest = {}) => {
      const count = req.count ?? 1;
      const stepped = advanceTicks(count);
      return {
        readings: stepped.map((t) => t.reading),
        posted: req.post ?? true,
        status: getStatus(),
      };
    },

    fastForwardSim: async (req: SimFastForwardRequest) => {
      const stepped = advanceTicks(req.ticks);
      return {
        count: stepped.length,
        accepted: stepped.length,
        duplicates: 0,
        status: getStatus(),
      };
    },

    subscribeStream: (_assetId, callbacks) => {
      subscribers.add(callbacks);
      callbacks.onStateChange?.('live');
      callbacks.onSim(getStatus());
      syncTimer();
      return () => {
        subscribers.delete(callbacks);
        syncTimer();
        callbacks.onStateChange?.('offline');
      };
    },
  };
}

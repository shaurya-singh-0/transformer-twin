/**
 * "Explain this number" registry (build plan section 3, physics-spec.md every section).
 *
 * Maps every `MetricId` on `TwinOutput` to an `ExplainEntry` listing its human-readable
 * formula, inputs, thresholds, and sources tagged `verified` or `ours`.
 */
import {
  type ExplainEntry,
  GAS_KEYS,
  type GasKey,
  type MetricId,
  MetricIdSchema,
  NotFoundError,
  type TwinOutput,
} from '@twin/shared';

type ExplainSource = ExplainEntry['sources'][number];
type ExplainBuilder = (out: TwinOutput) => ExplainEntry;

const S_THERMAL = { ref: 'physics-spec.md 2.1 (IEC 60076-7:2018) [S1]', tag: 'verified' } as const;
const S_LIMITS = { ref: 'physics-spec.md 2.6 [S8]', tag: 'verified' } as const;
const S_AGING = { ref: 'physics-spec.md 3.2-3.3 [S10, S11, S12]', tag: 'verified' } as const;
const S_DGA_STATUS = {
  ref: 'physics-spec.md 4.1 (IEEE C57.104-2019) [S4]',
  tag: 'verified',
} as const;
const S_TDCG = { ref: 'physics-spec.md 4.2 [S5]', tag: 'verified' } as const;
const S_DUVAL = {
  ref: 'physics-spec.md 4.3 (Duval Triangle 1) [S22, S23, S24]',
  tag: 'verified',
} as const;
const S_IEC = {
  ref: 'physics-spec.md 4.4 (IEC 60599 earlier ed.) [S25, S26]',
  tag: 'verified',
} as const;
const S_PD = { ref: 'physics-spec.md 5.2 (no fixed in-service pC limit)', tag: 'ours' } as const;
const S_HEALTH_BANDS = { ref: 'physics-spec.md 6.1 [S32]', tag: 'verified' } as const;
const S_HEALTH_DESIGN = { ref: 'physics-spec.md 6.3 & ADR-8', tag: 'ours' } as const;
const S_ADR2 = { ref: 'docs/adr/0002-thermal-update-form.md', tag: 'ours' } as const;
const S_ADR7 = { ref: 'docs/adr/0007-dga-rate-adaptation.md', tag: 'ours' } as const;
const S_ADR9 = { ref: 'docs/adr/0009-residual-alert-threshold.md', tag: 'ours' } as const;
const S_FORECAST = { ref: 'physics-spec.md section 8', tag: 'ours' } as const;

function valOrUnavailable(value: number | string | null | undefined): number | string {
  return value === null || value === undefined ? 'unavailable' : value;
}

function makeGasExplain(gas: GasKey, out: TwinOutput): ExplainEntry {
  const entry = out.dga.perGas[gas];
  return {
    metricId: `dga.gas.${gas}`,
    label: `${gas} dissolved gas`,
    value: valOrUnavailable(entry?.ppm),
    unit: 'ppm',
    formula:
      'Status 3 if ppm > Table 2 or (slope - z*SE) > Table 4; Status 2 if ppm > Table 1 or delta > Table 3; else Status 1',
    inputs: {
      ppm: valOrUnavailable(entry?.ppm),
      status: valOrUnavailable(entry?.status),
      ratePerYear: valOrUnavailable(entry?.ratePerYear),
    },
    sources: [S_DGA_STATUS, S_ADR7],
  };
}

function makeGasTimeToLimitExplain(gas: GasKey, out: TwinOutput): ExplainEntry {
  const ttl = out.forecast?.gasTimeToLimit[gas] ?? null;
  const gasData = out.dga.perGas[gas];
  return {
    metricId: `forecast.gasTimeToLimit.${gas}`,
    label: `${gas} time to Table 2 limit`,
    value: valOrUnavailable(ttl?.hoursToLimit),
    unit: 'h',
    formula:
      't = ((Limit_T2 - C_now) / ratePerYear) * 8760 when ratePerYear > 0 and C_now < Limit_T2; band from rate +- 1*SE',
    inputs: {
      ppm: valOrUnavailable(gasData?.ppm),
      ratePerYear: valOrUnavailable(gasData?.ratePerYear),
      limitPpm: valOrUnavailable(ttl?.limitPpm),
      lowHours: valOrUnavailable(ttl?.lowHours),
      highHours: valOrUnavailable(ttl?.highHours),
    },
    thresholds: ttl ? { table2LimitPpm: ttl.limitPpm } : undefined,
    sources: [S_FORECAST, S_DGA_STATUS, S_ADR7],
  };
}

const CORE_BUILDERS: Record<
  Exclude<MetricId, `dga.gas.${GasKey}` | `forecast.gasTimeToLimit.${GasKey}`>,
  ExplainBuilder
> = {
  'thermal.topOilModelC': (out) => ({
    metricId: 'thermal.topOilModelC',
    label: 'Modelled top-oil temperature',
    value: out.thermal.topOilModelC,
    unit: '°C',
    formula:
      'theta_o[n] = theta_o[n-1] + (theta_o_inf - theta_o[n-1]) * (1 - exp(-dt / (k11 * tau_o)))',
    inputs: {
      topOilModelC: out.thermal.topOilModelC,
      hotSpotC: out.thermal.hotSpotC,
    },
    thresholds: { normalCyclicC: 105, emergencyC: 115 },
    sources: [S_THERMAL, S_LIMITS, S_ADR2],
  }),

  'thermal.hotSpotC': (out) => ({
    metricId: 'thermal.hotSpotC',
    label: 'Virtual winding hot-spot temperature',
    value: out.thermal.hotSpotC,
    unit: '°C',
    formula: 'theta_h = theta_o + dtheta_h1 - dtheta_h2 (virtual sensing; never directly measured)',
    inputs: {
      topOilModelC: out.thermal.topOilModelC,
      hotSpotC: out.thermal.hotSpotC,
    },
    thresholds: {
      continuousTupC: 110,
      normalCyclicC: 120,
      longTermEmergencyC: 140,
      shortTermEmergencyC: 160,
    },
    sources: [S_THERMAL, S_LIMITS],
  }),

  'thermal.topOilResidualC': (out) => ({
    metricId: 'thermal.topOilResidualC',
    label: 'Top-oil residual (measured minus modelled)',
    value: valOrUnavailable(out.thermal.topOilResidualC),
    unit: 'K',
    formula: 'residual = topOilMeasuredC - topOilModelC (null on sensor dropout)',
    inputs: {
      topOilModelC: out.thermal.topOilModelC,
      topOilResidualC: valOrUnavailable(out.thermal.topOilResidualC),
    },
    thresholds: { warningK: 8 },
    sources: [{ ref: 'physics-spec.md 2.1 & build plan 2.4', tag: 'ours' }, S_ADR9],
  }),

  'aging.faa': (out) => ({
    metricId: 'aging.faa',
    label: 'Insulation aging acceleration factor (F_AA)',
    value: out.aging.faa,
    formula: 'TUP: exp(15000/383 - 15000/(theta_h + 273)); NORMAL: 2^((theta_h - 98)/6)',
    inputs: {
      hotSpotC: out.thermal.hotSpotC,
      faa: out.aging.faa,
    },
    thresholds: { referenceRate: 1 },
    sources: [S_AGING, S_ADR2],
  }),

  'aging.lolPct': (out) => ({
    metricId: 'aging.lolPct',
    label: 'Cumulative loss of insulation life',
    value: out.aging.lolPct,
    unit: '%',
    formula: 'LOL% = (initialEqHours + sum(F_AA * dt)) / L_normal * 100 (sub-stepped <= 1 min)',
    inputs: {
      faa: out.aging.faa,
      lolPct: out.aging.lolPct,
    },
    thresholds: { endOfLifePct: 100 },
    sources: [S_AGING, S_ADR2],
  }),

  'aging.rulHours': (out) => ({
    metricId: 'aging.rulHours',
    label: 'Thermal remaining useful life',
    value: out.aging.rulHours,
    unit: 'h',
    formula: 'RUL[n] = max(0, L_normal * (1 - initialLOL/100) - sum(F_AA * dt))',
    inputs: {
      lolPct: out.aging.lolPct,
      rulHours: out.aging.rulHours,
    },
    sources: [S_AGING],
  }),

  'dga.overallStatus': (out) => ({
    metricId: 'dga.overallStatus',
    label: 'Overall IEEE C57.104 DGA status',
    value: valOrUnavailable(out.dga.overallStatus),
    formula: 'Worst per-gas status across Tables 1-4 (Status 3 overrides blank cells)',
    inputs: {
      overallStatus: valOrUnavailable(out.dga.overallStatus),
      tdcgPpm: valOrUnavailable(out.dga.tdcg),
    },
    thresholds: { normal: 1, caution: 2, action: 3 },
    sources: [S_DGA_STATUS, S_ADR7],
  }),

  'dga.tdcg': (out) => ({
    metricId: 'dga.tdcg',
    label: 'Total dissolved combustible gas (TDCG)',
    value: valOrUnavailable(out.dga.tdcg),
    unit: 'ppm',
    formula: 'TDCG = H2 + CH4 + C2H6 + C2H4 + C2H2 + CO (excludes CO2)',
    inputs: {
      H2: valOrUnavailable(out.dga.perGas.H2?.ppm),
      CH4: valOrUnavailable(out.dga.perGas.CH4?.ppm),
      C2H6: valOrUnavailable(out.dga.perGas.C2H6?.ppm),
      C2H4: valOrUnavailable(out.dga.perGas.C2H4?.ppm),
      C2H2: valOrUnavailable(out.dga.perGas.C2H2?.ppm),
      CO: valOrUnavailable(out.dga.perGas.CO?.ppm),
    },
    sources: [S_TDCG],
  }),

  'dga.duval': (out) => ({
    metricId: 'dga.duval',
    label: 'Duval Triangle 1 fault zone',
    value:
      out.dga.duval !== null
        ? out.dga.duval
        : out.dga.overallStatus === 1
          ? 'not applicable (DGA Status 1)'
          : 'unavailable',
    formula:
      '%X = 100 * X / (CH4 + C2H4 + C2H2); classified into PD, T1, T2, T3, D1, D2, DT when gases above normal',
    inputs: {
      CH4: valOrUnavailable(out.dga.perGas.CH4?.ppm),
      C2H4: valOrUnavailable(out.dga.perGas.C2H4?.ppm),
      C2H2: valOrUnavailable(out.dga.perGas.C2H2?.ppm),
      overallStatus: valOrUnavailable(out.dga.overallStatus),
    },
    sources: [S_DUVAL],
  }),

  'dga.iec': (out) => ({
    metricId: 'dga.iec',
    label: 'IEC 60599 gas ratio fault cases',
    value:
      out.dga.iecCases.length > 0
        ? out.dga.iecCases.join(', ')
        : out.dga.overallStatus === 1
          ? 'not applicable (DGA Status 1)'
          : 'no match',
    formula:
      'Ratio matching on C2H2/C2H4, CH4/H2, C2H4/C2H6 against IEC 60599 table (dual D1/D2 allowed)',
    inputs: {
      H2: valOrUnavailable(out.dga.perGas.H2?.ppm),
      CH4: valOrUnavailable(out.dga.perGas.CH4?.ppm),
      C2H6: valOrUnavailable(out.dga.perGas.C2H6?.ppm),
      C2H4: valOrUnavailable(out.dga.perGas.C2H4?.ppm),
      C2H2: valOrUnavailable(out.dga.perGas.C2H2?.ppm),
    },
    sources: [S_IEC],
  }),

  'pd.qPc': (out) => ({
    metricId: 'pd.qPc',
    label: 'Partial discharge apparent charge',
    value: valOrUnavailable(out.pd.qPc),
    unit: 'pC',
    formula:
      'Measured apparent charge q (no standardised in-service pC alarm limit; tracked against unit baseline)',
    inputs: {
      qPc: valOrUnavailable(out.pd.qPc),
      baselineRatio: valOrUnavailable(out.pd.baselineRatio),
    },
    sources: [S_PD],
  }),

  'pd.baselineRatio': (out) => ({
    metricId: 'pd.baselineRatio',
    label: 'Partial discharge baseline ratio',
    value: valOrUnavailable(out.pd.baselineRatio),
    unit: 'x',
    formula: 'baselineRatio = qPc / unitBaselineQPc (quiet-period baseline frozen during bursts)',
    inputs: {
      qPc: valOrUnavailable(out.pd.qPc),
      baselineRatio: valOrUnavailable(out.pd.baselineRatio),
    },
    sources: [S_PD],
  }),

  'health.score': (out) => ({
    metricId: 'health.score',
    label: 'Composite Health Index',
    value: out.health.score,
    unit: '/100',
    formula: 'HI = min(cap ?? 100, 0.40*gas + 0.20*thermal + 0.20*life + 0.20*pd)',
    inputs: {
      gas: out.health.sub.gas,
      thermal: out.health.sub.thermal,
      life: out.health.sub.life,
      pd: out.health.sub.pd,
      cap: out.health.cap ? out.health.cap.value : 'none',
      band: out.health.band,
    },
    thresholds: { very_good: 85, good: 70, fair: 50, poor: 30 },
    sources: [S_HEALTH_BANDS, S_HEALTH_DESIGN],
  }),

  'health.cap': (out) => ({
    metricId: 'health.cap',
    label: 'Health index override cap',
    value: out.health.cap ? out.health.cap.value : 'none',
    unit: '/100',
    formula:
      'Cap 25 for D2 + rising C2H2, hotSpot > 140 C, or C2H2 >= limit; Cap 45 for T3/D1 at Status 3 or hotSpot > 120 C',
    inputs: {
      hotSpotC: out.thermal.hotSpotC,
      duval: valOrUnavailable(out.dga.duval),
      dgaStatus: valOrUnavailable(out.dga.overallStatus),
      c2h2Ppm: valOrUnavailable(out.dga.perGas.C2H2?.ppm),
      reason: out.health.cap?.reason ?? 'none',
    },
    thresholds: { severeCap: 25, moderateCap: 45 },
    sources: [S_HEALTH_DESIGN, S_LIMITS],
  }),

  'health.sub.gas': (out) => ({
    metricId: 'health.sub.gas',
    label: 'Gas analysis health sub-score',
    value: out.health.sub.gas,
    unit: '/100',
    formula: 'Piecewise-linear in DGA status (1/2/3) and worst Table 1/Table 2 concentration ratio',
    inputs: {
      overallStatus: valOrUnavailable(out.dga.overallStatus),
      tdcg: valOrUnavailable(out.dga.tdcg),
    },
    thresholds: { status1Min: 80, status2Range: '45..65', status3Max: 35 },
    sources: [S_HEALTH_DESIGN, S_DGA_STATUS],
  }),

  'health.sub.thermal': (out) => ({
    metricId: 'health.sub.thermal',
    label: 'Thermal health sub-score',
    value: out.health.sub.thermal,
    unit: '/100',
    formula:
      'Piecewise-linear across IEC 60076-7 limits: (T_cont-40 -> 100, T_cont -> 85, 120 -> 55, 140 -> 25, 160 -> 0)',
    inputs: { hotSpotC: out.thermal.hotSpotC },
    thresholds: { continuousTupC: 110, normalCyclicC: 120, emergencyC: 140, shortTermC: 160 },
    sources: [S_HEALTH_DESIGN, S_LIMITS],
  }),

  'health.sub.life': (out) => ({
    metricId: 'health.sub.life',
    label: 'Insulation life health sub-score',
    value: out.health.sub.life,
    unit: '/100',
    formula:
      'Piecewise-linear in cumulative LOL%: (0% -> 100, 25% -> 85, 50% -> 65, 75% -> 40, 100% -> 0)',
    inputs: { lolPct: out.aging.lolPct, rulHours: out.aging.rulHours },
    thresholds: { endOfLifePct: 100 },
    sources: [S_HEALTH_DESIGN, S_AGING],
  }),

  'health.sub.pd': (out) => ({
    metricId: 'health.sub.pd',
    label: 'Partial discharge health sub-score',
    value: out.health.sub.pd,
    unit: '/100',
    formula:
      'Piecewise-linear in PD baselineRatio: (<=1.2 -> 100, 2 -> 80, 5 -> 50, 10 -> 20, >=20 -> 0)',
    inputs: {
      qPc: valOrUnavailable(out.pd.qPc),
      baselineRatio: valOrUnavailable(out.pd.baselineRatio),
    },
    sources: [S_HEALTH_DESIGN, S_PD],
  }),

  'forecast.rulHoursProjected': (out) => ({
    metricId: 'forecast.rulHoursProjected',
    label: 'Projected remaining life at equivalent aging rate',
    value: valOrUnavailable(out.forecast?.rulHoursProjected),
    unit: 'h',
    formula: 'L_rem = L_normal * (1 - LOL%/100) / F_EQA_proj (constant projected aging rate)',
    inputs: {
      lolPct: out.aging.lolPct,
      projectedFaa: valOrUnavailable(out.forecast?.projectedFaa),
    },
    sources: [S_FORECAST, S_AGING],
  }),

  'forecast.healthTrend': (out) => {
    const trend = out.forecast?.healthTrend ?? null;
    return {
      metricId: 'forecast.healthTrend',
      label: 'Health index trend projection ("if the trend continues")',
      value: valOrUnavailable(trend?.slopePerDay),
      unit: 'pts/day',
      formula:
        'OLS linear regression of Health Index over trailing window; projected 24 h and 7 d ("if the trend continues")',
      inputs: {
        currentScore: out.health.score,
        slopePerHour: valOrUnavailable(trend?.slopePerHour),
        projectedIn24h: valOrUnavailable(trend?.projectedIn24h),
        projectedIn7d: valOrUnavailable(trend?.projectedIn7d),
        sampleCount: valOrUnavailable(trend?.sampleCount),
        note: trend?.label ?? 'insufficient samples',
      },
      sources: [S_FORECAST],
    };
  },

  'forecast.gasTimeToLimit': (out) => {
    const ttlMap = out.forecast?.gasTimeToLimit ?? {};
    let soonestGas: GasKey | null = null;
    let soonestHours: number | null = null;
    const inputs: Record<string, number | string> = {};
    for (const gas of GAS_KEYS) {
      const item = ttlMap[gas];
      if (item !== null && item !== undefined) {
        inputs[`${gas}_hours`] = item.hoursToLimit;
        if (soonestHours === null || item.hoursToLimit < soonestHours) {
          soonestHours = item.hoursToLimit;
          soonestGas = gas;
        }
      }
    }
    if (soonestGas !== null) {
      inputs['soonestGas'] = soonestGas;
    }
    return {
      metricId: 'forecast.gasTimeToLimit',
      label: 'Soonest dissolved gas time to Table 2 limit',
      value: valOrUnavailable(soonestHours),
      unit: 'h',
      formula:
        'min over gases of (Limit_T2 - C_now) / ratePerYear * 8760 where ratePerYear > 0 and C_now < Limit_T2',
      inputs:
        Object.keys(inputs).length > 0 ? inputs : { status: 'no rising gas below Table 2 limit' },
      sources: [S_FORECAST, S_DGA_STATUS, S_ADR7],
    };
  },
};

/**
 * Generates an `ExplainEntry` for any valid `MetricId` on `TwinOutput`.
 * Throws `NotFoundError` when `metricId` is unknown.
 */
export function explain(out: TwinOutput, metricId: string): ExplainEntry {
  const parsed = MetricIdSchema.safeParse(metricId);
  if (!parsed.success) {
    throw new NotFoundError(`Unknown metricId "${metricId}"`, { metricId });
  }
  const id = parsed.data;
  if (id.startsWith('dga.gas.')) {
    const gas = id.slice('dga.gas.'.length) as GasKey;
    return makeGasExplain(gas, out);
  }
  if (id.startsWith('forecast.gasTimeToLimit.')) {
    const gas = id.slice('forecast.gasTimeToLimit.'.length) as GasKey;
    return makeGasTimeToLimitExplain(gas, out);
  }
  const builder = CORE_BUILDERS[id as keyof typeof CORE_BUILDERS];
  return builder(out);
}

/** Exposes the shared source references used by the explain registry for inspection/tests. */
export const EXPLAIN_SOURCES: readonly ExplainSource[] = [
  S_THERMAL,
  S_LIMITS,
  S_AGING,
  S_DGA_STATUS,
  S_TDCG,
  S_DUVAL,
  S_IEC,
  S_PD,
  S_HEALTH_BANDS,
  S_HEALTH_DESIGN,
  S_ADR2,
  S_ADR7,
  S_FORECAST,
];

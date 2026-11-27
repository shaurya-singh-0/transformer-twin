import {
  type AlertEvent,
  alertState,
  type DgaStatus,
  type HealthBand,
  type ScenarioId,
} from '@twin/shared';

export function formatNumber(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'Not available';
  }
  return value.toFixed(decimals);
}

export function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}

export function formatUtcClock(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${min}`;
}

export type Tone = 'good' | 'info' | 'warning' | 'critical' | 'neutral';

export const HEALTH_BAND_META: Record<HealthBand, { label: string; range: string; tone: Tone }> = {
  very_good: { label: 'Very Good', range: '85–100', tone: 'good' },
  good: { label: 'Good', range: '70–85', tone: 'good' },
  fair: { label: 'Fair', range: '50–70', tone: 'warning' },
  poor: { label: 'Poor', range: '30–50', tone: 'warning' },
  very_poor: { label: 'Very Poor', range: '0–30', tone: 'critical' },
};

export function getDgaStatusMeta(status: DgaStatus | null | undefined): {
  label: string;
  shortLabel: string;
  tone: Tone;
} {
  if (status === 1) return { label: 'Status 1 · Normal', shortLabel: 'S1 Normal', tone: 'good' };
  if (status === 2)
    return { label: 'Status 2 · Caution', shortLabel: 'S2 Caution', tone: 'warning' };
  if (status === 3)
    return { label: 'Status 3 · Action', shortLabel: 'S3 Action', tone: 'critical' };
  return { label: 'Not available', shortLabel: 'N/A', tone: 'neutral' };
}

export const SCENARIO_META: Record<ScenarioId, { label: string; badge: string; summary: string }> =
  {
    normal: {
      label: 'Normal operation',
      badge: 'AT1',
      summary: 'Daily load cycle, quiet PD, Status 1 gases',
    },
    heatwave: {
      label: 'Heatwave overload',
      badge: 'AT2',
      summary: 'High ambient + overload crossing 120 °C limit',
    },
    thermal_fault: {
      label: 'Developing thermal fault',
      badge: 'AT3',
      summary: 'Growing C2H4 & CH4 moving Duval T1 → T2 → T3',
    },
    arcing: {
      label: 'Arcing event',
      badge: 'AT4',
      summary: 'Sudden C2H2 + H2 surge, PD burst, health cap 25',
    },
    cooling_failure: {
      label: 'Cooling failure',
      badge: 'AT5',
      summary: 'Measured top-oil diverges from twin model (residual)',
    },
  };

export function findFlagTooltip(
  flags: readonly string[],
  prefixes: readonly string[],
  fallbackReason: string,
): string {
  const matched = flags.filter((f) => prefixes.some((p) => f.includes(p)));
  return matched.length > 0 ? `Not available (${matched.join(', ')})` : fallbackReason;
}

export interface AlarmHealthSummary {
  total: number;
  openCount: number;
  raisedCount: number;
  acknowledgedCount: number;
  clearedCount: number;
  last10MinCount: number;
  floodActive: boolean;
  staleCount: number;
  prioritySplit: {
    critical: number;
    warning: number;
    info: number;
  };
}

const TEN_MIN_MS = 10 * 60_000;
const TWENTY_FOUR_HOURS_MS = 24 * 3_600_000;

export function computeAlarmHealthSummary(
  alerts: readonly AlertEvent[],
  referenceIso: string | null | undefined,
): AlarmHealthSummary {
  const nowMs = referenceIso ? Date.parse(referenceIso) : Date.now();
  let openCount = 0;
  let raisedCount = 0;
  let acknowledgedCount = 0;
  let clearedCount = 0;
  let last10MinCount = 0;
  let staleCount = 0;
  let critical = 0;
  let warning = 0;
  let info = 0;

  for (const alert of alerts) {
    const st = alertState(alert);
    if (st === 'cleared') {
      clearedCount += 1;
    } else {
      openCount += 1;
      if (st === 'raised') raisedCount += 1;
      else acknowledgedCount += 1;
    }

    if (alert.level === 'critical') critical += 1;
    else if (alert.level === 'warning') warning += 1;
    else info += 1;

    const raisedMs = Date.parse(alert.raisedAt);
    if (!Number.isNaN(raisedMs) && !Number.isNaN(nowMs)) {
      const ageMs = nowMs - raisedMs;
      if (ageMs >= 0 && ageMs <= TEN_MIN_MS) {
        last10MinCount += 1;
      }
      if (st !== 'cleared' && ageMs > TWENTY_FOUR_HOURS_MS) {
        staleCount += 1;
      }
    }
  }

  return {
    total: alerts.length,
    openCount,
    raisedCount,
    acknowledgedCount,
    clearedCount,
    last10MinCount,
    // Spec 7.2 flood threshold: > 10 alarms in 10 minutes
    floodActive: last10MinCount > 10,
    staleCount,
    prioritySplit: { critical, warning, info },
  };
}

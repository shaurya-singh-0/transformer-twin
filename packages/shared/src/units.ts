/**
 * Unit and time helpers shared by all packages.
 *
 * These are conversions and conventions only. Physics constants and model
 * parameters live in `twin-core` config with sources (build plan principle 5).
 */

export const MINUTES_PER_HOUR = 60;
/** 365-day year. A convention for ppm/year conversion; tag: ours (see ADR-7). */
export const HOURS_PER_YEAR = 24 * 365;
export const MINUTES_PER_YEAR = HOURS_PER_YEAR * MINUTES_PER_HOUR;
const MS_PER_MINUTE = 60_000;

/**
 * Offset between Celsius and Kelvin (exact by definition of the kelvin).
 * The aging formulas in physics-spec.md use their own offsets (273 and 383), so
 * `twin-core/aging` must take those from config, not from this helper.
 */
export const KELVIN_OFFSET = 273.15;

export function celsiusToKelvin(celsius: number): number {
  return celsius + KELVIN_OFFSET;
}

export function kelvinToCelsius(kelvin: number): number {
  return kelvin - KELVIN_OFFSET;
}

export function minutesToHours(minutes: number): number {
  return minutes / MINUTES_PER_HOUR;
}

export function hoursToMinutes(hours: number): number {
  return hours * MINUTES_PER_HOUR;
}

/** Converts a change in ppm over `deltaMinutes` into ppm per year. */
export function ppmPerYear(deltaPpm: number, deltaMinutes: number): number {
  if (!(deltaMinutes > 0)) {
    throw new RangeError('deltaMinutes must be greater than 0');
  }
  return (deltaPpm / deltaMinutes) * MINUTES_PER_YEAR;
}

export function clamp(value: number, min: number, max: number): number {
  if (min > max) {
    throw new RangeError('min must not be greater than max');
  }
  return Math.min(Math.max(value, min), max);
}

export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/** Parses an ISO timestamp and returns it in canonical UTC form (`...Z`). */
export function normalizeTs(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    throw new RangeError(`Invalid ISO timestamp: ${iso}`);
  }
  return new Date(ms).toISOString();
}

/** Adds simulated minutes to an ISO timestamp. */
export function addMinutes(iso: string, minutes: number): string {
  return new Date(Date.parse(normalizeTs(iso)) + minutes * MS_PER_MINUTE).toISOString();
}

/** Minutes from `fromIso` to `toIso`. Negative when `toIso` is earlier. */
export function minutesBetween(fromIso: string, toIso: string): number {
  return (Date.parse(normalizeTs(toIso)) - Date.parse(normalizeTs(fromIso))) / MS_PER_MINUTE;
}

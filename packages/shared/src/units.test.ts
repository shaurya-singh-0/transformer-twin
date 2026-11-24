import { describe, expect, it } from 'vitest';
import {
  addMinutes,
  celsiusToKelvin,
  clamp,
  hoursToMinutes,
  kelvinToCelsius,
  MINUTES_PER_YEAR,
  minutesBetween,
  minutesToHours,
  normalizeTs,
  ppmPerYear,
  roundTo,
} from './units';

describe('temperature', () => {
  it('converts between Celsius and Kelvin', () => {
    expect(celsiusToKelvin(0)).toBe(273.15);
    expect(kelvinToCelsius(373.15)).toBeCloseTo(100, 10);
    expect(kelvinToCelsius(celsiusToKelvin(98.1))).toBeCloseTo(98.1, 10);
  });
});

describe('time and rates', () => {
  it('converts minutes and hours', () => {
    expect(minutesToHours(90)).toBe(1.5);
    expect(hoursToMinutes(1.5)).toBe(90);
  });

  it('uses a 365-day year', () => {
    expect(MINUTES_PER_YEAR).toBe(365 * 24 * 60);
  });

  it('converts a ppm change to ppm per year', () => {
    // 1 ppm in one day is 365 ppm per year.
    expect(ppmPerYear(1, 24 * 60)).toBeCloseTo(365, 10);
    expect(ppmPerYear(0, 60)).toBe(0);
    expect(ppmPerYear(-2, 24 * 60)).toBeCloseTo(-730, 10);
  });

  it('rejects a zero or negative interval', () => {
    expect(() => ppmPerYear(1, 0)).toThrow(RangeError);
    expect(() => ppmPerYear(1, -5)).toThrow(RangeError);
    expect(() => ppmPerYear(1, Number.NaN)).toThrow(RangeError);
  });
});

describe('numbers', () => {
  it('clamps', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
    expect(() => clamp(1, 10, 0)).toThrow(RangeError);
  });

  it('rounds to a number of decimals', () => {
    expect(roundTo(98.1234, 3)).toBe(98.123);
    expect(roundTo(2.5, 0)).toBe(3);
    expect(roundTo(-1.005, 1)).toBe(-1);
  });
});

describe('timestamps', () => {
  it('normalises to UTC', () => {
    expect(normalizeTs('2026-01-15T17:30:00+05:30')).toBe('2026-01-15T12:00:00.000Z');
    expect(normalizeTs('2026-01-15T12:00:00Z')).toBe('2026-01-15T12:00:00.000Z');
  });

  it('throws on an invalid timestamp', () => {
    expect(() => normalizeTs('nope')).toThrow(RangeError);
  });

  it('adds simulated minutes, including across a day boundary', () => {
    expect(addMinutes('2026-01-15T12:00:00Z', 5)).toBe('2026-01-15T12:05:00.000Z');
    expect(addMinutes('2026-01-15T23:58:00Z', 5)).toBe('2026-01-16T00:03:00.000Z');
    expect(addMinutes('2026-01-15T12:00:00Z', -60)).toBe('2026-01-15T11:00:00.000Z');
  });

  it('measures the minutes between two timestamps', () => {
    expect(minutesBetween('2026-01-15T12:00:00Z', '2026-01-15T12:05:00Z')).toBe(5);
    expect(minutesBetween('2026-01-15T12:05:00Z', '2026-01-15T12:00:00Z')).toBe(-5);
    expect(minutesBetween('2026-01-15T12:00:00Z', '2026-01-15T17:30:00+05:30')).toBe(0);
  });
});

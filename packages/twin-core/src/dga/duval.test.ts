import { ValidationError } from '@twin/shared';
import { describe, expect, it } from 'vitest';
import { classifyDuvalTriangle1, classifyDuvalZone, duvalPercentages } from './duval';

describe('Duval Triangle 1 (spec 4.3 & 9.3)', () => {
  it('passes all published spec 9.3 test vectors', () => {
    // Percent inputs: (C2H2, CH4, C2H4)
    expect(classifyDuvalZone({ c2h2Pct: 7, ch4Pct: 20, c2h4Pct: 73 })).toBe('T3');
    expect(classifyDuvalZone({ c2h2Pct: 10, ch4Pct: 30, c2h4Pct: 60 })).toBe('T3');
    expect(classifyDuvalZone({ c2h2Pct: 36, ch4Pct: 32, c2h4Pct: 32 })).toBe('D2');

    // ppm inputs from spec 9.3
    expect(classifyDuvalTriangle1(25, 15, 10)?.zone).toBe('D2');
    expect(classifyDuvalTriangle1(80, 90, 25)?.zone).toBe('DT');
    expect(classifyDuvalTriangle1(204, 17, 0)?.zone).toBe('T1');
  });

  it('classifies every zone boundary correctly including PD before T1', () => {
    expect(classifyDuvalZone({ ch4Pct: 98, c2h4Pct: 1.5, c2h2Pct: 0.5 })).toBe('PD');
    expect(classifyDuvalZone({ ch4Pct: 97.9, c2h4Pct: 1.6, c2h2Pct: 0.5 })).toBe('T1');
    expect(classifyDuvalZone({ ch4Pct: 70, c2h4Pct: 20, c2h2Pct: 10 })).toBe('DT');
    expect(classifyDuvalZone({ ch4Pct: 77, c2h4Pct: 20, c2h2Pct: 3 })).toBe('T2');
    expect(classifyDuvalZone({ ch4Pct: 48, c2h4Pct: 50, c2h2Pct: 2 })).toBe('T3');
    expect(classifyDuvalZone({ ch4Pct: 60, c2h4Pct: 20, c2h2Pct: 20 })).toBe('D1');
    expect(classifyDuvalZone({ ch4Pct: 55, c2h4Pct: 23, c2h2Pct: 22 })).toBe('D2');
    expect(classifyDuvalZone({ ch4Pct: 25, c2h4Pct: 45, c2h2Pct: 30 })).toBe('D2');
    expect(classifyDuvalZone({ ch4Pct: 40, c2h4Pct: 45, c2h2Pct: 15 })).toBe('DT');
  });

  it('returns null when gases are missing or sum to zero', () => {
    expect(duvalPercentages(0, 0, 0)).toBeNull();
    expect(duvalPercentages(null, 10, 5)).toBeNull();
    expect(duvalPercentages(10, undefined, 5)).toBeNull();
    expect(classifyDuvalTriangle1(0, 0, 0)).toBeNull();
  });

  it('rejects negative or non-finite inputs', () => {
    expect(() => classifyDuvalTriangle1(-1, 10, 5)).toThrow(ValidationError);
    expect(() => duvalPercentages(10, Number.NaN, 5)).toThrow(ValidationError);
    expect(() => classifyDuvalZone({ ch4Pct: -1, c2h4Pct: 50, c2h2Pct: 51 })).toThrow(
      ValidationError,
    );
  });

  it('computes exact percentages summing to 100', () => {
    const res = classifyDuvalTriangle1(25, 15, 10);
    expect(res).not.toBeNull();
    expect(res!.totalPpm).toBe(50);
    expect(res!.percentages.ch4Pct).toBeCloseTo(50, 10);
    expect(res!.percentages.c2h4Pct).toBeCloseTo(30, 10);
    expect(res!.percentages.c2h2Pct).toBeCloseTo(20, 10);
  });
});

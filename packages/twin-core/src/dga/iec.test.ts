import { makeArcingReading } from '@twin/shared/mocks';
import { describe, expect, it } from 'vitest';
import { classifyIec60599, computeIecRatios } from './iec';

describe('IEC 60599 ratio classifier (spec 4.4)', () => {
  it('classifies each of the six single cases', () => {
    // PD: C2H2/C2H4 NS, CH4/H2 < 0.1, C2H4/C2H6 < 0.2
    expect(classifyIec60599({ H2: 200, CH4: 10, C2H6: 100, C2H4: 10, C2H2: 0 }).cases).toEqual([
      'PD',
    ]);

    // D1 only: C2H2/C2H4 > 1, CH4/H2 in [0.1, 0.5], C2H4/C2H6 in (1, 2]
    expect(classifyIec60599({ H2: 100, CH4: 20, C2H6: 10, C2H4: 15, C2H2: 30 }).cases).toEqual([
      'D1',
    ]);

    // D2 only: C2H2/C2H4 in [0.6, 1], CH4/H2 in [0.1, 1], C2H4/C2H6 > 2
    expect(classifyIec60599({ H2: 100, CH4: 80, C2H6: 10, C2H4: 30, C2H2: 25 }).cases).toEqual([
      'D2',
    ]);

    // T1: C2H2/C2H4 NS, CH4/H2 > 1, C2H4/C2H6 < 1
    expect(classifyIec60599({ H2: 20, CH4: 60, C2H6: 40, C2H4: 20, C2H2: 0 }).cases).toEqual([
      'T1',
    ]);

    // T2: C2H2/C2H4 < 0.1, CH4/H2 > 1, C2H4/C2H6 in [1, 4]
    expect(classifyIec60599({ H2: 20, CH4: 80, C2H6: 20, C2H4: 60, C2H2: 2 }).cases).toEqual([
      'T2',
    ]);

    // T3: C2H2/C2H4 < 0.2, CH4/H2 > 1, C2H4/C2H6 > 4
    expect(classifyIec60599({ H2: 20, CH4: 80, C2H6: 10, C2H4: 60, C2H2: 5 }).cases).toEqual([
      'T3',
    ]);
  });

  it('reports both D1 and D2 in the dual-overlap region (spec 4.4)', () => {
    // C2H2/C2H4 = 1.5 in (1, 2.5], CH4/H2 = 0.25 in [0.1, 0.5], C2H4/C2H6 = 3 > 2
    const res = classifyIec60599({ H2: 200, CH4: 50, C2H6: 20, C2H4: 60, C2H2: 90 });
    expect(res.cases).toEqual(['D1', 'D2']);

    // Also verify shared arcing mock reading lands in D1 + D2
    expect(classifyIec60599(makeArcingReading().gas).cases).toEqual(['D1', 'D2']);
  });

  it('handles zero denominators and missing gases safely without NaN or Infinity', () => {
    const ratios = computeIecRatios({ H2: 0, CH4: 10, C2H6: 0, C2H4: 0, C2H2: 0, CO: 0, CO2: 500 });
    expect(ratios).toEqual({
      c2h2ToC2h4: null,
      ch4ToH2: null,
      c2h4ToC2h6: null,
      co2ToCo: null,
    });
    expect(classifyIec60599({ H2: 0, CH4: 10, C2H6: 0, C2H4: 0, C2H2: 0 }).cases).toEqual([]);

    // PD still evaluates even when C2H2=0 and C2H4=0 because C2H2/C2H4 is NS for PD
    expect(classifyIec60599({ H2: 100, CH4: 5, C2H6: 50, C2H4: 0, C2H2: 0 }).cases).toEqual(['PD']);

    const withCo = computeIecRatios({
      H2: 50,
      CH4: 100,
      C2H6: 10,
      C2H4: 50,
      C2H2: 1,
      CO: 200,
      CO2: 1000,
    });
    expect(withCo.co2ToCo).toBeCloseTo(5, 10);
  });
});

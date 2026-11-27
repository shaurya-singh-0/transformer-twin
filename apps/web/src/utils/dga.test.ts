import { makeAssetConfig } from '@twin/shared/mocks';
import { describe, expect, it } from 'vitest';
import {
  classifyDuvalZone,
  computeIecRatios,
  DUVAL_ZONE_DEFS,
  duvalPercentages,
  duvalTernaryToPoint,
  getGasThresholds,
  type Point2D,
} from './dga';

function pointInPolygon(pt: Point2D, polygon: readonly Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const xi = polygon[i]!.x;
    const yi = polygon[i]!.y;
    const xj = polygon[j]!.x;
    const yj = polygon[j]!.y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

describe('Duval Triangle 1 geometry & spec 9.3 vectors', () => {
  it('classifies all spec 9.3 test vectors and plots inside matching SVG zone polygon', () => {
    const vectors: Array<{
      ch4: number;
      c2h4: number;
      c2h2: number;
      isPct: boolean;
      expected: 'PD' | 'T1' | 'T2' | 'T3' | 'D1' | 'D2' | 'DT';
    }> = [
      { c2h2: 7, ch4: 20, c2h4: 73, isPct: true, expected: 'T3' },
      { c2h2: 10, ch4: 30, c2h4: 60, isPct: true, expected: 'T3' },
      { c2h2: 36, ch4: 32, c2h4: 32, isPct: true, expected: 'D2' },
      { ch4: 25, c2h4: 15, c2h2: 10, isPct: false, expected: 'D2' },
      { ch4: 80, c2h4: 90, c2h2: 25, isPct: false, expected: 'DT' },
      { ch4: 204, c2h4: 17, c2h2: 0, isPct: false, expected: 'T1' },
      { ch4: 98.5, c2h4: 1.0, c2h2: 0.5, isPct: true, expected: 'PD' },
      { ch4: 60, c2h4: 35, c2h2: 5, isPct: true, expected: 'DT' },
      { ch4: 65, c2h4: 32, c2h2: 3, isPct: true, expected: 'T2' },
      { ch4: 60, c2h4: 15, c2h2: 25, isPct: true, expected: 'D1' },
    ];

    for (const v of vectors) {
      const pct = v.isPct
        ? { ch4Pct: v.ch4, c2h4Pct: v.c2h4, c2h2Pct: v.c2h2 }
        : duvalPercentages(v.ch4, v.c2h4, v.c2h2)!;

      expect(classifyDuvalZone(pct)).toBe(v.expected);

      const svgPt = duvalTernaryToPoint(pct.ch4Pct, pct.c2h4Pct, pct.c2h2Pct, 320, 70, 38);
      const zoneDef = DUVAL_ZONE_DEFS.find((z) => z.zone === v.expected)!;
      const poly = zoneDef.polygon.map(([a, b, c]) => duvalTernaryToPoint(a, b, c, 320, 70, 38));
      expect(pointInPolygon(svgPt, poly)).toBe(true);
    }
  });

  it('returns null when gases are missing or sum to zero', () => {
    expect(duvalPercentages(0, 0, 0)).toBeNull();
    expect(duvalPercentages(null, 10, 5)).toBeNull();
  });

  it('computes IEC 60599 ratios and preserves null when denominator is zero or missing', () => {
    const r = computeIecRatios({
      H2: 100,
      CH4: 20,
      C2H6: 10,
      C2H4: 50,
      C2H2: 100,
      CO: 0,
      CO2: 500,
    });
    expect(r.c2h2ToC2h4).toBeCloseTo(2.0, 6);
    expect(r.ch4ToH2).toBeCloseTo(0.2, 6);
    expect(r.c2h4ToC2h6).toBeCloseTo(5.0, 6);
    expect(r.co2ToCo).toBeNull();
  });

  it('preserves blank threshold cells from AssetConfig as null (build plan §6)', () => {
    const cfg = makeAssetConfig({
      params: {
        'dga.table2.C2H4': { value: null, source: 'blank in spec', tag: 'verified' },
      },
    });
    const thresholds = getGasThresholds(cfg, 'C2H4');
    expect(thresholds.table2Ppm).toBeNull();
  });
});

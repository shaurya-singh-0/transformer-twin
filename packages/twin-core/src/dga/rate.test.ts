import { MINUTES_PER_YEAR } from '@twin/shared';
import { describe, expect, it } from 'vitest';
import { regressGasRate } from './rate';

describe('DGA rate regression (ADR-7, spec 4.2 & 8)', () => {
  it('returns null when fewer than minSamples or zero time span', () => {
    expect(regressGasRate([], 3)).toBeNull();
    expect(regressGasRate([{ elapsedMin: 0, ppm: 10 }], 3)).toBeNull();
    expect(
      regressGasRate(
        [
          { elapsedMin: 0, ppm: 10 },
          { elapsedMin: 60, ppm: 12 },
        ],
        3,
      ),
    ).toBeNull();
    expect(
      regressGasRate(
        [
          { elapsedMin: 10, ppm: 10 },
          { elapsedMin: 10, ppm: 12 },
          { elapsedMin: 10, ppm: 14 },
        ],
        3,
      ),
    ).toBeNull();
  });

  it('computes exact slope in ppm/year with zero SE on collinear points', () => {
    // 100 ppm/year over 3 quarterly samples
    const q = MINUTES_PER_YEAR / 4;
    const reg = regressGasRate(
      [
        { elapsedMin: 0, ppm: 10 },
        { elapsedMin: q, ppm: 35 },
        { elapsedMin: 2 * q, ppm: 60 },
        { elapsedMin: 3 * q, ppm: 85 },
      ],
      3,
    );
    expect(reg).not.toBeNull();
    expect(reg!.slopePerYear).toBeCloseTo(100, 8);
    expect(reg!.slopeSePerYear).toBeCloseTo(0, 8);
    expect(reg!.residualStdError).toBeCloseTo(0, 8);
    expect(reg!.sampleCount).toBe(4);
    expect(reg!.spanMinutes).toBeCloseTo(3 * q, 8);
  });

  it('computes negative slopes and positive standard error on noisy samples', () => {
    const day = 24 * 60;
    const reg = regressGasRate(
      [
        { elapsedMin: 0, ppm: 20 },
        { elapsedMin: day, ppm: 17 },
        { elapsedMin: 2 * day, ppm: 18 },
        { elapsedMin: 3 * day, ppm: 14 },
      ],
      3,
    );
    expect(reg).not.toBeNull();
    expect(reg!.slopePerYear).toBeLessThan(0);
    expect(reg!.slopeSePerYear).toBeGreaterThan(0);
    expect(reg!.residualStdError).toBeGreaterThan(0);
  });
});

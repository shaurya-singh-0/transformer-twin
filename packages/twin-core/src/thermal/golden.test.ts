/**
 * Golden test, physics-spec.md 9.1: the published Alliander power-transformer example [S7].
 *
 * Parameters are spec 2.4 with the ambient surcharge set to 10 K; initial temperatures
 * are ambient + surcharge = 30 C; ambient is 20 C; K = load / 1600 A; load is
 * `500 + 500*sin(i * 900 * 2*pi / 43200)` A in 15-minute steps.
 */
import { describe, expect, it } from 'vitest';
import { createDemoAssetConfig, requireResolved, verified, withParam } from '../config';
import { hotSpotC, stepThermal, type ThermalState } from './model';
import { resolveThermalParams } from './params';

const PUBLISHED = [
  { step: 0, topOil: 30.0, hotSpot: 30.0 },
  { step: 1, topOil: 34.320281, hotSpot: 42.410763 },
  { step: 2, topOil: 38.040463, hotSpot: 49.499406 },
  { step: 3, topOil: 41.279628, hotSpot: 54.502872 },
  { step: 4, topOil: 44.129399, hotSpot: 58.550306 },
] as const;

const RATED_CURRENT_A = 1600;
const STEP_MIN = 15;
const AMBIENT_C = 20;

function goldenParams() {
  const cfg = withParam(
    createDemoAssetConfig(),
    'thermal.ambientSurchargeK',
    verified(10, 'physics-spec.md 9.1: golden test uses a 10 K surcharge [S7]', 'K'),
  );
  return requireResolved(resolveThermalParams(cfg), 'thermal model');
}

function loadAt(i: number): number {
  return 500 + 500 * Math.sin((i * 900 * 2 * Math.PI) / 43200);
}

describe('golden thermal test (spec 9.1)', () => {
  it('reproduces the first five published steps to three decimals', () => {
    const p = goldenParams();
    let state: ThermalState = { topOilC: 30, dthetaH1K: 0, dthetaH2K: 0 };
    expect(hotSpotC(state)).toBe(30);

    for (const row of PUBLISHED.slice(1)) {
      state = stepThermal(
        p,
        state,
        { loadK: loadAt(row.step) / RATED_CURRENT_A, ambientC: AMBIENT_C },
        STEP_MIN,
      );
      // toBeCloseTo(x, 3) requires |difference| < 0.0005.
      expect(state.topOilC, `top-oil at step ${row.step}`).toBeCloseTo(row.topOil, 3);
      expect(hotSpotC(state), `hot-spot at step ${row.step}`).toBeCloseTo(row.hotSpot, 3);
    }
  });

  it('uses R = 160/70 from the two loss parameters', () => {
    expect(goldenParams().R).toBeCloseTo(2.285714, 6);
  });
});

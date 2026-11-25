import { describe, expect, it } from 'vitest';
import { agingFactor, lolPct, rulHours, stepAging } from './aging/model';
import { demoDynamicsParams } from './testing';
import { hotSpotC, steadyState, stepThermal } from './thermal/model';
import { advance, initialDynamicsState, substepPlan } from './thermal-aging';

const p = demoDynamicsParams();

describe('sub-stepping plan (ADR-2)', () => {
  it('uses at most 1 minute per sub-step', () => {
    expect(substepPlan(5, 1)).toEqual({ count: 5, lengthMin: 1 });
    expect(substepPlan(15, 1)).toEqual({ count: 15, lengthMin: 1 });
    expect(substepPlan(1, 1)).toEqual({ count: 1, lengthMin: 1 });
  });

  it('splits an awkward step evenly and never exceeds the maximum', () => {
    const plan = substepPlan(2.5, 1);
    expect(plan.count).toBe(3);
    expect(plan.lengthMin).toBeCloseTo(2.5 / 3, 12);
    expect(plan.lengthMin).toBeLessThanOrEqual(1);
  });

  it('keeps a short step as one sub-step', () => {
    expect(substepPlan(0.25, 1)).toEqual({ count: 1, lengthMin: 0.25 });
  });

  it('rejects an invalid step', () => {
    for (const dt of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => substepPlan(dt, 1)).toThrow(RangeError);
    }
  });
});

describe('advance', () => {
  const input = { loadK: 1.2, ambientC: 30 };
  const start = initialDynamicsState(p, { loadK: 0.6, ambientC: 30 });

  it('starts a run at steady state with no life consumed', () => {
    const s = initialDynamicsState(p, { loadK: 1, ambientC: 20 });
    expect(hotSpotC(s.thermal)).toBeCloseTo(98.1, 9);
    expect(s.aging).toEqual({ elapsedHours: 0, runEquivalentHours: 0, initialEquivalentHours: 0 });
  });

  it('gives the same end-of-step temperatures as one exact step (sub-stepping is exact)', () => {
    const step = advance(p, start, input, 15);
    const single = stepThermal(p.thermal, start.thermal, input, 15);
    expect(step.substeps).toBe(15);
    expect(step.topOilModelC).toBeCloseTo(single.topOilC, 9);
    expect(step.hotSpotC).toBeCloseTo(hotSpotC(single), 9);
  });

  it('reports the contract values: top-oil, hot-spot, F_AA, LOL% and RUL', () => {
    const step = advance(p, start, input, 5);
    expect(step.faa).toBeCloseTo(agingFactor('TUP', step.hotSpotC, p.aging), 12);
    expect(step.lolPct).toBeCloseTo(lolPct(step.state.aging, p.aging), 12);
    expect(step.rulHours).toBeCloseTo(rulHours(step.state.aging, p.aging), 12);
    expect(step.lolPct).toBeGreaterThan(0);
    expect(step.rulHours).toBeLessThan(180000);
  });

  it('accumulates aging on every sub-step, not once per tick', () => {
    // Heating up: the hot-spot rises during the tick, so integrating at fine resolution
    // gives less aging than charging the tick's final (highest) F_AA for the whole step.
    const step = advance(p, start, input, 15);
    const coarse = stepAging(start.aging, step.faa, 15);
    expect(step.state.aging.runEquivalentHours).toBeLessThan(coarse.runEquivalentHours);

    // And it equals a manual sub-step loop.
    let thermal = start.thermal;
    let aging = start.aging;
    for (let i = 0; i < 15; i += 1) {
      thermal = stepThermal(p.thermal, thermal, input, 1);
      aging = stepAging(aging, agingFactor('TUP', hotSpotC(thermal), p.aging), 1);
    }
    expect(step.state.aging.runEquivalentHours).toBeCloseTo(aging.runEquivalentHours, 12);
    expect(step.state.aging.elapsedHours).toBeCloseTo(0.25, 12);
  });

  it('is independent of tick size in the thermal result (5 x 5 min = 15 min)', () => {
    let s = start;
    for (let i = 0; i < 3; i += 1) s = advance(p, s, input, 5).state;
    const once = advance(p, start, input, 15);
    expect(hotSpotC(s.thermal)).toBeCloseTo(once.hotSpotC, 9);
    expect(s.aging.runEquivalentHours).toBeCloseTo(once.state.aging.runEquivalentHours, 9);
  });

  it('does not change its input state and is deterministic', () => {
    const before = JSON.stringify(start);
    const a = advance(p, start, input, 5);
    const b = advance(p, start, input, 5);
    expect(JSON.stringify(start)).toBe(before);
    expect(a).toEqual(b);
  });

  it('state survives a JSON round trip (snapshot and restore)', () => {
    const a = advance(p, start, input, 5);
    const restored = JSON.parse(JSON.stringify(a.state)) as typeof a.state;
    expect(advance(p, restored, input, 5)).toEqual(advance(p, a.state, input, 5));
  });
});

describe('AT2-style overload trajectory', () => {
  it('crosses 120 C, ages faster than normal, then recovers when load falls', () => {
    const ambient = 35;
    let s = initialDynamicsState(p, { loadK: 0.8, ambientC: ambient });
    let peak = 0;
    let peakFaa = 0;
    for (let i = 0; i < 12 * 12; i += 1) {
      const step = advance(p, s, { loadK: 1.3, ambientC: ambient }, 5);
      s = step.state;
      peak = Math.max(peak, step.hotSpotC);
      peakFaa = Math.max(peakFaa, step.faa);
    }
    expect(peak).toBeGreaterThan(120);
    expect(peakFaa).toBeGreaterThan(1);

    let last = advance(p, s, { loadK: 0.5, ambientC: ambient }, 5);
    for (let i = 0; i < 12 * 12; i += 1) {
      last = advance(p, last.state, { loadK: 0.5, ambientC: ambient }, 5);
    }
    expect(last.hotSpotC).toBeLessThan(110);
    expect(last.faa).toBeLessThan(1);
    expect(last.hotSpotC).toBeCloseTo(
      steadyState(p.thermal, { loadK: 0.5, ambientC: ambient }).hotSpotC,
      1,
    );
  });
});

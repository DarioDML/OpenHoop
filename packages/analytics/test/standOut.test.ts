import { describe, expect, it } from 'vitest';
import { STAND_OUT_DAY_ALPHA, STAND_OUT_MAX, perValueAlpha, standOuts, studentTwoSided } from '../src';
import type { StandOutReading } from '../src';

function reading(over: Partial<StandOutReading<string>> = {}): StandOutReading<string> {
  return { key: 'a', value: 50, mean: 50, sd: 2, count: 30, minSpread: 1, ...over };
}

describe('Student tail', () => {
  it.each([
    [12.706, 1],
    [3.182, 3],
    [2.228, 10],
    [2.045, 29],
  ])('is 0.05 at the tabled critical value %f for %i degrees of freedom', (t, df) => {
    expect(studentTwoSided(t, df)).toBeCloseTo(0.05, 3);
  });

  it('is 1 at zero and shrinks with distance', () => {
    expect(studentTwoSided(0, 9)).toBeCloseTo(1, 10);
    expect(studentTwoSided(4, 9)).toBeLessThan(studentTwoSided(3, 9));
    expect(studentTwoSided(400, 3)).toBeLessThan(1e-6);
  });
});

describe('per-value level', () => {
  it('shares the level of the day over its values', () => {
    expect(perValueAlpha(1)).toBeCloseTo(STAND_OUT_DAY_ALPHA, 12);
    expect((1 - perValueAlpha(8)) ** 8).toBeCloseTo(1 - STAND_OUT_DAY_ALPHA, 12);
    expect(perValueAlpha(0)).toBe(STAND_OUT_DAY_ALPHA);
  });
});

describe('what stood out', () => {
  it('finds nothing in an ordinary day', () => {
    expect(standOuts([reading({ value: 52 }), reading({ key: 'b', value: 47 })])).toEqual([]);
    expect(standOuts([])).toEqual([]);
  });

  it('gives direction and distance', () => {
    expect(standOuts([reading({ value: 60 }), reading({ key: 'b', value: 38 })])).toEqual([
      { key: 'b', direction: 'below', distance: 6 },
      { key: 'a', direction: 'above', distance: 5 },
    ]);
  });

  it('asks for more distance when more values are tested', () => {
    const edge = reading({ value: 54.4 });
    expect(standOuts([edge])).toHaveLength(1);
    expect(standOuts([edge, ...Array.from({ length: 7 }, (_, i) => reading({ key: `k${i}` }))])).toEqual([]);
  });

  it('asks for more distance after few nights', () => {
    expect(standOuts([reading({ value: 60 })])).toHaveLength(1);
    expect(standOuts([reading({ value: 60, count: 4 })])).toHaveLength(1);
    expect(standOuts([reading({ value: 57, count: 4 })])).toEqual([]);
    expect(standOuts([reading({ value: 57 })])).toHaveLength(1);
    expect(standOuts([reading({ value: 500, count: 1 })])).toEqual([]);
  });

  it('does not let equal rounded values make a small step large', () => {
    expect(standOuts([reading({ value: 51, sd: 0 })])).toEqual([]);
    expect(standOuts([reading({ value: 51, sd: 0, minSpread: 0 })])).toEqual([]);
  });

  it('keeps the furthest five', () => {
    const many = Array.from({ length: 8 }, (_, i) => reading({ key: `k${i}`, value: 60 + i * 2 }));
    const found = standOuts(many);
    expect(found.map((f) => f.key)).toEqual(['k7', 'k6', 'k5', 'k4', 'k3']);
    expect(found).toHaveLength(STAND_OUT_MAX);
  });
});

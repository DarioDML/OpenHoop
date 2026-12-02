import { describe, expect, it } from 'vitest';
import { STAND_OUT_DAY_ALPHA, STAND_OUT_MAX, perValueAlpha, standOuts, studentTwoSided } from '../src';
import type { StandOutReading } from '../src';

const VALUES_PER_DAY = 8;

/** Alternates around 50, so the mean is 50 and the spread is `step` (a little more for few values). */
function around(step: number, count = 30, middle = 50): number[] {
  return Array.from({ length: count }, (_, i) => middle + (i % 2 === 0 ? step : -step));
}

function reading(over: Partial<StandOutReading<string>> = {}): StandOutReading<string> {
  return { key: 'a', value: 50, earlier: around(2), minSpread: 1, skewed: false, ...over };
}

const keys = (readings: readonly StandOutReading<string>[]): string[] => standOuts(readings, VALUES_PER_DAY).findings.map((f) => f.key);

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
  it('shares the level of the day over the values a day can have', () => {
    expect(perValueAlpha(1)).toBeCloseTo(STAND_OUT_DAY_ALPHA, 12);
    expect((1 - perValueAlpha(VALUES_PER_DAY)) ** VALUES_PER_DAY).toBeCloseTo(1 - STAND_OUT_DAY_ALPHA, 12);
    expect(perValueAlpha(0)).toBe(STAND_OUT_DAY_ALPHA);
  });

  it('does not depend on how many values this day has, so a finding stays when more arrive', () => {
    const edge = reading({ value: 56.8 });
    const ordinary = Array.from({ length: 7 }, (_, i) => reading({ key: `k${i}` }));
    expect(keys([edge])).toEqual(['a']);
    for (let n = 1; n <= ordinary.length; n++) expect(keys([edge, ...ordinary.slice(0, n)])).toEqual(['a']);
    expect(standOuts([edge], 100).total).toBe(0);
  });
});

describe('what stood out', () => {
  it('finds nothing in an ordinary day', () => {
    expect(standOuts([reading({ value: 52 }), reading({ key: 'b', value: 47 })], VALUES_PER_DAY)).toEqual({ findings: [], total: 0 });
    expect(standOuts([], VALUES_PER_DAY)).toEqual({ findings: [], total: 0 });
  });

  it('gives direction and distance, furthest first', () => {
    const { findings } = standOuts([reading({ value: 60 }), reading({ key: 'b', value: 38 })], VALUES_PER_DAY);
    expect(findings.map(({ key, direction }) => [key, direction])).toEqual([
      ['b', 'below'],
      ['a', 'above'],
    ]);
    expect(findings[0]?.distance).toBeCloseTo(5.9, 1);
    expect(findings[1]?.distance).toBeCloseTo(4.92, 1);
  });

  it('asks for more distance after few nights', () => {
    expect(keys([reading({ value: 60, earlier: around(2, 4) })])).toEqual([]);
    expect(keys([reading({ value: 80, earlier: around(2, 4) })])).toEqual(['a']);
    expect(keys([reading({ value: 60 })])).toEqual(['a']);
    expect(keys([reading({ value: 500, earlier: [50] })])).toEqual([]);
  });

  it('does not let equal rounded values make a small step large', () => {
    expect(keys([reading({ value: 51, earlier: around(0) })])).toEqual([]);
    expect(keys([reading({ value: 51, earlier: around(0), minSpread: 0 })])).toEqual([]);
  });

  it('keeps the furthest five and says how many there were', () => {
    const many = Array.from({ length: 8 }, (_, i) => reading({ key: `k${i}`, value: 60 + i * 2 }));
    const { findings, total } = standOuts(many, VALUES_PER_DAY);
    expect(findings.map((f) => f.key)).toEqual(['k7', 'k6', 'k5', 'k4', 'k3']);
    expect(findings).toHaveLength(STAND_OUT_MAX);
    expect(total).toBe(8);
  });
});

describe('skewed values', () => {
  const steps = [3_000, 4_000, 5_000, 6_000, 7_000, 8_000, 9_000, 11_000, 14_000, 20_000];
  const earlier = [...steps, ...steps, ...steps];

  it('a high value has to stand out on the log scale too', () => {
    const high = reading({ value: 25_000, earlier, minSpread: 500 });
    expect(keys([high])).toEqual(['a']);
    expect(keys([{ ...high, skewed: true }])).toEqual([]);
    expect(keys([{ ...high, value: 60_000, skewed: true }])).toEqual(['a']);
  });

  it('a low value has to stand out as it is', () => {
    const low = reading({ value: 100, earlier, minSpread: 500, skewed: true });
    expect(keys([low])).toEqual([]);
    const steady = around(300, 30, 9_000);
    expect(keys([{ ...low, value: 2_000, earlier: steady }])).toEqual(['a']);
  });

  it('can hold zeros', () => {
    expect(keys([reading({ value: 0, earlier: around(1, 30, 1), minSpread: 1, skewed: true })])).toEqual([]);
  });
});

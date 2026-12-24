import { describe, expect, it } from 'vitest';
import { isRecord, itemAt } from '../src/guards';
import { hiddenLayer } from '../src/hiddenLayer';

describe('itemAt', () => {
  it('gives the item, also when it is NaN, zero or null', () => {
    expect(itemAt([4, 0], 1)).toBe(0);
    expect(itemAt(Float64Array.of(Number.NaN), 0)).toBeNaN();
    expect(itemAt([null], 0)).toBeNull();
  });

  it.each([-1, 2, 0.5, Number.NaN])('throws for index %s of two items instead of giving undefined', (index) => {
    expect(() => itemAt([1, 2], index)).toThrow(RangeError);
    expect(() => itemAt(Float64Array.of(1, 2), index)).toThrow(`no item at ${index} of 2`);
  });
});

describe('isRecord', () => {
  it('takes plain objects only', () => {
    expect(isRecord({})).toBe(true);
    for (const value of [null, undefined, [], 'x', 1]) expect(isRecord(value)).toBe(false);
  });
});

function layerOf(inLen: number, hiddenLen: number): { weights: Float64Array; bias: Float64Array; input: Float64Array; hidden: Float64Array } {
  const wave = (n: number, step: number): Float64Array => Float64Array.from({ length: n }, (_, i) => Math.sin(i * step + 1));
  return { weights: wave(inLen * hiddenLen, 0.7), bias: wave(hiddenLen, 1.3), input: wave(inLen, 2.1), hidden: new Float64Array(hiddenLen) };
}

describe('hiddenLayer', () => {
  it.each([[1, 1], [3, 4], [5, 7], [16, 8], [0, 5], [4, 0]])('gives exactly the sums of one row at a time for %i inputs and %i rows', (inLen, hiddenLen) => {
    const { weights, bias, input, hidden } = layerOf(inLen, hiddenLen);
    hiddenLayer(weights, bias, input, inLen, hiddenLen, 0.01, hidden);
    const expected = Array.from(bias, (b, h) => {
      let sum = b;
      for (let i = 0; i < inLen; i++) sum += itemAt(weights, h * inLen + i) * itemAt(input, i);
      const v = sum * 0.01;
      return v > 0 ? v : 0;
    });
    expect([...hidden]).toEqual(expected);
  });

  it('refuses ranges that are one short, before it writes anything', () => {
    const { weights, bias, input, hidden } = layerOf(3, 4);
    expect(() => hiddenLayer(weights.subarray(1), bias, input, 3, 4, 1, hidden)).toThrow('no item at 11 of 11');
    expect(() => hiddenLayer(weights, bias.subarray(1), input, 3, 4, 1, hidden)).toThrow('no item at 3 of 3');
    expect(() => hiddenLayer(weights, bias, input.subarray(1), 3, 4, 1, hidden)).toThrow('no item at 2 of 2');
    expect(() => hiddenLayer(weights, bias, input, 3, 4, 1, hidden.subarray(1))).toThrow('no item at 3 of 3');
    expect([...hidden]).toEqual([0, 0, 0, 0]);
  });
});

import { describe, expect, it } from 'vitest';
import { isOneOf, isRecord, itemAt, keysOf, recordOf } from '../src/guards';

describe('isRecord', () => {
  it.each([[{}], [{ a: 1 }], [Object.create(null)]])('takes an object: %j', (value: unknown) => {
    expect(isRecord(value)).toBe(true);
  });

  it.each([[null], [undefined], [[]], ['text'], [1], [true]])('refuses %j', (value: unknown) => {
    expect(isRecord(value)).toBe(false);
  });
});

describe('isOneOf', () => {
  const NAMES = ['a', 'b'] as const;

  it('takes only the listed values', () => {
    expect(isOneOf(NAMES, 'a')).toBe(true);
    expect(isOneOf(NAMES, 'c')).toBe(false);
    expect(isOneOf(NAMES, 'constructor')).toBe(false);
  });

  it('does not convert between types', () => {
    expect(isOneOf([1, 2], '1')).toBe(false);
    expect(isOneOf(NAMES, ['a'])).toBe(false);
    expect(isOneOf(NAMES, undefined)).toBe(false);
    expect(isOneOf([1, 2], Number.NaN)).toBe(false);
  });
});

describe('keysOf', () => {
  it('lists own keys in order and leaves inherited ones out', () => {
    const value = Object.setPrototypeOf({ b: 1, a: 2 }, { inherited: 1 });
    expect(keysOf(value)).toEqual(['b', 'a']);
  });
});

describe('recordOf', () => {
  it('fills every key in order', () => {
    const record = recordOf(['x', 'y'], (key) => `${key}!`);
    expect(record).toEqual({ x: 'x!', y: 'y!' });
    expect(Object.keys(record)).toEqual(['x', 'y']);
  });

  it('keeps an undefined value as a present key', () => {
    expect(Object.keys(recordOf(['x'], () => undefined))).toEqual(['x']);
  });
});

describe('itemAt', () => {
  it('returns the item, also when it is falsy', () => {
    expect(itemAt([0, null, ''], 0)).toBe(0);
    expect(itemAt([0, null, ''], 1)).toBeNull();
    expect(itemAt([0, null, ''], 2)).toBe('');
  });

  it.each([[-1], [2], [0.5], [Number.NaN]])('throws for index %s of a list of two', (index) => {
    expect(() => itemAt(['a', 'b'], index)).toThrow(RangeError);
  });
});

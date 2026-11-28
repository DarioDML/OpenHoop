import { describe, expect, it } from 'vitest';
import { COMPARISON_MIN_HELD_OUT, agreement, chronologicalSplit, concordance, noWorse } from '../src';
import type { Agreement } from '../src';

describe('agreement', () => {
  it('agreement matches a worked example', () => {
    const a = agreement({ ours: [60, 62, 64, 66, 68], reference: [61, 62, 65, 65, 70] }, null);
    expect(a?.n).toBe(5);
    expect(a?.bias).toBeCloseTo(-0.6, 9);
    expect(a?.sdDiff).toBeCloseTo(1.1402, 4);
    expect(a?.loaLow).toBeCloseTo(-2.8347, 4);
    expect(a?.loaHigh).toBeCloseTo(1.6347, 4);
    expect(a?.mae).toBeCloseTo(1, 9);
    expect(a?.ccc).toBeCloseTo(0.9231, 4);
    expect(a?.zCcc).toBeNull();
  });

  it('concordance is 1 for identical series, 0.5714 for [1,2,3] against [2,3,4], null for two equal constants', () => {
    expect(concordance([3, 5, 8], [3, 5, 8])).toBeCloseTo(1, 12);
    expect(concordance([1, 2, 3], [2, 3, 4])).toBeCloseTo(0.5714, 4);
    expect(concordance([5, 5], [5, 5])).toBeNull();
    expect(concordance([5], [5])).toBeNull();
  });

  it('z-score CCC standardises with the fit set', () => {
    const fit = { ours: [50, 52, 54, 56, 58, 60], reference: [48, 51, 55, 55, 59, 61] };
    const a = agreement({ ours: [57, 53, 61], reference: [58, 52, 60] }, fit);
    expect(a?.zCcc).toBeCloseTo(0.9211, 4);
  });

  it('has no agreement for fewer than two pairs', () => {
    expect(agreement({ ours: [60], reference: [61] }, null)).toBeNull();
  });

  it('chronologicalSplit keeps the older two-thirds for fitting', () => {
    const thirty = chronologicalSplit(Array.from({ length: 30 }, (_, i) => i));
    expect([thirty.fit.length, thirty.heldOut.length]).toEqual([20, 10]);
    expect(thirty.heldOut[0]).toBe(20);
    const split = chronologicalSplit(Array.from({ length: 31 }, (_, i) => i));
    expect([split.fit.length, split.heldOut.length]).toEqual([20, 11]);
  });

  it('noWorse needs MAE, CCC and z-score CCC all no worse', () => {
    const base: Agreement = { n: 10, bias: 0, sdDiff: 1, loaLow: -1.96, loaHigh: 1.96, mae: 2, ccc: 0.8, zCcc: 0.8 };
    expect(COMPARISON_MIN_HELD_OUT).toBe(10);
    expect(noWorse(base, base)).toBe(true);
    expect(noWorse({ ...base, mae: 1.9, ccc: 0.85, zCcc: 0.9 }, base)).toBe(true);
    expect(noWorse({ ...base, mae: 2.1 }, base)).toBe(false);
    expect(noWorse({ ...base, ccc: 0.79 }, base)).toBe(false);
    expect(noWorse({ ...base, zCcc: 0.79 }, base)).toBe(false);
    expect(noWorse({ ...base, zCcc: null }, base)).toBe(false);
    expect(noWorse(null, base)).toBe(false);
  });
});

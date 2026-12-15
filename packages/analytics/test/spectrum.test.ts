import { describe, expect, it } from 'vitest';
import { dftPowers } from '../src/spectrum';

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function oneAtATime(series: Float64Array, cos: Float64Array, sin: Float64Array, bins: number): Float64Array {
  const n = series.length;
  const out = new Float64Array(bins);
  for (let f = 0; f < bins; f++) {
    let re = 0;
    let im = 0;
    for (let m = 0; m < n; m++) re += (series[m] ?? 0) * (cos[f * n + m] ?? 0);
    for (let m = 0; m < n; m++) im += (series[m] ?? 0) * (sin[f * n + m] ?? 0);
    out[f] = re * re + im * im;
  }
  return out;
}

describe('dftPowers', () => {
  it('gives exactly the powers of one frequency at a time for every bin count', () => {
    const next = random(42);
    for (const n of [1, 7, 128, 240]) {
      const rows = 13;
      const series = Float64Array.from({ length: n }, () => next() * 2 - 1);
      const cos = new Float64Array(rows * n);
      const sin = new Float64Array(rows * n);
      for (let f = 0; f < rows; f++) {
        const w = (2 * Math.PI * (0.04 + 0.01 * f)) / 2;
        for (let m = 0; m < n; m++) {
          cos[f * n + m] = Math.cos(w * m);
          sin[f * n + m] = Math.sin(w * m);
        }
      }
      for (let bins = 0; bins <= rows; bins++) {
        const out = new Float64Array(rows).fill(Number.NaN);
        dftPowers(series, cos, sin, bins, out);
        expect([...out.subarray(0, bins)]).toEqual([...oneAtATime(series, cos, sin, bins)]);
        expect(out.subarray(bins).every((v) => Number.isNaN(v))).toBe(true);
      }
    }
  });

  it('carries a non-finite value through to the bins it reaches', () => {
    const series = Float64Array.from([1, Number.NaN, 2, 3, 4]);
    const cos = new Float64Array(5 * 5).fill(1);
    const sin = new Float64Array(5 * 5);
    const out = new Float64Array(5);
    dftPowers(series, cos, sin, 5, out);
    expect([...out].every((v) => Number.isNaN(v))).toBe(true);
  });
});

/**
 * Windows over a series of epochs, skipping missing (NaN) values. A window of half width w covers the epochs k - w to k + w;
 * in live mode, for a night in progress, it covers k - 2w to k.
 */

export interface Bounds {
  low: number;
  high: number;
}

const VARIANCE_FLOOR = 1e-12;
const RANK_SCALE = 1e9;

function at(values: Float64Array, k: number): number {
  return values[k] ?? Number.NaN;
}

export function windowBounds(k: number, count: number, w: number, live: boolean): Bounds {
  return { low: Math.max(k - (live ? 2 * w : w), 0), high: Math.min(live ? k : k + w, count - 1) + 1 };
}

export function nanSeries(count: number): Float64Array {
  return new Float64Array(count).fill(Number.NaN);
}

export function mapSeries(values: Float64Array, fn: (v: number) => number): Float64Array {
  return Float64Array.from(values, fn);
}

export function subtract(a: Float64Array, b: Float64Array): Float64Array {
  return a.map((v, k) => v - at(b, k));
}

export function finiteSorted(values: Float64Array): Float64Array {
  return values.filter((v) => Number.isFinite(v)).sort();
}

export function sortedMedian(sorted: Float64Array): number {
  const n = sorted.length;
  if (n === 0) return Number.NaN;
  const mid = n >> 1;
  return n % 2 === 1 ? at(sorted, mid) : (at(sorted, mid - 1) + at(sorted, mid)) / 2;
}

export function seriesMedian(values: Float64Array): number {
  return sortedMedian(finiteSorted(values));
}

export function windowSum(values: Float64Array, w: number, live: boolean): Float64Array {
  const count = values.length;
  const sums = new Float64Array(count + 1);
  for (let k = 0; k < count; k++) sums[k + 1] = at(sums, k) + at(values, k);
  const out = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    const { low, high } = windowBounds(k, count, w, live);
    out[k] = at(sums, high) - at(sums, low);
  }
  return out;
}

export function windowMean(values: Float64Array, w: number, live: boolean): Float64Array {
  const n = windowSum(mapSeries(values, (v) => (Number.isFinite(v) ? 1 : 0)), w, live);
  const total = windowSum(mapSeries(values, (v) => (Number.isFinite(v) ? v : 0)), w, live);
  return total.map((sum, k) => (at(n, k) > 0 ? sum / at(n, k) : Number.NaN));
}

export function windowSd(values: Float64Array, w: number, live: boolean): Float64Array {
  let sum = 0;
  let n = 0;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    sum += v;
    n++;
  }
  if (n === 0) return nanSeries(values.length);
  const centred = mapSeries(values, (v) => v - sum / n);
  const mean = windowMean(centred, w, live);
  const square = windowMean(mapSeries(centred, (v) => v * v), w, live);
  return square.map((s, k) => {
    const variance = s - at(mean, k) * at(mean, k);
    return variance < VARIANCE_FLOOR ? 0 : Math.sqrt(variance);
  });
}

export function windowMax(values: Float64Array, w: number, live: boolean): Float64Array {
  const out = nanSeries(values.length);
  for (let k = 0; k < values.length; k++) {
    const { low, high } = windowBounds(k, values.length, w, live);
    let best = Number.NEGATIVE_INFINITY;
    for (let i = low; i < high; i++) {
      const v = at(values, i);
      if (v > best) best = v;
    }
    if (Number.isFinite(best)) out[k] = best;
  }
  return out;
}

export function windowMin(values: Float64Array, w: number, live: boolean): Float64Array {
  return mapSeries(windowMax(mapSeries(values, (v) => -v), w, live), (v) => -v);
}

export function windowMedian(values: Float64Array, w: number, live: boolean): Float64Array {
  const out = nanSeries(values.length);
  for (let k = 0; k < values.length; k++) {
    const { low, high } = windowBounds(k, values.length, w, live);
    out[k] = seriesMedian(values.subarray(low, high));
  }
  return out;
}

function countBelow(sorted: Float64Array, v: number, orEqual: boolean): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    const m = at(sorted, mid);
    if (m < v || (orEqual && m === v)) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** The share of the finite values below each value, counting equal values half. */
/** Values are rounded first, so values that are equal but for rounding error tie in every implementation. */
export function ranks(values: Float64Array): Float64Array {
  const rounded = mapSeries(values, (v) => Math.round(v * RANK_SCALE) / RANK_SCALE);
  const sorted = finiteSorted(rounded);
  return mapSeries(rounded, (v) =>
    Number.isFinite(v) ? (countBelow(sorted, v, false) + countBelow(sorted, v, true)) / (2 * sorted.length) : Number.NaN,
  );
}

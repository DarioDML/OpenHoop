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

export function windowBounds(k: number, count: number, w: number, live: boolean): Bounds {
  return { low: Math.max(k - (live ? 2 * w : w), 0), high: Math.min(live ? k : k + w, count - 1) + 1 };
}

export function nanSeries(count: number): Float64Array {
  return new Float64Array(count).fill(Number.NaN);
}

export function mapSeries(values: Float64Array, fn: (v: number) => number): Float64Array {
  const n = values.length;
  const out = new Float64Array(n);
  for (let k = 0; k < n; k++) out[k] = fn(values[k] as number);
  return out;
}

export function subtract(a: Float64Array, b: Float64Array): Float64Array {
  const n = a.length;
  const out = new Float64Array(n);
  const bn = b.length;
  for (let k = 0; k < n; k++) out[k] = (a[k] as number) - (k < bn ? (b[k] as number) : Number.NaN);
  return out;
}

export function finiteSorted(values: Float64Array): Float64Array {
  const n = values.length;
  let m = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(values[i] as number)) m++;
  }
  const out = new Float64Array(m);
  let p = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i] as number;
    if (Number.isFinite(v)) out[p++] = v;
  }
  out.sort();
  return out;
}

export function sortedMedian(sorted: Float64Array): number {
  const n = sorted.length;
  if (n === 0) return Number.NaN;
  const mid = n >> 1;
  return (n & 1) === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

export function seriesMedian(values: Float64Array): number {
  return sortedMedian(finiteSorted(values));
}

export function windowSum(values: Float64Array, w: number, live: boolean): Float64Array {
  const count = values.length;
  const sums = new Float64Array(count + 1);
  for (let k = 0; k < count; k++) sums[k + 1] = (sums[k] as number) + (values[k] as number);
  const out = new Float64Array(count);
  const leftSpan = live ? 2 * w : w;
  const rightSpan = live ? 0 : w;
  for (let k = 0; k < count; k++) {
    const low = k > leftSpan ? k - leftSpan : 0;
    const hiRaw = k + rightSpan;
    const high = (hiRaw < count - 1 ? hiRaw : count - 1) + 1;
    out[k] = (sums[high] as number) - (sums[low] as number);
  }
  return out;
}

export function windowMean(values: Float64Array, w: number, live: boolean): Float64Array {
  const count = values.length;
  const sums = new Float64Array(count + 1);
  const counts = new Float64Array(count + 1);
  for (let k = 0; k < count; k++) {
    const v = values[k] as number;
    const ok = Number.isFinite(v);
    sums[k + 1] = (sums[k] as number) + (ok ? v : 0);
    counts[k + 1] = (counts[k] as number) + (ok ? 1 : 0);
  }
  const out = new Float64Array(count);
  const leftSpan = live ? 2 * w : w;
  const rightSpan = live ? 0 : w;
  for (let k = 0; k < count; k++) {
    const low = k > leftSpan ? k - leftSpan : 0;
    const hiRaw = k + rightSpan;
    const high = (hiRaw < count - 1 ? hiRaw : count - 1) + 1;
    const n = (counts[high] as number) - (counts[low] as number);
    out[k] = n > 0 ? ((sums[high] as number) - (sums[low] as number)) / n : Number.NaN;
  }
  return out;
}

export function windowSd(values: Float64Array, w: number, live: boolean): Float64Array {
  const count = values.length;
  let sum = 0;
  let n = 0;
  for (let k = 0; k < count; k++) {
    const v = values[k] as number;
    if (!Number.isFinite(v)) continue;
    sum += v;
    n++;
  }
  if (n === 0) return nanSeries(count);
  const shift = sum / n;
  const cSums = new Float64Array(count + 1);
  const cCounts = new Float64Array(count + 1);
  const sqSums = new Float64Array(count + 1);
  const sqCounts = new Float64Array(count + 1);
  for (let k = 0; k < count; k++) {
    const c = (values[k] as number) - shift;
    const okC = Number.isFinite(c);
    cSums[k + 1] = (cSums[k] as number) + (okC ? c : 0);
    cCounts[k + 1] = (cCounts[k] as number) + (okC ? 1 : 0);
    const sq = c * c;
    const okSq = Number.isFinite(sq);
    sqSums[k + 1] = (sqSums[k] as number) + (okSq ? sq : 0);
    sqCounts[k + 1] = (sqCounts[k] as number) + (okSq ? 1 : 0);
  }
  const out = new Float64Array(count);
  const leftSpan = live ? 2 * w : w;
  const rightSpan = live ? 0 : w;
  for (let k = 0; k < count; k++) {
    const low = k > leftSpan ? k - leftSpan : 0;
    const hiRaw = k + rightSpan;
    const high = (hiRaw < count - 1 ? hiRaw : count - 1) + 1;
    const cn = (cCounts[high] as number) - (cCounts[low] as number);
    const sn = (sqCounts[high] as number) - (sqCounts[low] as number);
    const mean = cn > 0 ? ((cSums[high] as number) - (cSums[low] as number)) / cn : Number.NaN;
    const square = sn > 0 ? ((sqSums[high] as number) - (sqSums[low] as number)) / sn : Number.NaN;
    const variance = square - mean * mean;
    out[k] = variance < VARIANCE_FLOOR ? 0 : Math.sqrt(variance);
  }
  return out;
}

export function windowMax(values: Float64Array, w: number, live: boolean): Float64Array {
  const count = values.length;
  const out = nanSeries(count);
  if (count === 0) return out;
  const dq = new Int32Array(count);
  let head = 0;
  let tail = 0;
  const leftSpan = live ? 2 * w : w;
  const rightSpan = live ? 0 : w;
  let added = 0;
  for (let k = 0; k < count; k++) {
    const low = k > leftSpan ? k - leftSpan : 0;
    const hiRaw = k + rightSpan;
    const high = (hiRaw < count - 1 ? hiRaw : count - 1) + 1;
    while (added < high) {
      const v = values[added] as number;
      if (Number.isFinite(v)) {
        while (tail > head && (values[dq[tail - 1] as number] as number) <= v) tail--;
        dq[tail++] = added;
      }
      added++;
    }
    while (head < tail && (dq[head] as number) < low) head++;
    if (head < tail) out[k] = values[dq[head] as number] as number;
  }
  return out;
}

export function windowMin(values: Float64Array, w: number, live: boolean): Float64Array {
  const count = values.length;
  const out = nanSeries(count);
  if (count === 0) return out;
  const dq = new Int32Array(count);
  let head = 0;
  let tail = 0;
  const leftSpan = live ? 2 * w : w;
  const rightSpan = live ? 0 : w;
  let added = 0;
  for (let k = 0; k < count; k++) {
    const low = k > leftSpan ? k - leftSpan : 0;
    const hiRaw = k + rightSpan;
    const high = (hiRaw < count - 1 ? hiRaw : count - 1) + 1;
    while (added < high) {
      const v = values[added] as number;
      if (Number.isFinite(v)) {
        while (tail > head && (values[dq[tail - 1] as number] as number) >= v) tail--;
        dq[tail++] = added;
      }
      added++;
    }
    while (head < tail && (dq[head] as number) < low) head++;
    if (head < tail) {
      const v = values[dq[head] as number] as number;
      out[k] = v === 0 ? 0 : v;
    }
  }
  return out;
}

/** Sliding sorted Float64Array buffer: O(n * w) shift with zero allocations, bit-identical to sorting each window. */
export function windowMedian(values: Float64Array, w: number, live: boolean): Float64Array {
  const count = values.length;
  const out = nanSeries(count);
  if (count === 0) return out;
  const maxWin = Math.min(count, 2 * w + 1);
  const buf = new Float64Array(maxWin);
  let len = 0;
  let curLow = 0;
  let curHigh = 0;
  const leftSpan = live ? 2 * w : w;
  const rightSpan = live ? 0 : w;

  for (let k = 0; k < count; k++) {
    const low = k > leftSpan ? k - leftSpan : 0;
    const hiRaw = k + rightSpan;
    const high = (hiRaw < count - 1 ? hiRaw : count - 1) + 1;

    while (curLow < low) {
      const v = values[curLow++] as number;
      if (Number.isFinite(v)) {
        let lo = 0;
        let hi = len;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if ((buf[mid] as number) < v) lo = mid + 1;
          else hi = mid;
        }
        buf.copyWithin(lo, lo + 1, len);
        len--;
      }
    }

    while (curHigh < high) {
      const v = values[curHigh++] as number;
      if (Number.isFinite(v)) {
        let lo = 0;
        let hi = len;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if ((buf[mid] as number) < v) lo = mid + 1;
          else hi = mid;
        }
        buf.copyWithin(lo + 1, lo, len);
        buf[lo] = v;
        len++;
      }
    }

    if (len > 0) {
      const mid = len >> 1;
      out[k] = (len & 1) === 1 ? (buf[mid] as number) : ((buf[mid - 1] as number) + (buf[mid] as number)) / 2;
    }
  }
  return out;
}

function countBelow(sorted: Float64Array, v: number, orEqual: boolean): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    const m = sorted[mid] as number;
    if (m < v || (orEqual && m === v)) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** The share of the finite values below each value, counting equal values half. */
/** Values are rounded first, so values that are equal but for rounding error tie in every implementation. */
export function ranks(values: Float64Array): Float64Array {
  const n = values.length;
  const rounded = new Float64Array(n);
  let finiteCount = 0;
  for (let k = 0; k < n; k++) {
    const r = Math.round((values[k] as number) * RANK_SCALE) / RANK_SCALE;
    rounded[k] = r;
    if (Number.isFinite(r)) finiteCount++;
  }
  const sorted = new Float64Array(finiteCount);
  let p = 0;
  for (let k = 0; k < n; k++) {
    const r = rounded[k] as number;
    if (Number.isFinite(r)) sorted[p++] = r;
  }
  sorted.sort();
  const out = new Float64Array(n);
  const denom = 2 * finiteCount;
  for (let k = 0; k < n; k++) {
    const v = rounded[k] as number;
    out[k] = Number.isFinite(v) ? (countBelow(sorted, v, false) + countBelow(sorted, v, true)) / denom : Number.NaN;
  }
  return out;
}

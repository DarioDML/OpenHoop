import { itemAt, noItem } from './guards';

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
  for (let k = 0; k < n; k++) {
    const v = values[k];
    if (v === undefined) throw noItem(k, n);
    out[k] = fn(v);
  }
  return out;
}

export function subtract(a: Float64Array, b: Float64Array): Float64Array {
  const n = a.length;
  const out = new Float64Array(n);
  const bn = b.length;
  for (let k = 0; k < n; k++) {
    const x = a[k];
    const y = k < bn ? b[k] : Number.NaN;
    if (x === undefined || y === undefined) throw noItem(k, n);
    out[k] = x - y;
  }
  return out;
}

export function finiteSorted(values: Float64Array): Float64Array {
  const n = values.length;
  let m = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(values[i])) m++;
  }
  const out = new Float64Array(m);
  let p = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (v === undefined) throw noItem(i, n);
    if (Number.isFinite(v)) out[p++] = v;
  }
  out.sort();
  return out;
}

export function sortedMedian(sorted: Float64Array): number {
  const n = sorted.length;
  if (n === 0) return Number.NaN;
  const mid = n >> 1;
  return (n & 1) === 1 ? itemAt(sorted, mid) : (itemAt(sorted, mid - 1) + itemAt(sorted, mid)) / 2;
}

export function seriesMedian(values: Float64Array): number {
  return sortedMedian(finiteSorted(values));
}

export function windowSum(values: Float64Array, w: number, live: boolean): Float64Array {
  const count = values.length;
  const sums = new Float64Array(count + 1);
  let sum = 0;
  for (let k = 0; k < count; k++) {
    const v = values[k];
    if (v === undefined) throw noItem(k, count);
    sum += v;
    sums[k + 1] = sum;
  }
  const out = new Float64Array(count);
  const leftSpan = live ? 2 * w : w;
  const rightSpan = live ? 0 : w;
  for (let k = 0; k < count; k++) {
    const low = k > leftSpan ? k - leftSpan : 0;
    const hiRaw = k + rightSpan;
    const high = (hiRaw < count - 1 ? hiRaw : count - 1) + 1;
    const sumHigh = sums[high];
    const sumLow = sums[low];
    if (sumHigh === undefined || sumLow === undefined) throw noItem(high, count + 1);
    out[k] = sumHigh - sumLow;
  }
  return out;
}

export function windowMean(values: Float64Array, w: number, live: boolean): Float64Array {
  const count = values.length;
  const sums = new Float64Array(count + 1);
  const counts = new Float64Array(count + 1);
  let sum = 0;
  let finite = 0;
  for (let k = 0; k < count; k++) {
    const v = values[k];
    if (v === undefined) throw noItem(k, count);
    if (Number.isFinite(v)) {
      sum += v;
      finite++;
    }
    sums[k + 1] = sum;
    counts[k + 1] = finite;
  }
  const out = new Float64Array(count);
  const leftSpan = live ? 2 * w : w;
  const rightSpan = live ? 0 : w;
  for (let k = 0; k < count; k++) {
    const low = k > leftSpan ? k - leftSpan : 0;
    const hiRaw = k + rightSpan;
    const high = (hiRaw < count - 1 ? hiRaw : count - 1) + 1;
    const countHigh = counts[high];
    const countLow = counts[low];
    const sumHigh = sums[high];
    const sumLow = sums[low];
    if (countHigh === undefined || countLow === undefined || sumHigh === undefined || sumLow === undefined) throw noItem(high, count + 1);
    const n = countHigh - countLow;
    out[k] = n > 0 ? (sumHigh - sumLow) / n : Number.NaN;
  }
  return out;
}

export function windowSd(values: Float64Array, w: number, live: boolean): Float64Array {
  const count = values.length;
  let sum = 0;
  let n = 0;
  for (let k = 0; k < count; k++) {
    const v = values[k];
    if (v === undefined) throw noItem(k, count);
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
  let cSum = 0;
  let cCount = 0;
  let sqSum = 0;
  let sqCount = 0;
  for (let k = 0; k < count; k++) {
    const v = values[k];
    if (v === undefined) throw noItem(k, count);
    const c = v - shift;
    if (Number.isFinite(c)) {
      cSum += c;
      cCount++;
    }
    cSums[k + 1] = cSum;
    cCounts[k + 1] = cCount;
    const sq = c * c;
    if (Number.isFinite(sq)) {
      sqSum += sq;
      sqCount++;
    }
    sqSums[k + 1] = sqSum;
    sqCounts[k + 1] = sqCount;
  }
  const out = new Float64Array(count);
  const leftSpan = live ? 2 * w : w;
  const rightSpan = live ? 0 : w;
  for (let k = 0; k < count; k++) {
    const low = k > leftSpan ? k - leftSpan : 0;
    const hiRaw = k + rightSpan;
    const high = (hiRaw < count - 1 ? hiRaw : count - 1) + 1;
    const cCountHigh = cCounts[high];
    const cCountLow = cCounts[low];
    const cSumHigh = cSums[high];
    const cSumLow = cSums[low];
    const sqCountHigh = sqCounts[high];
    const sqCountLow = sqCounts[low];
    const sqSumHigh = sqSums[high];
    const sqSumLow = sqSums[low];
    if (cCountHigh === undefined || cCountLow === undefined || cSumHigh === undefined || cSumLow === undefined) throw noItem(high, count + 1);
    if (sqCountHigh === undefined || sqCountLow === undefined || sqSumHigh === undefined || sqSumLow === undefined) throw noItem(high, count + 1);
    const cn = cCountHigh - cCountLow;
    const sn = sqCountHigh - sqCountLow;
    const mean = cn > 0 ? (cSumHigh - cSumLow) / cn : Number.NaN;
    const square = sn > 0 ? (sqSumHigh - sqSumLow) / sn : Number.NaN;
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
      const v = values[added];
      if (v === undefined) throw noItem(added, count);
      if (Number.isFinite(v)) {
        while (tail > head) {
          const last = values[dq[tail - 1] ?? count];
          if (last === undefined) throw noItem(tail - 1, tail);
          if (!(last <= v)) break;
          tail--;
        }
        dq[tail++] = added;
      }
      added++;
    }
    while (head < tail && (dq[head] ?? low) < low) head++;
    if (head < tail) {
      const v = values[dq[head] ?? count];
      if (v === undefined) throw noItem(head, tail);
      out[k] = v;
    }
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
      const v = values[added];
      if (v === undefined) throw noItem(added, count);
      if (Number.isFinite(v)) {
        while (tail > head) {
          const last = values[dq[tail - 1] ?? count];
          if (last === undefined) throw noItem(tail - 1, tail);
          if (!(last >= v)) break;
          tail--;
        }
        dq[tail++] = added;
      }
      added++;
    }
    while (head < tail && (dq[head] ?? low) < low) head++;
    if (head < tail) {
      const v = values[dq[head] ?? count];
      if (v === undefined) throw noItem(head, tail);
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
      const v = values[curLow];
      if (v === undefined) throw noItem(curLow, count);
      curLow++;
      if (Number.isFinite(v)) {
        let lo = 0;
        let hi = len;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          const u = buf[mid];
          if (u === undefined) throw noItem(mid, maxWin);
          if (u < v) lo = mid + 1;
          else hi = mid;
        }
        buf.copyWithin(lo, lo + 1, len);
        len--;
      }
    }

    while (curHigh < high) {
      const v = values[curHigh];
      if (v === undefined) throw noItem(curHigh, count);
      curHigh++;
      if (Number.isFinite(v)) {
        let lo = 0;
        let hi = len;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          const u = buf[mid];
          if (u === undefined) throw noItem(mid, maxWin);
          if (u < v) lo = mid + 1;
          else hi = mid;
        }
        buf.copyWithin(lo + 1, lo, len);
        buf[lo] = v;
        len++;
      }
    }

    if (len > 0) {
      const mid = len >> 1;
      const upper = buf[mid];
      const lower = (len & 1) === 1 ? upper : buf[mid - 1];
      if (upper === undefined || lower === undefined) throw noItem(mid, len);
      out[k] = (len & 1) === 1 ? upper : (lower + upper) / 2;
    }
  }
  return out;
}

function countBelow(sorted: Float64Array, v: number, orEqual: boolean): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    const m = sorted[mid];
    if (m === undefined) throw noItem(mid, sorted.length);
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
    const v = values[k];
    if (v === undefined) throw noItem(k, n);
    const r = Math.round(v * RANK_SCALE) / RANK_SCALE;
    rounded[k] = r;
    if (Number.isFinite(r)) finiteCount++;
  }
  const sorted = new Float64Array(finiteCount);
  let p = 0;
  for (let k = 0; k < n; k++) {
    const r = rounded[k];
    if (r === undefined) throw noItem(k, n);
    if (Number.isFinite(r)) sorted[p++] = r;
  }
  sorted.sort();
  const out = new Float64Array(n);
  const denom = 2 * finiteCount;
  for (let k = 0; k < n; k++) {
    const v = rounded[k];
    if (v === undefined) throw noItem(k, n);
    out[k] = Number.isFinite(v) ? (countBelow(sorted, v, false) + countBelow(sorted, v, true)) / denom : Number.NaN;
  }
  return out;
}

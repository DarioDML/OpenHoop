import { itemAt, noItem } from './guards';
import type { Night, Reason, Sample } from './types';

export function sortedUnique(samples: readonly Sample[]): readonly Sample[] {
  let ordered = true;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    if (a === undefined || b === undefined || b.t <= a.t) {
      ordered = false;
      break;
    }
  }
  if (ordered) return samples;
  const sorted = samples.slice().sort((a, b) => a.t - b.t);
  const out: Sample[] = [];
  let last = Number.NaN;
  for (const s of sorted) {
    if (s.t !== last) {
      out.push(s);
      last = s.t;
    }
  }
  return out;
}

export function lowerBound(sorted: readonly Sample[], t: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const s = sorted[mid];
    if (s !== undefined && s.t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface BeatRun {
  rr: number[];
  /** Beats that follow missing seconds, with how many seconds were missing. */
  gaps: Map<number, number>;
}

/** The beats in order. The band stores every second, so a jump in time means lost seconds; a jump of `splitS` or more starts a new run. */
export function beatRuns(samples: readonly Sample[], splitS = Number.POSITIVE_INFINITY): BeatRun[] {
  let run: BeatRun = { rr: [], gaps: new Map() };
  const runs = [run];
  let last: number | null = null;
  for (const s of samples) {
    const missing = last === null ? 0 : s.t - last - 1;
    last = s.t;
    if (missing >= splitS) {
      run = { rr: [], gaps: new Map() };
      runs.push(run);
    } else if (missing > 0) {
      run.gaps.set(run.rr.length, (run.gaps.get(run.rr.length) ?? 0) + missing);
    }
    for (const x of s.rr) run.rr.push(x);
  }
  return runs;
}

export function periodSlices(sorted: readonly Sample[], night: Night): Sample[][] {
  return night.periods.map((p) => sorted.slice(lowerBound(sorted, p.onset), lowerBound(sorted, p.offset + 1)));
}

export function nightSeconds(night: Night): number {
  let total = 0;
  for (const p of night.periods) total += p.offset - p.onset + 1;
  return total;
}

export function nightGuard(samples: readonly Sample[], night: Night): Reason | null {
  if (samples.length === 0) return 'no-data';
  if (night.periods.length === 0 || nightSeconds(night) <= 0) return 'no-sleep';
  return null;
}

export function median(sortedOrNot: readonly number[]): number | null {
  const k = sortedOrNot.length;
  if (k === 0) return null;
  if (k === 1) return sortedOrNot[0] ?? null;
  const v = new Float64Array(k);
  for (let i = 0; i < k; i++) {
    const x = sortedOrNot[i];
    if (x === undefined) throw noItem(i, k);
    v[i] = x;
  }
  v.sort();
  const mid = k >> 1;
  const hi = itemAt(v, mid);
  if ((k & 1) === 1) return hi;
  return (itemAt(v, mid - 1) + hi) / 2;
}

type Measured = Pick<Sample, 'steps'> & Partial<Pick<Sample, 'hr' | 'state' | 'motionG'>>;

/** A record the band sent while it was not on a wrist: every reading is empty. */
export function measuredNothing(s: Measured): boolean {
  return s.steps === null && s.hr === null && s.state === null && s.motionG === null;
}

export function isValidHr(hr: number | null): hr is number {
  return hr !== null && hr >= 25 && hr <= 230;
}

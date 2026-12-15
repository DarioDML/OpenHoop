import { sortedUnique } from './series';
import type { Sample } from './types';
import { zoneIndex } from './zones';
import type { ZoneFloors } from './zones';

export const HRR_EFFORT_RESERVE = 0.85;
export const HRR_PEAK_WINDOW_S = 30;
export const HRR_MEAN_WINDOW_S = 10;
export const HRR_OFFSETS_S = [60, 120] as const;
export const HRR_STILL_S = 120;
export const HRR_STILL_MOTION_G = 0.1;
export const HRR_MIN_COVERAGE = 0.95;
export const HRR_MIN_GAP_S = 300;
export const HRR_HARD_ZONE = 4;
export const HRR_HARD_ZONE_S = 180;
export const HRR_HARD_WINDOW_S = 600;

const COVERAGE_AFTER_S = 125;

export interface HrrEvent {
  stopT: number;
  peakHr: number;
  hrr60: number;
  hrr120: number;
}

class Prefix {
  readonly sums: Float64Array;
  constructor(values: ArrayLike<number>) {
    const sums = new Float64Array(values.length + 1);
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[i] ?? 0;
      sums[i + 1] = sum;
    }
    this.sums = sums;
  }
  over(from: number, to: number): number {
    const a = Math.max(0, Math.min(from, this.sums.length - 1));
    const b = Math.max(0, Math.min(to, this.sums.length - 1));
    return b > a ? (this.sums[b] ?? 0) - (this.sums[a] ?? 0) : 0;
  }
}

interface Grid {
  t0: number;
  length: number;
  hr: Prefix;
  hrCount: Prefix;
  hard: Prefix;
  motion: Prefix;
  motionCount: Prefix;
  stepCount: Prefix;
  stepChange: Prefix;
}

function grid(samples: readonly Sample[], rest: number, max: number, floors: ZoneFloors | null): Grid | null {
  const rows = sortedUnique(samples);
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) return null;
  const t0 = first.t;
  const length = last.t - t0 + 1;
  const hr = new Float64Array(length);
  const hrCount = new Uint8Array(length);
  const hard = new Uint8Array(length);
  const motion = new Float64Array(length);
  const motionCount = new Uint8Array(length);
  const stepCount = new Uint8Array(length);
  const stepChange = new Uint8Array(length);
  let previousSteps: number | null = null;
  for (const s of rows) {
    const i = s.t - t0;
    if (s.hr !== null && Number.isFinite(s.hr)) {
      hr[i] = s.hr;
      hrCount[i] = 1;
      if (zoneIndex(s.hr, rest, max, floors) >= HRR_HARD_ZONE) hard[i] = 1;
    }
    if (s.motionG !== null && Number.isFinite(s.motionG)) {
      motion[i] = s.motionG;
      motionCount[i] = 1;
    }
    if (s.steps !== null && Number.isFinite(s.steps)) {
      stepCount[i] = 1;
      if (previousSteps !== null && s.steps !== previousSteps) stepChange[i] = 1;
      previousSteps = s.steps;
    }
  }
  return {
    t0,
    length,
    hr: new Prefix(hr),
    hrCount: new Prefix(hrCount),
    hard: new Prefix(hard),
    motion: new Prefix(motion),
    motionCount: new Prefix(motionCount),
    stepCount: new Prefix(stepCount),
    stepChange: new Prefix(stepChange),
  };
}

function meanHr(g: Grid, from: number, to: number): number | null {
  const n = g.hrCount.over(from, to);
  return n > 0 ? g.hr.over(from, to) / n : null;
}

const STILL_NEED = HRR_MIN_COVERAGE * (HRR_STILL_S + 1);

function stillFlags(g: Grid): Uint8Array {
  const flags = new Uint8Array(g.length);
  const steps = g.stepCount.sums;
  const moved = g.motionCount.sums;
  const changes = g.stepChange.sums;
  const motion = g.motion.sums;
  for (let i = 0, end = HRR_STILL_S + 1; end <= g.length; i++, end++) {
    if ((steps[end] ?? 0) - (steps[i] ?? 0) < STILL_NEED) continue;
    const motionCount = (moved[end] ?? 0) - (moved[i] ?? 0);
    if (motionCount < STILL_NEED || (changes[end] ?? 0) - (changes[i] ?? 0) > 0) continue;
    if (((motion[end] ?? 0) - (motion[i] ?? 0)) / motionCount <= HRR_STILL_MOTION_G) flags[i] = 1;
  }
  return flags;
}

function eventAt(g: Grid, i: number, threshold: number): HrrEvent | null {
  const before = i - HRR_PEAK_WINDOW_S;
  if (before < 0 || i + COVERAGE_AFTER_S > g.length) return null;
  const covered = g.hrCount.over(before, i + COVERAGE_AFTER_S);
  if (covered < HRR_MIN_COVERAGE * (HRR_PEAK_WINDOW_S + COVERAGE_AFTER_S)) return null;
  const peak = meanHr(g, before, i);
  if (peak === null || peak < threshold) return null;
  const moved = g.stepChange.over(before, i) > 0 || (g.motionCount.over(before, i) > 0 && g.motion.over(before, i) / g.motionCount.over(before, i) > HRR_STILL_MOTION_G);
  if (!moved) return null;
  if (g.hard.over(i - HRR_HARD_WINDOW_S, i) < HRR_HARD_ZONE_S) return null;
  const half = HRR_MEAN_WINDOW_S / 2;
  const [first, second] = HRR_OFFSETS_S.map((offset) => meanHr(g, i + offset - half, i + offset + half));
  if (first === null || first === undefined || second === null || second === undefined) return null;
  return { stopT: g.t0 + i, peakHr: peak, hrr60: peak - first, hrr120: peak - second };
}

export function recoveryEvents(samples: readonly Sample[], rest: number, max: number, floors: ZoneFloors | null = null): HrrEvent[] {
  if (!Number.isFinite(rest) || !Number.isFinite(max) || max <= rest) return [];
  const g = grid(samples, rest, max, floors);
  if (g === null) return [];
  const threshold = rest + HRR_EFFORT_RESERVE * (max - rest);
  const out: HrrEvent[] = [];
  let next = 0;
  let wasStill = false;
  const flags = stillFlags(g);
  for (let i = 0; i < g.length; i++) {
    const isStill = flags[i] === 1;
    if (isStill && !wasStill && i >= next) {
      const event = eventAt(g, i, threshold);
      if (event !== null) {
        out.push(event);
        next = i + HRR_MIN_GAP_S;
      }
    }
    wasStill = isStill;
  }
  return out;
}

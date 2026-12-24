import { noItem } from './guards';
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

function rangeFloat(sums: Float64Array, from: number, to: number): number {
  const maxIdx = sums.length - 1;
  const a = from < 0 ? 0 : from > maxIdx ? maxIdx : from;
  const b = to < 0 ? 0 : to > maxIdx ? maxIdx : to;
  const high = sums[b];
  const low = sums[a];
  if (high === undefined || low === undefined) throw noItem(b, sums.length);
  return b > a ? high - low : 0;
}

function rangeInt(sums: Int32Array, from: number, to: number): number {
  const maxIdx = sums.length - 1;
  const a = from < 0 ? 0 : from > maxIdx ? maxIdx : from;
  const b = to < 0 ? 0 : to > maxIdx ? maxIdx : to;
  const high = sums[b];
  const low = sums[a];
  if (high === undefined || low === undefined) throw noItem(b, sums.length);
  return b > a ? high - low : 0;
}

interface Grid {
  t0: number;
  length: number;
  hr: Float64Array;
  hrCount: Int32Array;
  hard: Int32Array;
  motion: Float64Array;
  motionCount: Int32Array;
  stepCount: Int32Array;
  stepChange: Int32Array;
}

function grid(samples: readonly Sample[], rest: number, max: number, floors: ZoneFloors | null): Grid | null {
  const rows = sortedUnique(samples);
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) return null;
  const t0 = first.t;
  const length = last.t - t0 + 1;
  const hr = new Float64Array(length + 1);
  const hrCount = new Int32Array(length + 1);
  const hard = new Int32Array(length + 1);
  const motion = new Float64Array(length + 1);
  const motionCount = new Int32Array(length + 1);
  const stepCount = new Int32Array(length + 1);
  const stepChange = new Int32Array(length + 1);
  const reserve = max - rest;
  const monotonicFloors =
    floors !== null && floors[0] <= floors[1] && floors[1] <= floors[2] && floors[2] <= floors[3];
  const hardFloor = monotonicFloors ? floors[3] : 0;
  let previousSteps: number | null = null;
  for (let k = 0; k < rows.length; k++) {
    const s = rows[k];
    if (s === undefined) throw noItem(k, rows.length);
    const idx = s.t - t0 + 1;
    if (s.hr !== null && Number.isFinite(s.hr)) {
      hr[idx] = s.hr;
      hrCount[idx] = 1;
      const isHard =
        floors === null
          ? ((s.hr - rest) / reserve) * 100 >= 80
          : monotonicFloors
            ? s.hr >= hardFloor
            : zoneIndex(s.hr, rest, max, floors) >= HRR_HARD_ZONE;
      if (isHard) hard[idx] = 1;
    }
    if (s.motionG !== null && Number.isFinite(s.motionG)) {
      motion[idx] = s.motionG;
      motionCount[idx] = 1;
    }
    if (s.steps !== null && Number.isFinite(s.steps)) {
      stepCount[idx] = 1;
      if (previousSteps !== null && s.steps !== previousSteps) stepChange[idx] = 1;
      previousSteps = s.steps;
    }
  }
  let hrSum = 0;
  let hrCountSum = 0;
  let hardSum = 0;
  let motionSum = 0;
  let motionCountSum = 0;
  let stepCountSum = 0;
  let stepChangeSum = 0;
  for (let i = 1; i <= length; i++) {
    const beat = hr[i];
    const beats = hrCount[i];
    const isHard = hard[i];
    const move = motion[i];
    const moves = motionCount[i];
    const steps = stepCount[i];
    const changes = stepChange[i];
    if (beat === undefined || beats === undefined || isHard === undefined || move === undefined || moves === undefined || steps === undefined || changes === undefined) {
      throw noItem(i, length + 1);
    }
    hrSum += beat;
    hr[i] = hrSum;
    hrCountSum += beats;
    hrCount[i] = hrCountSum;
    hardSum += isHard;
    hard[i] = hardSum;
    motionSum += move;
    motion[i] = motionSum;
    motionCountSum += moves;
    motionCount[i] = motionCountSum;
    stepCountSum += steps;
    stepCount[i] = stepCountSum;
    stepChangeSum += changes;
    stepChange[i] = stepChangeSum;
  }
  return { t0, length, hr, hrCount, hard, motion, motionCount, stepCount, stepChange };
}

function meanHr(g: Grid, from: number, to: number): number | null {
  const n = rangeInt(g.hrCount, from, to);
  return n > 0 ? rangeFloat(g.hr, from, to) / n : null;
}

const STILL_NEED = HRR_MIN_COVERAGE * (HRR_STILL_S + 1);

function stillFlags(g: Grid): Uint8Array {
  const flags = new Uint8Array(g.length);
  const steps = g.stepCount;
  const moved = g.motionCount;
  const changes = g.stepChange;
  const motion = g.motion;
  for (let i = 0, end = HRR_STILL_S + 1; end <= g.length; i++, end++) {
    const stepsTo = steps[end];
    const stepsFrom = steps[i];
    const movedTo = moved[end];
    const movedFrom = moved[i];
    if (stepsTo === undefined || stepsFrom === undefined || movedTo === undefined || movedFrom === undefined) throw noItem(end, steps.length);
    if (stepsTo - stepsFrom < STILL_NEED) continue;
    const motionCount = movedTo - movedFrom;
    if (motionCount < STILL_NEED) continue;
    const changesTo = changes[end];
    const changesFrom = changes[i];
    const motionTo = motion[end];
    const motionFrom = motion[i];
    if (changesTo === undefined || changesFrom === undefined || motionTo === undefined || motionFrom === undefined) throw noItem(end, changes.length);
    if (changesTo - changesFrom > 0) continue;
    if ((motionTo - motionFrom) / motionCount <= HRR_STILL_MOTION_G) flags[i] = 1;
  }
  return flags;
}

function eventAt(g: Grid, i: number, threshold: number): HrrEvent | null {
  const before = i - HRR_PEAK_WINDOW_S;
  if (before < 0 || i + COVERAGE_AFTER_S > g.length) return null;
  const covered = rangeInt(g.hrCount, before, i + COVERAGE_AFTER_S);
  if (covered < HRR_MIN_COVERAGE * (HRR_PEAK_WINDOW_S + COVERAGE_AFTER_S)) return null;
  const peak = meanHr(g, before, i);
  if (peak === null || peak < threshold) return null;
  const mc = rangeInt(g.motionCount, before, i);
  const moved =
    rangeInt(g.stepChange, before, i) > 0 ||
    (mc > 0 && rangeFloat(g.motion, before, i) / mc > HRR_STILL_MOTION_G);
  if (!moved) return null;
  if (rangeInt(g.hard, i - HRR_HARD_WINDOW_S, i) < HRR_HARD_ZONE_S) return null;
  const half = HRR_MEAN_WINDOW_S / 2;
  const first = meanHr(g, i + HRR_OFFSETS_S[0] - half, i + HRR_OFFSETS_S[0] + half);
  if (first === null) return null;
  const second = meanHr(g, i + HRR_OFFSETS_S[1] - half, i + HRR_OFFSETS_S[1] + half);
  if (second === null) return null;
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

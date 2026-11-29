import { CADENCE_BRISK_SPM, minuteCadence } from './cadence';
import { sortedUnique } from './series';
import type { Sample } from './types';
import { zoneSeconds } from './zones';
import type { ZoneFloors } from './zones';

export const WORKOUT_MIN_S = 600;
export const WORKOUT_MAX_GAP_S = 120;
export const WORKOUT_RESERVE_FRACTION = 0.5;
export const WORKOUT_CADENCE_SHARE = 0.5;
export const WORKOUT_MOTION_RATIO = 2;
export const WORKOUT_MOTION_FLOOR_G = 0.015;

const MINUTE_S = 60;

export interface Workout {
  start: number;
  end: number;
  zoneSeconds: number[];
  avgHr: number;
  maxHr: number;
}

export type WorkoutTrigger = 'hr+cadence' | 'hr+motion' | 'hr' | 'cadence';

export interface WorkoutV2 extends Workout {
  trigger: WorkoutTrigger;
  possible: boolean;
}

function heartRateSpans(rows: readonly Sample[], rest: number, max: number): [number, number][] {
  const spans: [number, number][] = [];
  for (const s of rows) {
    if (s.hr === null || (s.hr - rest) / (max - rest) < WORKOUT_RESERVE_FRACTION) continue;
    const last = spans[spans.length - 1];
    if (last !== undefined && s.t - last[1] - 1 <= WORKOUT_MAX_GAP_S) last[1] = s.t;
    else spans.push([s.t, s.t]);
  }
  return spans.filter(([start, end]) => end - start + 1 >= WORKOUT_MIN_S);
}

function between(rows: readonly Sample[], start: number, end: number): Sample[] {
  return rows.filter((r) => r.t >= start && r.t <= end);
}

function workoutOf(rows: readonly Sample[], start: number, end: number, rest: number, max: number, floors: ZoneFloors | null): Workout | null {
  const hrs: number[] = [];
  for (const r of rows) if (r.hr !== null) hrs.push(r.hr);
  if (hrs.length === 0) return null;
  let sum = 0;
  let peak = -Infinity;
  for (const h of hrs) {
    sum += h;
    if (h > peak) peak = h;
  }
  return { start, end, zoneSeconds: zoneSeconds(hrs, rest, max, floors), avgHr: sum / hrs.length, maxHr: peak };
}

export function detectWorkouts(samples: Sample[], rest: number, max: number, floors: ZoneFloors | null = null): Workout[] {
  if (!Number.isFinite(rest) || !Number.isFinite(max) || max <= rest) return [];
  const rows = sortedUnique(samples);
  const out: Workout[] = [];
  for (const [start, end] of heartRateSpans(rows, rest, max)) {
    const w = workoutOf(between(rows, start, end), start, end, rest, max, floors);
    if (w !== null) out.push(w);
  }
  return out;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? null) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function motionOf(rows: readonly Sample[]): number[] {
  const out: number[] = [];
  for (const r of rows) if (r.motionG !== null && Number.isFinite(r.motionG)) out.push(r.motionG);
  return out;
}

function inSleep(t: number, sleepSpans: readonly { start: number; end: number }[]): boolean {
  return sleepSpans.some((s) => t >= s.start && t <= s.end);
}

function briskShare(rows: readonly Sample[], start: number, end: number): number {
  const cadence = minuteCadence(rows, start, end + 1);
  if (cadence.length === 0) return 0;
  return cadence.filter((spm) => spm !== null && spm >= CADENCE_BRISK_SPM).length / cadence.length;
}

function cadenceSpans(rows: readonly Sample[]): [number, number][] {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) return [];
  const origin = Math.floor(first.t / MINUTE_S) * MINUTE_S;
  const runs: [number, number][] = [];
  minuteCadence(rows, origin, last.t + 1).forEach((spm, k) => {
    if (spm === null || spm < CADENCE_BRISK_SPM) return;
    const minute = origin + k * MINUTE_S;
    const previous = runs[runs.length - 1];
    if (previous !== undefined && minute - previous[1] - MINUTE_S <= WORKOUT_MAX_GAP_S) previous[1] = minute;
    else runs.push([minute, minute]);
  });
  const out: [number, number][] = [];
  for (const [from, to] of runs) {
    if (to + MINUTE_S - from < WORKOUT_MIN_S) continue;
    const inside = between(rows, from, to + MINUTE_S - 1);
    const a = inside[0];
    const b = inside[inside.length - 1];
    if (a !== undefined && b !== undefined) out.push([a.t, b.t]);
  }
  return out;
}

export function detectWorkoutsV2(
  samples: Sample[],
  rest: number,
  max: number,
  floors: ZoneFloors | null,
  sleepSpans: readonly { start: number; end: number }[],
): WorkoutV2[] {
  if (!Number.isFinite(rest) || !Number.isFinite(max) || max <= rest) return [];
  const rows = sortedUnique(samples);
  const awakeMedian = median(motionOf(rows.filter((r) => !inSleep(r.t, sleepSpans))));
  const hrSpans = heartRateSpans(rows, rest, max);
  const out: WorkoutV2[] = [];
  for (const [start, end] of hrSpans) {
    const inside = between(rows, start, end);
    const w = workoutOf(inside, start, end, rest, max, floors);
    if (w === null) continue;
    const motion = median(motionOf(inside));
    const moving = motion !== null && awakeMedian !== null && motion >= WORKOUT_MOTION_RATIO * awakeMedian && motion >= WORKOUT_MOTION_FLOOR_G;
    const trigger: WorkoutTrigger = briskShare(rows, start, end) >= WORKOUT_CADENCE_SHARE ? 'hr+cadence' : moving ? 'hr+motion' : 'hr';
    out.push({ ...w, trigger, possible: trigger === 'hr' });
  }
  for (const [start, end] of cadenceSpans(rows)) {
    if (hrSpans.some(([a, b]) => start <= b && end >= a)) continue;
    const w = workoutOf(between(rows, start, end), start, end, rest, max, floors);
    if (w !== null) out.push({ ...w, trigger: 'cadence', possible: false });
  }
  return out.sort((a, b) => a.start - b.start);
}

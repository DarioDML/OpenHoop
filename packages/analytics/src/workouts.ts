import { CADENCE_BRISK_SPM, minuteCadence } from './cadence';
import { sortedUnique } from './series';
import type { Sample } from './types';
import { zoneSeconds } from './zones';
import type { ZoneFloors } from './zones';

/**
 * Automatic workouts, OpenHoop's own method (parity C).
 *
 * Version 1 (`detectWorkouts`): every second at or above 50 % of heart rate reserve, joined across gaps of at most
 * 120 s, for at least 10 minutes. 50 % of reserve sits in the middle of the moderate band (40-59 % of reserve) of
 * Garber CE et al., Med Sci Sports Exerc 2011;43(7):1334-1359.
 *
 * Version 3 (`detectWorkoutsV2`) forms bouts from two signals. A heart-rate piece is a version-1 stretch of any length.
 * A cadence piece is a run of brisk minutes (at least 100 steps a minute, the moderate-walking threshold of
 * Tudor-Locke C et al., Br J Sports Med 2018;52(12):776-788) with at most two missing minutes between them. Pieces of
 * either kind that overlap or touch are one active run. Two runs are joined when the gap between them is at most
 * 300 s and no longer than either run, and no sleep period falls in it: 300 s is our own choice, the length of a
 * traffic light, a drink or a change of exercise, and the "no longer than either run" rule keeps a short burst from
 * pulling a quiet stretch into a workout. A bout is kept when it lasts at least 10 minutes and at least 60 % of its
 * seconds lie in a piece (also our own choice); otherwise it is split at its longest gap and each side is tried again,
 * so a stretch that version 1 found on its own is never lost. Seconds inside a sleep period never count.
 *
 * Trigger: a bout without a heart-rate piece is `cadence`. A bout whose heart-rate pieces add up to less than
 * 10 minutes but that has a cadence piece needed the steps and is `hr+cadence`. Otherwise brisk cadence on at least
 * half its minutes gives `hr+cadence`, median wrist motion at least twice the day's awake median and at least
 * 0.015 g gives `hr+motion`, and heart rate alone is `hr`, a possible workout for the user to confirm.
 *
 * Version 4 adds a kind from the per-minute step cadence over the bout's whole minutes that have a step count. When at
 * least 60 % of those minutes are at a running cadence the bout is `running`; when at least 60 % are brisk walking
 * (at least 100 steps a minute, below the running line) it is `walking`; otherwise, or with fewer than 10 such minutes,
 * or for a possible workout, it has no kind. Tudor-Locke 2018 puts moderate walking at 100 and vigorous walking at
 * about 130 steps a minute and gives no running threshold. The running line of 140 steps a minute is our own choice:
 * it sits above vigorous walking, which brisk walkers rarely pass, and below ordinary running cadence, which sits
 * well above it. The 60 % share is also our own choice, so a walk with a short jog or a run with walking breaks takes
 * the kind that filled it, and a bout that is half one and half the other gets none.
 */

export const WORKOUT_MIN_S = 600;
export const WORKOUT_MAX_GAP_S = 120;
export const WORKOUT_RESERVE_FRACTION = 0.5;
export const WORKOUT_CADENCE_SHARE = 0.5;
export const WORKOUT_MOTION_RATIO = 2;
export const WORKOUT_MOTION_FLOOR_G = 0.015;
export const WORKOUT_MERGE_GAP_S = 300;
export const WORKOUT_ACTIVE_SHARE = 0.6;
export const WORKOUT_RUN_SPM = 140;
export const WORKOUT_KIND_SHARE = 0.6;

const MINUTE_S = 60;
const WORKOUT_KIND_MIN_MINUTES = WORKOUT_MIN_S / MINUTE_S;

export interface Workout {
  start: number;
  end: number;
  zoneSeconds: number[];
  avgHr: number;
  maxHr: number;
}

export type WorkoutTrigger = 'hr+cadence' | 'hr+motion' | 'hr' | 'cadence';

export type WorkoutKind = 'running' | 'walking';

export interface WorkoutV2 extends Workout {
  trigger: WorkoutTrigger;
  possible: boolean;
  kind: WorkoutKind | null;
}

interface Span {
  start: number;
  end: number;
}

interface Piece extends Span {
  kind: 'hr' | 'cadence';
}

interface Run extends Span {
  pieces: Piece[];
}

type Awake = (t: number) => boolean;

const always: Awake = () => true;

function length(s: Span): number {
  return s.end - s.start + 1;
}

function heartRateRuns(rows: readonly Sample[], rest: number, max: number, awake: Awake): Span[] {
  const spans: Span[] = [];
  let broken = false;
  for (const s of rows) {
    if (!awake(s.t)) {
      broken = true;
      continue;
    }
    if (s.hr === null || (s.hr - rest) / (max - rest) < WORKOUT_RESERVE_FRACTION) continue;
    const last = spans[spans.length - 1];
    if (last !== undefined && !broken && s.t - last.end - 1 <= WORKOUT_MAX_GAP_S) last.end = s.t;
    else spans.push({ start: s.t, end: s.t });
    broken = false;
  }
  return spans;
}

function heartRateSpans(rows: readonly Sample[], rest: number, max: number): [number, number][] {
  return heartRateRuns(rows, rest, max, always)
    .filter((s) => length(s) >= WORKOUT_MIN_S)
    .map((s) => [s.start, s.end]);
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

function inSleep(t: number, sleepSpans: readonly Span[]): boolean {
  return sleepSpans.some((s) => t >= s.start && t <= s.end);
}

function sleepWithin(from: number, to: number, sleepSpans: readonly Span[]): boolean {
  return sleepSpans.some((s) => s.start <= to && s.end >= from);
}

function briskShare(rows: readonly Sample[], start: number, end: number): number {
  const cadence = minuteCadence(rows, start, end + 1);
  if (cadence.length === 0) return 0;
  return cadence.filter((spm) => spm !== null && spm >= CADENCE_BRISK_SPM).length / cadence.length;
}

function kindOf(rows: readonly Sample[], start: number, end: number): WorkoutKind | null {
  const whole = Math.floor((end - start + 1) / MINUTE_S);
  const measured = minuteCadence(rows, start, start + whole * MINUTE_S).filter((spm): spm is number => spm !== null);
  if (measured.length < WORKOUT_KIND_MIN_MINUTES) return null;
  const running = measured.filter((spm) => spm >= WORKOUT_RUN_SPM).length;
  const walking = measured.filter((spm) => spm >= CADENCE_BRISK_SPM && spm < WORKOUT_RUN_SPM).length;
  if (running >= WORKOUT_KIND_SHARE * measured.length) return 'running';
  if (walking >= WORKOUT_KIND_SHARE * measured.length) return 'walking';
  return null;
}

function cadenceRuns(rows: readonly Sample[], sleepSpans: readonly Span[]): Span[] {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) return [];
  const origin = Math.floor(first.t / MINUTE_S) * MINUTE_S;
  const runs: Span[] = [];
  let broken = false;
  minuteCadence(rows, origin, last.t + 1).forEach((spm, k) => {
    const minute = origin + k * MINUTE_S;
    if (sleepWithin(minute, minute + MINUTE_S - 1, sleepSpans)) {
      broken = true;
      return;
    }
    if (spm === null || spm < CADENCE_BRISK_SPM) return;
    const previous = runs[runs.length - 1];
    if (previous !== undefined && !broken && minute - previous.end - MINUTE_S <= WORKOUT_MAX_GAP_S) previous.end = minute;
    else runs.push({ start: minute, end: minute });
    broken = false;
  });
  const out: Span[] = [];
  for (const run of runs) {
    const inside = between(rows, run.start, run.end + MINUTE_S - 1);
    const a = inside[0];
    const b = inside[inside.length - 1];
    if (a !== undefined && b !== undefined) out.push({ start: a.t, end: b.t });
  }
  return out;
}

function activeRuns(pieces: readonly Piece[]): Run[] {
  const runs: Run[] = [];
  for (const p of [...pieces].sort((a, b) => a.start - b.start)) {
    const last = runs[runs.length - 1];
    if (last !== undefined && p.start <= last.end + 1) {
      last.end = Math.max(last.end, p.end);
      last.pieces.push(p);
    } else runs.push({ start: p.start, end: p.end, pieces: [p] });
  }
  return runs;
}

function chains(runs: readonly Run[], sleepSpans: readonly Span[]): Run[][] {
  const out: Run[][] = [];
  for (const run of runs) {
    const chain = out[out.length - 1];
    const previous = chain?.[chain.length - 1];
    const gap = previous === undefined ? Infinity : run.start - previous.end - 1;
    const joins =
      chain !== undefined &&
      previous !== undefined &&
      gap <= WORKOUT_MERGE_GAP_S &&
      gap <= length(previous) &&
      gap <= length(run) &&
      !sleepWithin(previous.end + 1, run.start - 1, sleepSpans);
    if (joins) chain.push(run);
    else out.push([run]);
  }
  return out;
}

function bouts(chain: readonly Run[]): Run[][] {
  const first = chain[0];
  const last = chain[chain.length - 1];
  if (first === undefined || last === undefined) return [];
  const total = last.end - first.start + 1;
  if (total < WORKOUT_MIN_S) return [];
  const covered = chain.reduce((sum, r) => sum + length(r), 0);
  if (covered / total >= WORKOUT_ACTIVE_SHARE) return [[...chain]];
  let split = 1;
  let widest = -Infinity;
  for (let i = 1; i < chain.length; i++) {
    const gap = (chain[i]?.start ?? 0) - (chain[i - 1]?.end ?? 0);
    if (gap > widest) {
      widest = gap;
      split = i;
    }
  }
  return [...bouts(chain.slice(0, split)), ...bouts(chain.slice(split))];
}

function covered(pieces: readonly Piece[], kind: Piece['kind']): number {
  return pieces.filter((p) => p.kind === kind).reduce((sum, p) => sum + length(p), 0);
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
  const awake: Awake = (t) => !inSleep(t, sleepSpans);
  const awakeMedian = median(motionOf(rows.filter((r) => awake(r.t))));
  const pieces: Piece[] = [
    ...heartRateRuns(rows, rest, max, awake).map((s): Piece => ({ ...s, kind: 'hr' })),
    ...cadenceRuns(rows, sleepSpans).map((s): Piece => ({ ...s, kind: 'cadence' })),
  ];
  const out: WorkoutV2[] = [];
  for (const chain of chains(activeRuns(pieces), sleepSpans)) {
    for (const bout of bouts(chain)) {
      const start = bout[0]?.start;
      const end = bout[bout.length - 1]?.end;
      if (start === undefined || end === undefined) continue;
      const inside = between(rows, start, end);
      const w = workoutOf(inside, start, end, rest, max, floors);
      if (w === null) continue;
      const parts = bout.flatMap((r) => r.pieces);
      const hrS = covered(parts, 'hr');
      const cadenceS = covered(parts, 'cadence');
      let trigger: WorkoutTrigger;
      if (hrS === 0) trigger = 'cadence';
      else if (cadenceS > 0 && hrS < WORKOUT_MIN_S) trigger = 'hr+cadence';
      else if (briskShare(rows, start, end) >= WORKOUT_CADENCE_SHARE) trigger = 'hr+cadence';
      else {
        const motion = median(motionOf(inside));
        const moving = motion !== null && awakeMedian !== null && motion >= WORKOUT_MOTION_RATIO * awakeMedian && motion >= WORKOUT_MOTION_FLOOR_G;
        trigger = moving ? 'hr+motion' : 'hr';
      }
      const possible = trigger === 'hr';
      out.push({ ...w, trigger, possible, kind: possible ? null : kindOf(rows, start, end) });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

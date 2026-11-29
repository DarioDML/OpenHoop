import { STAGE_EPOCH_S } from './stages';
import { ALGO, fail, succeed } from './types';
import type { Outcome, Sample } from './types';

export const SRI_WINDOW_DAYS = 7;
export const SRI_MIN_PAIRS = 7_200;
export const SRI_MIN_SAMPLES_PER_MINUTE = 30;

const MINUTE_S = 60;
const DAY_MIN = 1_440;
const WINDOW_MIN = SRI_WINDOW_DAYS * DAY_MIN;
const MIN_SPAN_MIN = (SRI_MIN_PAIRS / DAY_MIN + 1) * DAY_MIN;
const MISSING = -1;
const FUTURE_DAYS_MAX = SRI_WINDOW_DAYS + 1;

export const SRI_MAX_PAIRS = WINDOW_MIN;

export type SleepStateRun = readonly [start: number, end: number, asleep: 0 | 1];

export interface StateInputs {
  samples: readonly Sample[];
  periods: readonly { onset: number; offset: number }[];
  wakeEpochs: readonly number[];
  offWrist: (t: number) => boolean;
  from: number;
  to: number;
}

export function sleepStateRuns(i: StateInputs): SleepStateRun[] {
  const first = Math.ceil(i.from / MINUTE_S) * MINUTE_S;
  const count = Math.max(0, Math.ceil((i.to - first) / MINUTE_S));
  const seen = new Uint8Array(count);
  for (const s of i.samples) {
    if (s.hr === null && s.state === null) continue;
    const k = Math.floor((s.t - first) / MINUTE_S);
    if (k >= 0 && k < count && seen[k] !== undefined && seen[k] < 255) seen[k] += 1;
  }
  const inSleep = new Uint8Array(count);
  for (const p of i.periods) {
    const lo = Math.max(0, Math.ceil((p.onset - first) / MINUTE_S));
    const hi = Math.min(count - 1, Math.floor((p.offset - first) / MINUTE_S));
    for (let k = lo; k <= hi; k++) inSleep[k] = 1;
  }
  const wakeS = new Uint8Array(count);
  for (const e of i.wakeEpochs) {
    for (let t = e; t < e + STAGE_EPOCH_S; ) {
      const k = Math.floor((t - first) / MINUTE_S);
      const next = Math.min(e + STAGE_EPOCH_S, first + (k + 1) * MINUTE_S);
      if (k >= 0 && k < count && wakeS[k] !== undefined) wakeS[k] += next - t;
      t = next;
    }
  }
  const runs: [number, number, 0 | 1][] = [];
  for (let k = 0; k < count; k++) {
    const start = first + k * MINUTE_S;
    if ((seen[k] ?? 0) < SRI_MIN_SAMPLES_PER_MINUTE || i.offWrist(start)) continue;
    const asleep: 0 | 1 = inSleep[k] === 1 && (wakeS[k] ?? 0) <= MINUTE_S / 2 ? 1 : 0;
    const last = runs[runs.length - 1];
    if (last !== undefined && last[1] === start && last[2] === asleep) last[1] = start + MINUTE_S;
    else runs.push([start, start + MINUTE_S, asleep]);
  }
  return runs;
}

function minuteStates(runs: readonly SleepStateRun[], fromMin: number, length: number): Int8Array {
  const states = new Int8Array(length).fill(MISSING);
  for (const [start, end, asleep] of runs) {
    const lo = Math.max(0, Math.ceil(start / MINUTE_S) - fromMin);
    const hi = Math.min(length, Math.ceil(end / MINUTE_S) - fromMin);
    for (let k = lo; k < hi; k++) states[k] = asleep;
  }
  return states;
}

function countPairs(states: Int8Array, from: number, to: number): { pairs: number; same: number } {
  let pairs = 0;
  let same = 0;
  for (let k = Math.max(from, DAY_MIN); k < to; k++) {
    const now = states[k] ?? MISSING;
    const before = states[k - DAY_MIN] ?? MISSING;
    if (now === MISSING || before === MISSING) continue;
    pairs++;
    if (now === before) same++;
  }
  return { pairs, same };
}

export function regularityPairs(runs: readonly SleepStateRun[], windowEnd: number): { pairs: number; same: number } {
  const endMin = Math.floor(windowEnd / MINUTE_S);
  const states = minuteStates(runs, endMin - WINDOW_MIN - DAY_MIN, WINDOW_MIN + DAY_MIN);
  return countPairs(states, DAY_MIN, WINDOW_MIN + DAY_MIN);
}

export function sleepRegularity(runs: readonly SleepStateRun[], windowEnd: number): Outcome<number> {
  const endMin = Math.floor(windowEnd / MINUTE_S);
  const earliest = runs.reduce((min, r) => Math.min(min, r[0] / MINUTE_S), Number.POSITIVE_INFINITY);
  if (earliest > endMin - MIN_SPAN_MIN) return fail('needs-history', ALGO.sleepRegularity);
  const { pairs, same } = regularityPairs(runs, windowEnd);
  if (pairs < SRI_MIN_PAIRS) return fail('low-coverage', ALGO.sleepRegularity);
  return succeed(200 * (same / pairs - 0.5), pairs / SRI_MAX_PAIRS, ALGO.sleepRegularity);
}

export function sleepRegularityDaysNeeded(runs: readonly SleepStateRun[], windowEnd: number): number {
  const endMin = Math.floor(windowEnd / MINUTE_S);
  const fromMin = endMin - WINDOW_MIN - DAY_MIN;
  const length = WINDOW_MIN + DAY_MIN + FUTURE_DAYS_MAX * DAY_MIN;
  const states = minuteStates(runs, fromMin, length);
  states.fill(0, endMin - fromMin);
  for (let days = 1; days < FUTURE_DAYS_MAX; days++) {
    const to = WINDOW_MIN + DAY_MIN + days * DAY_MIN;
    if (countPairs(states, to - WINDOW_MIN, to).pairs >= SRI_MIN_PAIRS) return days;
  }
  return FUTURE_DAYS_MAX;
}

import { SRI_MIN_PAIRS, SRI_WINDOW_DAYS, regularityPairs, sleepRegularityDaysNeeded, type SleepStateRun } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';
import { regularityRuns, regularityWindowEnd } from '@openhoop/core/regularity';

import { mainNightSpan } from './dailyDerived';
import { addDays } from './derived';

export type RegularityView = { value: number } | { reason: string; daysNeeded: number | null };

export type RegularitySegmentKind = 'asleep' | 'awake' | 'missing';

export interface RegularitySegment {
  from: number;
  to: number;
  kind: RegularitySegmentKind;
}

export interface RegularityRow {
  day: string;
  segments: RegularitySegment[];
  hasData: boolean;
}

export type RegularityCause = 'late' | 'early' | 'lateWake' | 'earlyWake' | 'nap' | 'other';

export type RegularityNote =
  | { kind: 'missing'; day: string; offWrist: boolean }
  | { kind: 'causes'; causes: readonly { day: string; cause: RegularityCause }[] };

export interface DayRange {
  from: string;
  to: string;
}

export interface RegularityCard {
  view: RegularityView;
  rows: RegularityRow[];
  missingDays: string[];
  note: RegularityNote | null;
  previous: number | null;
  have: number;
  need: number;
  expectedDay: string | null;
  range: DayRange;
  previousRange: DayRange;
}

const DAY_MIN = 1_440;
const MINUTE_S = 60;
const NOTE_MIN_MINUTES = 30;
const SHIFT_MIN_MINUTES = 60;
const NOTE_MAX_CAUSES = 2;
const RUN_DAYS = SRI_WINDOW_DAYS + 3;
const MISSING = -1;
const FUTURE = -2;
const BUILDING_REASONS: readonly string[] = ['needs-history', 'low-coverage'];

export const REGULARITY_NEED_DAYS = SRI_MIN_PAIRS / DAY_MIN;

export function regularityInputs(days: readonly DayRecord[], index: number): { runs: SleepStateRun[]; windowEnd: number } | null {
  const day = days[index];
  if (day === undefined) return null;
  const windowEnd = regularityWindowEnd(day.start, day.sleep.periods);
  return { runs: regularityRuns(days.slice(0, index), day.sleep.stateRuns ?? [], windowEnd), windowEnd };
}

export function regularityView(days: readonly DayRecord[], index: number): RegularityView {
  const stored = days[index]?.sleep.regularity;
  if (stored === undefined) return { reason: 'no-data', daysNeeded: null };
  if (stored.value !== null) return { value: stored.value };
  const reason = stored.reason ?? 'no-data';
  const inputs = BUILDING_REASONS.includes(reason) ? regularityInputs(days, index) : null;
  return { reason, daysNeeded: inputs === null ? null : sleepRegularityDaysNeeded(inputs.runs, inputs.windowEnd) };
}

function localNoon(day: string, tzOffsetS: number): number {
  return Date.parse(`${day}T12:00:00Z`) / 1000 - tzOffsetS;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? null) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function minuteStates(runs: readonly SleepStateRun[], fromS: number, minutes: number, dataEndS: number): Int8Array {
  const states = new Int8Array(minutes).fill(MISSING);
  const fromMin = fromS / MINUTE_S;
  for (const [start, end, asleep] of runs) {
    const lo = Math.max(0, Math.ceil(start / MINUTE_S - fromMin));
    const hi = Math.min(minutes, Math.ceil(end / MINUTE_S - fromMin));
    for (let k = lo; k < hi; k++) states[k] = asleep;
  }
  const futureFrom = Math.max(0, Math.ceil(dataEndS / MINUTE_S - fromMin));
  for (let k = futureFrom; k < minutes; k++) if (states[k] === MISSING) states[k] = FUTURE;
  return states;
}

function kindOf(state: number): RegularitySegmentKind | null {
  if (state === 1) return 'asleep';
  if (state === 0) return 'awake';
  return state === MISSING ? 'missing' : null;
}

function segmentsOf(states: Int8Array, offset: number): RegularitySegment[] {
  const out: RegularitySegment[] = [];
  let k = 0;
  while (k < DAY_MIN) {
    const kind = kindOf(states[offset + k] ?? FUTURE);
    let end = k + 1;
    while (end < DAY_MIN && kindOf(states[offset + end] ?? FUTURE) === kind) end++;
    if (kind !== null) out.push({ from: k / DAY_MIN, to: end / DAY_MIN, kind });
    k = end;
  }
  return out;
}

function deviations(states: Int8Array, rows: number): number[] {
  const out = new Array<number>(rows).fill(0);
  for (let m = 0; m < DAY_MIN; m++) {
    let asleep = 0;
    let awake = 0;
    for (let r = 0; r < rows; r++) {
      const s = states[(r + 1) * DAY_MIN + m];
      if (s === 1) asleep++;
      else if (s === 0) awake++;
    }
    if (asleep === awake) continue;
    const majority = asleep > awake ? 1 : 0;
    for (let r = 0; r < rows; r++) {
      const s = states[(r + 1) * DAY_MIN + m];
      if ((s === 0 || s === 1) && s !== majority) out[r] = (out[r] ?? 0) + 1;
    }
  }
  return out;
}

function causeOf(row: string, rowFrom: number, byDay: ReadonlyMap<string, DayRecord>, typical: { onset: number | null; offset: number | null }, naps: readonly number[]): { day: string; cause: RegularityCause } {
  const record = byDay.get(row);
  const night = record === undefined ? null : mainNightSpan(record);
  if (night !== null) {
    const onset = (night.onset - rowFrom) / MINUTE_S;
    const offset = (night.offset + 1 - rowFrom) / MINUTE_S;
    if (typical.onset !== null && Math.abs(onset - typical.onset) >= SHIFT_MIN_MINUTES) return { day: addDays(row, -1), cause: onset > typical.onset ? 'late' : 'early' };
    if (typical.offset !== null && Math.abs(offset - typical.offset) >= SHIFT_MIN_MINUTES) return { day: row, cause: offset > typical.offset ? 'lateWake' : 'earlyWake' };
  }
  const nap = naps.find((t) => t >= rowFrom && t < rowFrom + DAY_MIN * MINUTE_S);
  if (nap !== undefined) return { day: nap < rowFrom + (DAY_MIN / 2) * MINUTE_S ? addDays(row, -1) : row, cause: 'nap' };
  return { day: row, cause: 'other' };
}

function offWristAllDay(record: DayRecord | undefined): boolean {
  const worn = record?.worn;
  if (record === undefined || worn === undefined || worn.value === null || worn.coverage === null) return false;
  return worn.coverage >= 0.5 && worn.value < (record.end - record.start) / 2;
}

export function regularityCard(days: readonly DayRecord[], index: number): RegularityCard {
  const day = days[index];
  const key = day?.day ?? '1970-01-01';
  const tz = day?.tzOffsetS ?? 0;
  const view = regularityView(days, index);
  const keys = Array.from({ length: SRI_WINDOW_DAYS }, (_, i) => addDays(key, i - (SRI_WINDOW_DAYS - 1)));
  const nearby = days.slice(Math.max(0, index - RUN_DAYS), index + 1);
  const byDay = new Map(nearby.map((d) => [d.day, d]));
  const runs = nearby.flatMap((d) => d.sleep.stateRuns ?? []);
  const dataEnd = runs.reduce((max, r) => Math.max(max, r[1]), Number.NEGATIVE_INFINITY);
  const first = localNoon(addDays(key, -SRI_WINDOW_DAYS - 1), tz);
  const states = minuteStates(runs, first, (SRI_WINDOW_DAYS + 1) * DAY_MIN, dataEnd);

  const rows = keys.map((row, r): RegularityRow => {
    const segments = segmentsOf(states, (r + 1) * DAY_MIN);
    return { day: row, segments, hasData: segments.some((s) => s.kind !== 'missing') };
  });
  const missingDays = keys.filter((k) => (byDay.get(k)?.sleep.stateRuns ?? []).length === 0);

  let note: RegularityNote | null = null;
  if ('value' in view) {
    const lastMissing = missingDays[missingDays.length - 1];
    if (lastMissing !== undefined) {
      note = { kind: 'missing', day: lastMissing, offWrist: offWristAllDay(byDay.get(lastMissing)) };
    } else {
      const rowFrom = (r: number): number => first + (r + 1) * DAY_MIN * MINUTE_S;
      const spans = keys.map((k, r) => {
        const record = byDay.get(k);
        const night = record === undefined ? null : mainNightSpan(record);
        return night === null ? null : { onset: (night.onset - rowFrom(r)) / MINUTE_S, offset: (night.offset + 1 - rowFrom(r)) / MINUTE_S };
      });
      const typical = {
        onset: median(spans.flatMap((s) => (s === null ? [] : [s.onset]))),
        offset: median(spans.flatMap((s) => (s === null ? [] : [s.offset]))),
      };
      const naps = nearby.flatMap((d) => d.sleep.periods.filter((p) => p.nap).map((p) => p.onset));
      const causes = deviations(states, SRI_WINDOW_DAYS)
        .map((minutes, r) => ({ minutes, r }))
        .filter((d) => d.minutes >= NOTE_MIN_MINUTES)
        .sort((a, b) => b.minutes - a.minutes)
        .slice(0, NOTE_MAX_CAUSES)
        .map((d) => causeOf(keys[d.r] ?? key, rowFrom(d.r), byDay, typical, naps));
      note = causes.length === 0 ? null : { kind: 'causes', causes };
    }
  }

  const inputs = regularityInputs(days, index);
  const have = inputs === null ? 0 : Math.floor(regularityPairs(inputs.runs, inputs.windowEnd).pairs / DAY_MIN);
  const current = index === days.length - 1;
  const expectedDay = 'daysNeeded' in view && view.daysNeeded !== null && current ? addDays(key, view.daysNeeded) : null;
  const previousKey = addDays(key, -SRI_WINDOW_DAYS);
  return {
    view,
    rows,
    missingDays,
    note,
    previous: days.find((d) => d.day === previousKey)?.sleep.regularity?.value ?? null,
    have,
    need: REGULARITY_NEED_DAYS,
    expectedDay,
    range: { from: keys[0] ?? key, to: key },
    previousRange: { from: addDays(key, -2 * SRI_WINDOW_DAYS + 1), to: previousKey },
  };
}

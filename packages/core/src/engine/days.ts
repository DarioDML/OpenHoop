import { sortedUnique } from '@openhoop/analytics';
import type { Interval, Sample } from '@openhoop/analytics';
import { plausibleDay } from '../plausibility';
import type { DayRecord, SleepEdit } from '../store/types';
import { tzOffsetsBetween } from '../tzTimeline';
import { DAY_S, dayNumber, localDayIndex } from './calendar';
import { engineContext, newestTime } from './context';
import type { EngineContext, EngineSettings } from './context';
import { computeDay, dayWindow } from './day';
import type { ComputedDay, DayWindow } from './day';
import type { WearChange } from './wear';

export interface ComputeDaysInput extends EngineSettings {
  /** One reading per second; `samplesFromRows` makes them from stored rows. The newest one is the engine's "now". */
  samples: readonly Sample[];
  /** The phone's time, when it is known. Readings dated later are left out: a clock was wrong when they were made. */
  nowS?: number;
  /** Leave out the days that ended before this time. The days before the first computed one come from `history`. */
  from?: number;
  history?: readonly DayRecord[];
  edits?: readonly SleepEdit[];
  wear?: readonly WearChange[];
  activities?: readonly Interval[];
}

/** The dates a reading at this time can belong to, wherever the wearer was around it. */
export function datesAround(ctx: EngineContext, unixS: number): { first: number; last: number } {
  const offsets = tzOffsetsBetween(ctx.zones, unixS - DAY_S, unixS + DAY_S);
  return { first: localDayIndex(unixS, Math.min(...offsets)) - 1, last: localDayIndex(unixS, Math.max(...offsets)) + 1 };
}

/** The first day to calculate again: the first affected one, or an earlier stored day that reaches into it. */
export function firstToCompute(affected: DayWindow, before: readonly DayRecord[]): number {
  return before.filter((d) => d.end > affected.start).reduce((first, d) => Math.min(first, dayNumber(d.day)), affected.index);
}

/** Every day of a set of readings, in date order: the calculation of `recomputeDays` without a store. */
export function computeDays(input: ComputeDaysInput): ComputedDay[] {
  const samples = sortedUnique(input.samples);
  const first = samples[0];
  const newest = samples[samples.length - 1];
  if (first === undefined || newest === undefined) return [];
  const edits = input.edits ?? [];
  const last = newestTime(newest.t, edits, input.nowS);
  if (first.t > last) return [];
  const ctx = engineContext(input, {
    first: first.t,
    last,
    edits,
    wear: input.wear ?? [],
    activities: input.activities ?? [],
    skewedChunks: new Set(),
  });
  ctx.blocks.fill(samples);

  const from = Math.max(input.from ?? first.t, first.t);
  let index = datesAround(ctx, from).first;
  let affected = dayWindow(ctx, index);
  while (affected.start <= ctx.last && (affected.end <= affected.start || affected.end <= from)) affected = dayWindow(ctx, ++index);
  const before = (input.history ?? []).filter((d) => dayNumber(d.day) < index);
  index = firstToCompute(affected, before);
  const history = before.filter((d) => dayNumber(d.day) < index).map(plausibleDay);
  const out: ComputedDay[] = [];
  for (; ; index++) {
    const window = dayWindow(ctx, index);
    if (window.start > ctx.last) return out;
    if (window.end <= window.start) continue;
    const day = computeDay(ctx, window, history);
    if (day === null) continue;
    out.push(day);
    history.push(plausibleDay(day.record));
  }
}

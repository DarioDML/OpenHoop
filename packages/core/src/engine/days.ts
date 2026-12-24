import { sortedUnique } from '@openhoop/analytics';
import type { Interval, Sample } from '@openhoop/analytics';
import { plausibleDay } from '../plausibility';
import type { DayRecord, SleepEdit } from '../store/types';
import { localDayIndex } from './calendar';
import { engineContext, newestTime } from './context';
import type { EngineSettings } from './context';
import { computeDay, dayWindow } from './day';
import type { ComputedDay } from './day';
import type { WearChange } from './wear';

export interface ComputeDaysInput extends EngineSettings {
  /** One reading per second; `samplesFromRows` makes them from stored rows. The newest one is the engine's "now". */
  samples: readonly Sample[];
  /** Leave out the days that ended before this time. The days before the first computed one come from `history`. */
  from?: number;
  history?: readonly DayRecord[];
  edits?: readonly SleepEdit[];
  wear?: readonly WearChange[];
  activities?: readonly Interval[];
}

/** Every day of a set of readings, in date order: the calculation of `recomputeDays` without a store. */
export function computeDays(input: ComputeDaysInput): ComputedDay[] {
  const samples = sortedUnique(input.samples);
  const first = samples[0];
  const newest = samples[samples.length - 1];
  if (first === undefined || newest === undefined) return [];
  const edits = input.edits ?? [];
  const ctx = engineContext(input, {
    first: first.t,
    last: newestTime(newest.t, edits),
    edits,
    wear: input.wear ?? [],
    activities: input.activities ?? [],
    skewedChunks: new Set(),
  });
  ctx.blocks.fill(samples);

  const from = Math.max(input.from ?? first.t, first.t);
  const out: ComputedDay[] = [];
  let history: DayRecord[] | null = null;
  for (let index = localDayIndex(from, ctx.tz) - 1; ; index++) {
    const window = dayWindow(ctx, index);
    if (window.start > ctx.last) return out;
    if (window.end <= window.start || window.end <= from) continue;
    history ??= (input.history ?? []).filter((d) => d.day < window.key).map(plausibleDay);
    const day = computeDay(ctx, window, history);
    if (day === null) continue;
    out.push(day);
    history.push(plausibleDay(day.record));
  }
}

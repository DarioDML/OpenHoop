import { groupNights, sleepPeriods, withBedTime, withStillLeadIn, withoutAwakeTails } from '@openhoop/analytics';
import type { Night, Sample, SleepPeriod } from '@openhoop/analytics';
import { applySleepEdits, editsTouching } from '../sleepEdits';
import type { MergedSleepPeriod } from '../sleepEdits';
import type { SleepRole } from '../store/types';
import { MAIN_NIGHT_LATEST_TOD_S, MAIN_NIGHT_SCAN_AFTER_S } from '../thresholds';
import { localDayStart, nightOffsetS, timeOfDay, tzOffsetsBetween } from '../tzTimeline';
import type { TzTimeline } from '../tzTimeline';
import type { Span } from './blocks';
import { DAY_S, localDayIndex } from './calendar';
import type { EngineContext, MainNight } from './context';
import { phaseAt } from './wear';

const SCAN_BEFORE_S = 12 * 3_600;
const SCAN_AFTER_S = MAIN_NIGHT_SCAN_AFTER_S;

type NightRole = SleepRole | null;

function nightRole(night: Night<SleepPeriod & { role?: SleepRole }>): NightRole {
  if (night.periods.some((p) => p.role === 'main')) return 'main';
  return night.periods.some((p) => p.role === 'nap') ? 'nap' : null;
}

export function pickMainNight<P extends SleepPeriod & { role?: SleepRole }>(nights: Night<P>[], index: number, zones: TzTimeline): Night<P> | null {
  let best: Night<P> | null = null;
  let bestPromoted = false;
  for (const night of nights) {
    const tz = nightOffsetS(zones, night.offset);
    if (localDayIndex(night.offset, tz) !== index) continue;
    const role = nightRole(night);
    if (role === 'nap') continue;
    const promoted = role === 'main';
    if (!promoted && timeOfDay(night.offset, tz) >= MAIN_NIGHT_LATEST_TOD_S) continue;
    if (bestPromoted && !promoted) continue;
    if (best === null || (promoted && !bestPromoted) || night.asleepS > best.asleepS) {
      best = night;
      bestPromoted = promoted;
    }
  }
  return best;
}

function withoutOffWristSleep(ctx: EngineContext, samples: Sample[]): Sample[] {
  if (ctx.wear.length === 0) return samples;
  const lookup = phaseAt(ctx.wear);
  return samples.map((s) => (s.state === 'SLEEP' && lookup(s.t) === 'off' ? { ...s, state: null } : s));
}

export function mergedPeriods(ctx: EngineContext, samples: Sample[], { from, to }: Span, before: Sample[] = []): MergedSleepPeriod[] {
  const guarded = withoutOffWristSleep(ctx, samples);
  const sleep = withStillLeadIn(withoutAwakeTails(sleepPeriods(guarded), guarded), guarded);
  const detected = withBedTime(sleep, before.length === 0 ? guarded : [...before, ...guarded]);
  return applySleepEdits(detected, editsTouching(ctx.edits, from, to), guarded);
}

export function nightsOf(periods: MergedSleepPeriod[]): MainNight[] {
  return groupNights(periods.filter((p) => p.source !== 'manual' || p.role === 'main'));
}

/** The end of the readings that can decide a date's main night. */
export function nightScanEnd(ctx: EngineContext, index: number): number {
  return index * DAY_S - Math.min(...tzOffsetsBetween(ctx.zones, (index - 2) * DAY_S, (index + 2) * DAY_S)) + SCAN_AFTER_S;
}

/** The readings that decide a date's main night, or null when they are already judged or there are none. */
export function nightScan(ctx: EngineContext, index: number): Span | null {
  if (ctx.mains.has(index)) return null;
  const offsets = tzOffsetsBetween(ctx.zones, (index - 2) * DAY_S, (index + 2) * DAY_S);
  const from = Math.max(index * DAY_S - Math.max(...offsets) - SCAN_BEFORE_S, ctx.first);
  const to = Math.min(nightScanEnd(ctx, index), ctx.last + 1);
  return from < to ? { from, to } : null;
}

export function mainNightOf(ctx: EngineContext, index: number): MainNight | null {
  const cached = ctx.mains.get(index);
  if (cached !== undefined) return cached;
  const span = nightScan(ctx, index);
  const found = span === null ? null : pickMainNight(nightsOf(mergedPeriods(ctx, ctx.blocks.read(span, false).samples, span)), index, ctx.zones);
  ctx.mains.set(index, found);
  return found;
}

function ownStart(ctx: EngineContext, index: number): number {
  return mainNightOf(ctx, index)?.onset ?? localDayStart(ctx.zones, index);
}

/**
 * The dates whose main night can decide where a day starts. After a jump back over the date line a night can end on the
 * date before the last one, so near a change no day may start before the two before it.
 */
export function startingNights(ctx: EngineContext, index: number): number[] {
  const nearChange = tzOffsetsBetween(ctx.zones, (index - 4) * DAY_S, (index + 3) * DAY_S).length > 1;
  return nearChange ? [index, index - 1, index - 2] : [index];
}

export function dayStart(ctx: EngineContext, index: number): number {
  return Math.max(...startingNights(ctx, index).map((i) => ownStart(ctx, i)));
}

/** Readings before this time are not needed again once day `index` is done and ended at `end`. */
export function doneBefore(ctx: EngineContext, index: number, end: number): number {
  return Math.min(end, localDayStart(ctx.zones, index + 2) - SCAN_BEFORE_S);
}

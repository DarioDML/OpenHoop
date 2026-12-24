import { UNDATED_BEFORE_S } from './clockDrift';
import { MAIN_NIGHT_LATEST_TOD_S } from './thresholds';
import type { DayRecord, Store } from './store/types';

const DAY_S = 86_400;
const HOUR_S = 3_600;
const MAX_OFFSET_S = 18 * HOUR_S;
const CLOCK_CHANGE_SEARCH_DAYS = 14;
const ZONE_NOTICED_WITHIN_S = 6 * HOUR_S;
const EARLIEST_DAY = '0000-01-01';
const LATEST_DAY = '9999-12-31';

/** The offset the phone had from this moment on. */
export interface TzChange {
  from: number;
  offsetS: number;
}

/** Changes in time order. The first offset also counts for everything before it. */
export type TzTimeline = readonly TzChange[];

export type OffsetAt = (unixS: number) => number;

type SettingsStore = Pick<Store, 'getSetting' | 'setSetting'>;

export function tzTimelineKey(deviceId: number): string {
  return `tz.timeline.${deviceId}`;
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function changeOf(value: unknown): TzChange | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [from, offsetS]: unknown[] = value;
  if (typeof from !== 'number' || typeof offsetS !== 'number') return null;
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(offsetS) || Math.abs(offsetS) > MAX_OFFSET_S) return null;
  return { from, offsetS };
}

export function parseTzTimeline(text: string | null): TzChange[] | null {
  const parsed = text === null ? null : readJson(text);
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  const out: TzChange[] = [];
  for (const value of parsed) {
    const change = changeOf(value);
    const last = out[out.length - 1];
    if (change === null || (last !== undefined && change.from <= last.from)) return null;
    out.push(change);
  }
  return out;
}

export function serializeTzTimeline(timeline: TzTimeline): string {
  return JSON.stringify(timeline.map((change) => [change.from, change.offsetS]));
}

export async function loadTzTimeline(store: SettingsStore, deviceId: number): Promise<TzChange[] | null> {
  return parseTzTimeline(await store.getSetting(tzTimelineKey(deviceId)));
}

export function tzOffsetAt(timeline: TzTimeline, unixS: number): number {
  let offsetS = timeline[0]?.offsetS ?? 0;
  for (const change of timeline) {
    if (change.from > unixS) break;
    offsetS = change.offsetS;
  }
  return offsetS;
}

export function tzOffsetsBetween(timeline: TzTimeline, from: number, to: number): number[] {
  return [tzOffsetAt(timeline, from), ...timeline.filter((change) => change.from > from && change.from <= to).map((change) => change.offsetS)];
}

export function timeOfDay(unixS: number, tzOffsetS: number): number {
  return (((unixS + tzOffsetS) % DAY_S) + DAY_S) % DAY_S;
}

/** The zone a night was slept in. The phone may notice a new zone only after waking, so a night that would end too late is also tried in the zone noticed soon after. */
export function nightOffsetS(zones: TzTimeline, wake: number): number {
  const own = tzOffsetAt(zones, wake);
  if (timeOfDay(wake, own) < MAIN_NIGHT_LATEST_TOD_S) return own;
  const noticed = tzOffsetAt(zones, wake + ZONE_NOTICED_WITHIN_S);
  return timeOfDay(wake, noticed) < MAIN_NIGHT_LATEST_TOD_S ? noticed : own;
}

/** The offsets for the bed time and the wake time of a night; they differ when the clocks changed during it. */
export function nightOffsets(zones: TzTimeline, onset: number, wake: number): { onsetTzS: number; offsetTzS: number } {
  const offsetTzS = nightOffsetS(zones, wake);
  return { onsetTzS: offsetTzS === tzOffsetAt(zones, wake) ? tzOffsetAt(zones, onset) : offsetTzS, offsetTzS };
}

/** The moment from which the local date is never again before this day, so later days never start before earlier ones. */
export function localDayStart(timeline: TzTimeline, dayIndex: number): number {
  const limit = dayIndex * DAY_S;
  for (let i = timeline.length - 1; i > 0; i--) {
    const change = timeline[i];
    if (change === undefined || change.from >= limit - change.offsetS) continue;
    return Math.min(limit - change.offsetS, timeline[i + 1]?.from ?? Number.POSITIVE_INFINITY);
  }
  return Math.min(limit - (timeline[0]?.offsetS ?? 0), timeline[1]?.from ?? Number.POSITIVE_INFINITY);
}

export function tzTimelineOfDays(days: readonly Pick<DayRecord, 'start' | 'tzOffsetS'>[]): TzChange[] {
  const out: TzChange[] = [];
  for (const { start, tzOffsetS } of days) {
    const last = out[out.length - 1];
    if (last === undefined || (start > last.from && tzOffsetS !== last.offsetS)) out.push({ from: start, offsetS: tzOffsetS });
  }
  return out;
}

/** A clock change at home has a known moment; after a trip only the moment it was noticed is known. */
function changedAt(last: TzChange, nowS: number, offsetAt: OffsetAt): number {
  const current = offsetAt(nowS);
  for (let day = 1; day <= CLOCK_CHANGE_SEARCH_DAYS; day++) {
    let before = nowS - day * DAY_S;
    if (offsetAt(before) === current) continue;
    if (offsetAt(before) !== last.offsetS) return nowS;
    let after = before + DAY_S;
    while (after - before > 1) {
      const middle = Math.floor((before + after) / 2);
      if (offsetAt(middle) === current) after = middle;
      else before = middle;
    }
    return after > last.from ? after : nowS;
  }
  return nowS;
}

/** A change noted under a wrong phone date lies in the future and would hide every later one. It only goes when all stored days lie before now; otherwise the date of today may be the wrong one. */
function withoutFutureChanges(timeline: TzChange[], days: readonly Pick<DayRecord, 'start'>[], nowS: number): TzChange[] {
  const newest = days.reduce<number | null>((latest, day) => Math.max(latest ?? day.start, day.start), null);
  return newest === null || newest > nowS ? timeline : timeline.filter((change) => change.from <= nowS);
}

/**
 * Remembers the phone's offset when it changed. Without a history yet, the stored days give it first, so this has to run
 * before those days are calculated again.
 */
export async function noteTzOffset(store: Pick<Store, 'getSetting' | 'setSetting' | 'listDays'>, deviceId: number, nowS: number, offsetAt: OffsetAt): Promise<void> {
  const stored = await loadTzTimeline(store, deviceId);
  const known = stored?.at(-1);
  const days = known === undefined || known.from > nowS ? await store.listDays(deviceId, EARLIEST_DAY, LATEST_DAY) : [];
  const timeline =
    stored === null ? tzTimelineOfDays(days.filter((day) => day.start <= nowS || nowS < UNDATED_BEFORE_S)) : withoutFutureChanges(stored, days, nowS);
  const removed = stored !== null && timeline.length < stored.length;
  const last = timeline[timeline.length - 1];
  const offsetS = offsetAt(nowS);
  const changed = last === undefined || (last.offsetS !== offsetS && nowS > last.from);
  if (changed) timeline.push({ from: last === undefined ? nowS : changedAt(last, nowS, offsetAt), offsetS });
  if (changed || removed || stored === null) await store.setSetting(tzTimelineKey(deviceId), serializeTzTimeline(timeline));
}

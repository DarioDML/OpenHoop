import { subtractIntervals, totalSeconds } from '@openhoop/analytics';

import { unixToIsoDate } from '@/lib/dates';

import { dayEntries, dayStrength, sameStrengthSession, type ActivityEntry, type StrengthItem } from '../activities';
import { vendorActivityType } from '../vendorExport/activityType';
import type { LookBackSources, StoryDay, StorySession } from './types';

interface Window {
  owner: string;
  start: number;
  end: number;
}

function ownedSeconds(windows: readonly Window[]): Map<string, number> {
  const sorted = [...windows].sort((a, b) => a.start - b.start || a.end - b.end);
  const owned = new Map<string, number>();
  sorted.forEach((window, index) => {
    const earlier = sorted.slice(0, index);
    const seconds = totalSeconds(subtractIntervals(window, earlier));
    owned.set(window.owner, (owned.get(window.owner) ?? 0) + seconds);
  });
  return owned;
}

function bandDaySessions(entries: readonly ActivityEntry[], strength: readonly StrengthItem[], day: string, distances: ReadonlyMap<number, number>): StorySession[] {
  const windows: Window[] = [];
  const separate: ActivityEntry[] = [];
  for (const entry of entries) {
    const matched = sameStrengthSession(entry, strength);
    if (matched === null) {
      separate.push(entry);
      windows.push({ owner: entry.key, start: entry.start, end: entry.end });
    } else {
      windows.push({ owner: matched.key, start: entry.start, end: entry.end });
    }
  }
  for (const item of strength) windows.push({ owner: item.key, start: item.start, end: item.end });
  const owned = ownedSeconds(windows);
  const sessions: StorySession[] = separate.map((entry) => ({
    key: entry.key,
    day,
    start: entry.start,
    end: entry.end,
    kind: entry.type ?? 'other',
    countedS: owned.get(entry.key) ?? 0,
    source: 'training',
    distanceM: entry.id === null ? null : (distances.get(entry.id) ?? null),
  }));
  for (const item of strength) {
    sessions.push({ key: item.key, day, start: item.start, end: item.end, kind: 'strength', countedS: owned.get(item.key) ?? 0, source: 'training', distanceM: null });
  }
  return sessions;
}

function importedSessions(sources: LookBackSources, storyDays: readonly StoryDay[]): StorySession[] {
  const bandMeasured = new Set(storyDays.filter((d) => d.source === 'band' && d.measured).map((d) => d.day));
  const byDay = new Map<string, StorySession[]>();
  for (const workout of sources.vendor.workouts) {
    const day = unixToIsoDate(workout.startT, workout.tzOffsetS);
    if (bandMeasured.has(day)) continue;
    const list = byDay.get(day) ?? [];
    list.push({
      key: `i:${workout.startT}`,
      day,
      start: workout.startT,
      end: workout.endT,
      kind: vendorActivityType(workout.activity),
      countedS: 0,
      source: 'imported',
      distanceM: null,
    });
    byDay.set(day, list);
  }
  const out: StorySession[] = [];
  for (const list of byDay.values()) {
    const owned = ownedSeconds(list.map((s) => ({ owner: s.key, start: s.start, end: s.end })));
    for (const session of list) out.push({ ...session, countedS: owned.get(session.key) ?? 0 });
  }
  return out;
}

export function storySessions(sources: LookBackSources, storyDays: readonly StoryDay[], distances: ReadonlyMap<number, number>): StorySession[] {
  const out: StorySession[] = [];
  const bandDays = new Set<string>();
  for (const day of sources.days) {
    bandDays.add(day.day);
    out.push(...bandDaySessions(dayEntries(sources.days, day, sources.activities), dayStrength(sources.strength, day.day), day.day, distances));
  }
  const strengthOnly = new Set(sources.strength.filter((s) => s.endedAt !== null && !bandDays.has(s.day)).map((s) => s.day));
  for (const day of strengthOnly) out.push(...bandDaySessions([], dayStrength(sources.strength, day), day, distances));
  out.push(...importedSessions(sources, storyDays));
  return out.sort((a, b) => a.start - b.start);
}

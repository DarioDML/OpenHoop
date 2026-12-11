import type { StrengthSession } from '@openhoop/core';

import { addDays, weekStart } from '../derived';
import { sessionTotals } from '../strength';
import { dayCount, meanOf } from './periods';
import { kindTimes } from './slides';
import { LOOK_BACK, type Slide, type StorySession, type StoryDay, type StorySource, type WeekValues } from './types';

export function nightsSlide(days: readonly StoryDay[], firstDay: string, lastDay: string): Slide | null {
  const byDay = new Map(days.map((d) => [d.day, d.asleepS]));
  const nights = Array.from({ length: dayCount(firstDay, lastDay) }, (_, index) => {
    const day = addDays(firstDay, index);
    return { day, asleepS: byDay.get(day) ?? null };
  });
  const slept = nights.flatMap((n) => (n.asleepS === null ? [] : [{ day: n.day, asleepS: n.asleepS }]));
  const first = slept[0];
  if (first === undefined) return null;
  let longest = first;
  let shortest = first;
  for (const night of slept) {
    if (night.asleepS > longest.asleepS) longest = night;
    if (night.asleepS < shortest.asleepS) shortest = night;
  }
  return {
    kind: 'nights',
    meanS: meanOf(slept.map((n) => n.asleepS)),
    nights,
    longest,
    shortest,
    missing: nights.filter((n) => n.asleepS === null).map((n) => n.day),
  };
}

function averageOf(values: readonly number[]): number | null {
  return values.length === 0 ? null : meanOf(values);
}

export function weeksSlide(days: readonly StoryDay[], firstDay: string, lastDay: string): Slide | null {
  const byWeek = new Map<string, StoryDay[]>();
  for (const day of days) {
    if (!day.measured || day.day < firstDay || day.day > lastDay) continue;
    const start = weekStart(day.day);
    byWeek.set(start, [...(byWeek.get(start) ?? []), day]);
  }
  const weeks = [...byWeek.entries()].filter(([, members]) => members.length >= LOOK_BACK.minWeekDays).sort((a, b) => a[0].localeCompare(b[0]));
  const first = weeks[0];
  const latest = weeks[weeks.length - 1];
  if (first === undefined || latest === undefined || first[0] === latest[0]) return null;
  const mean = (members: readonly StoryDay[], pick: (d: StoryDay) => number | null, source: StorySource | null): number | null =>
    averageOf(members.filter((d) => source === null || d.source === source).flatMap((d) => pick(d) ?? []));
  const sources: StorySource[] = ['band', 'imported'];
  const pair = (pick: (d: StoryDay) => number | null): [number | null, number | null] => {
    for (const source of sources) {
      const one = mean(first[1], pick, source);
      const two = mean(latest[1], pick, source);
      if (one !== null && two !== null) return [one, two];
    }
    return [null, null];
  };
  const [sleepFirst, sleepLatest] = pair((d) => d.asleepS);
  const [hrFirst, hrLatest] = pair((d) => d.restingHr);
  const row = (start: string, members: readonly StoryDay[], sleepS: number | null, restingHr: number | null): WeekValues => ({
    start,
    index: (dayCount(first[0], start) - 1) / 7 + 1,
    sleepS,
    restingHr,
    steps: mean(members, (d) => d.steps, null),
  });
  return { kind: 'weeks', first: row(first[0], first[1], sleepFirst, hrFirst), latest: row(latest[0], latest[1], sleepLatest, hrLatest) };
}

export function sessionsSlide(sessions: readonly StorySession[], strength: readonly StrengthSession[], year: number): Slide | null {
  const inYear = sessions.filter((s) => s.day.startsWith(`${year}-`));
  if (inYear.length === 0) return null;
  const finished = strength.filter((s) => s.endedAt !== null && s.day.startsWith(`${year}-`));
  return {
    kind: 'sessions',
    count: inYear.length,
    kinds: kindTimes(inYear),
    imported: inYear.some((x) => x.source === 'imported'),
    strengthSets: finished.reduce((sum, s) => sum + sessionTotals(s.sets).sets, 0),
    strengthSessions: finished.length,
  };
}

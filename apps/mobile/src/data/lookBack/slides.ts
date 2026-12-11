import type { MuscleGroup, StrengthSession } from '@openhoop/core';

import { ACTIVITY_TYPES, type ActivityType } from '../activityDerived';
import { stdev, weekStart } from '../derived';
import { clockFromNoon } from '../periodReport';
import { MUSCLE_GROUPS, sessionTotals, workingSets } from '../strength';
import { firstLastMonths, meanOf, medianOf, monthOfDay, monthlyMeans, yearPeriod } from './periods';
import { LOOK_BACK, type CompareValue, type KindTime, type LookBackInput, type MonthValue, type OtherWayValue, type Slide, type SourceMix, type StoryDay, type StorySession } from './types';

export function sourceMix(days: readonly StoryDay[]): SourceMix {
  const band = days.some((d) => d.source === 'band');
  const imported = days.some((d) => d.source === 'imported');
  if (band && imported) return 'both';
  return imported ? 'imported' : 'band';
}

export function openingSlide(measured: readonly StoryDay[], periodDays: number): Slide {
  return { kind: 'opening', measured: measured.length, periodDays, source: sourceMix(measured) };
}

export function shortOpeningSlide(measured: readonly StoryDay[], since: string, spanDays: number, slides: number): Slide {
  return { kind: 'shortOpening', spanDays, since, measured: measured.length, slides };
}

export function closeSlide(measured: number, slides: number, short: boolean): Slide {
  return { kind: 'close', measured, slides, short };
}

const BED_ROUND_MIN = 5;

export function sleepSlide(days: readonly StoryDay[]): Slide | null {
  const nights = days.flatMap((d) => (d.asleepS === null ? [] : [d.asleepS]));
  if (nights.length === 0) return null;
  const totalS = nights.reduce((sum, v) => sum + v, 0);
  const months = monthlyMeans(days, (d) => d.asleepS);
  let longestMonth = 1;
  let best = -1;
  months.forEach((value, index) => {
    if (value !== null && value > best) {
      best = value;
      longestMonth = index + 1;
    }
  });
  return { kind: 'sleep', totalS, nights: nights.length, meanS: totalS / nights.length, months, longestMonth };
}

export function bedtimeSlide(days: readonly StoryDay[]): Slide | null {
  const points = days.flatMap((d) => (d.bedFromNoonMin === null ? [] : [{ day: d.day, fromNoonMin: d.bedFromNoonMin }]));
  if (points.length < LOOK_BACK.minMonthNights) return null;
  const medianMin = clockFromNoon(Math.round(medianOf(points.map((p) => p.fromNoonMin))));
  const moved = firstLastMonths(days, (d) => d.bedFromNoonMin, LOOK_BACK.minMonthNights, medianOf);
  const shift = moved === null ? null : { first: moved.first.month, last: moved.last.month, minutes: Math.round((moved.last.value - moved.first.value) / BED_ROUND_MIN) * BED_ROUND_MIN };
  return { kind: 'bedtime', medianMin, points, shift };
}

const TOP_KINDS = 3;

export function kindTimes(sessions: readonly StorySession[]): KindTime[] {
  const seconds = new Map<ActivityType, number>();
  for (const session of sessions) seconds.set(session.kind, (seconds.get(session.kind) ?? 0) + session.countedS);
  const ranked = [...seconds.entries()].sort((a, b) => b[1] - a[1] || ACTIVITY_TYPES.indexOf(a[0]) - ACTIVITY_TYPES.indexOf(b[0]));
  const top = ranked.slice(0, TOP_KINDS).map(([kind, s]): KindTime => ({ kind, seconds: s }));
  const rest = ranked.slice(TOP_KINDS).reduce((sum, [, s]) => sum + s, 0);
  if (ranked.length <= TOP_KINDS) return top;
  const other = top.find((k) => k.kind === 'other');
  if (other !== undefined) return top.map((k) => (k === other ? { kind: 'other', seconds: k.seconds + rest } : k));
  return [...top, { kind: 'other', seconds: rest }];
}

export function trainingSlide(sessions: readonly StorySession[], days: readonly StoryDay[], year: number): Slide | null {
  const inYear = sessions.filter((s) => s.day.startsWith(`${year}-`));
  if (inYear.length === 0) return null;
  return {
    kind: 'training',
    totalS: inYear.reduce((sum, s) => sum + s.countedS, 0),
    sessions: inYear.length,
    kinds: kindTimes(inYear),
    imported: inYear.some((s) => s.source === 'imported'),
    source: sourceMix(days.filter((d) => d.measured)),
  };
}

export function strengthSlide(strength: readonly StrengthSession[], year: number): Slide | null {
  const finished = strength.filter((s) => s.endedAt !== null && s.day.startsWith(`${year}-`)).sort((a, b) => a.startedAt - b.startedAt);
  if (finished.length < LOOK_BACK.minStrengthSessions) return null;
  const months = Array.from({ length: 12 }, () => 0);
  const muscles = new Map<MuscleGroup, number>();
  let sets = 0;
  let heaviest: { exerciseName: string; weightKg: number; reps: number; day: string } | null = null;
  for (const session of finished) {
    const working = workingSets(session.sets);
    sets += sessionTotals(session.sets).sets;
    months[monthOfDay(session.day) - 1] = (months[monthOfDay(session.day) - 1] ?? 0) + working.length;
    for (const set of working) {
      muscles.set(set.muscle, (muscles.get(set.muscle) ?? 0) + 1);
      const beats = heaviest === null || set.weightKg > heaviest.weightKg || (set.weightKg === heaviest.weightKg && set.reps > heaviest.reps);
      if (beats) heaviest = { exerciseName: set.exerciseName, weightKg: set.weightKg, reps: set.reps, day: session.day };
    }
  }
  if (heaviest === null) return null;
  let topMuscle: MuscleGroup = MUSCLE_GROUPS[0];
  let topCount = -1;
  for (const muscle of MUSCLE_GROUPS) {
    const count = muscles.get(muscle) ?? 0;
    if (count > topCount) {
      topCount = count;
      topMuscle = muscle;
    }
  }
  return { kind: 'strength', sets, months, topMuscle, heaviest };
}

export function loadSlide(days: readonly StoryDay[]): Slide | null {
  const byWeek = new Map<string, StoryDay[]>();
  for (const day of days) {
    if (!day.measured) continue;
    const start = weekStart(day.day);
    byWeek.set(start, [...(byWeek.get(start) ?? []), day]);
  }
  const weeks: Array<{ start: string; mean: number }> = [];
  for (const [start, members] of [...byWeek.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (members.length < LOOK_BACK.minWeekDays) continue;
    const loads = members.flatMap((d) => (d.load === null ? [] : [d.load]));
    if (loads.length > 0) weeks.push({ start, mean: meanOf(loads) });
  }
  const best = weeks.reduce<{ start: string; mean: number } | null>((top, week) => (top === null || week.mean > top.mean ? week : top), null);
  if (best === null) return null;
  const yearLoads = days.flatMap((d) => (d.load === null ? [] : [d.load]));
  return { kind: 'load', weekStart: best.start, weekMean: best.mean, yearMean: meanOf(yearLoads), weeks };
}

export function hrvSlide(days: readonly StoryDay[]): Slide | null {
  const moved = firstLastMonths(days, (d) => d.hrvMs, LOOK_BACK.minMonthNights);
  if (moved === null) return null;
  return { kind: 'hrv', first: moved.first, last: moved.last, months: moved.perMonth };
}

interface OtherWayCheck {
  value: OtherWayValue;
  worse: 'up' | 'down';
  pick: (d: StoryDay) => number | null;
}

function trainingByDay(sessions: readonly StorySession[]): Map<string, number> {
  const seconds = new Map<string, number>();
  for (const session of sessions) seconds.set(session.day, (seconds.get(session.day) ?? 0) + session.countedS);
  return seconds;
}

export function otherWaySlide(days: readonly StoryDay[], sessions: readonly StorySession[]): Slide | null {
  const trained = trainingByDay(sessions);
  const checks: OtherWayCheck[] = [
    { value: 'restingHr', worse: 'up', pick: (d) => d.restingHr },
    { value: 'sleep', worse: 'down', pick: (d) => d.asleepS },
    { value: 'steps', worse: 'down', pick: (d) => d.steps },
    { value: 'training', worse: 'down', pick: (d) => (d.measured ? (trained.get(d.day) ?? 0) : null) },
  ];
  const items: Array<{ value: OtherWayValue; first: MonthValue; last: MonthValue }> = [];
  let months: Array<number | null> = [];
  for (const check of checks) {
    const moved = firstLastMonths(days, check.pick, LOOK_BACK.minMonthNights);
    if (moved === null) continue;
    const change = moved.last.value - moved.first.value;
    const wentWorse = check.worse === 'up' ? change > 0 : change < 0;
    const spread = stdev(
      days.filter((d) => d.source === moved.first.source && (monthOfDay(d.day) === moved.first.month || monthOfDay(d.day) === moved.last.month)).map(check.pick),
    );
    if (!wentWorse || spread === null || Math.abs(change) <= spread) continue;
    if (items.length === 0) months = moved.perMonth;
    items.push({ value: check.value, first: moved.first, last: moved.last });
  }
  if (items.length === 0) return null;
  return { kind: 'otherWay', items, months };
}

interface YearValues {
  trainingS: number;
  sleep: number[];
  restingHr: number[];
  steps: number;
  measured: readonly StoryDay[];
}

function yearValues(input: LookBackInput, first: string, last: string): YearValues {
  const days = input.days.filter((d) => d.day >= first && d.day <= last);
  return {
    trainingS: input.sessions.filter((s) => s.day >= first && s.day <= last).reduce((sum, s) => sum + s.countedS, 0),
    sleep: days.flatMap((d) => (d.asleepS === null ? [] : [d.asleepS])),
    restingHr: days.flatMap((d) => (d.restingHr === null ? [] : [d.restingHr])),
    steps: days.filter((d) => d.steps !== null).length,
    measured: days.filter((d) => d.measured),
  };
}

export function compareSlide(input: LookBackInput, year: number, today: string): Slide | null {
  const period = yearPeriod(year, today);
  const before = year - 1;
  const current = yearValues(input, period.first, period.last);
  const earlier = yearValues(input, `${before}-01-01`, `${before}-12-31`);
  if (earlier.measured.length === 0) return null;
  const enough = (count: number): boolean => count >= LOOK_BACK.minCompareDays;
  const rows: Array<{ value: 'trainingWeek' | 'sleep' | 'restingHr'; earlier: number; current: number }> = [];
  const left: CompareValue[] = [];
  const consider = (value: 'trainingWeek' | 'sleep' | 'restingHr', shown: number | null, base: number | null, earlierDays: number): void => {
    if (shown === null) return;
    if (base === null || !enough(earlierDays)) left.push(value);
    else rows.push({ value, earlier: base, current: shown });
  };
  const DAYS_PER_WEEK = 7;
  const trained = (values: YearValues): number | null => (values.trainingS > 0 && values.measured.length > 0 ? (values.trainingS / values.measured.length) * DAYS_PER_WEEK : null);
  const average = (values: readonly number[]): number | null => (values.length === 0 ? null : meanOf(values));
  consider('trainingWeek', trained(current), trained(earlier), earlier.measured.length);
  consider('sleep', average(current.sleep), average(earlier.sleep), earlier.sleep.length);
  consider('restingHr', average(current.restingHr), average(earlier.restingHr), earlier.restingHr.length);
  if (strengthSlide(input.strength, year) !== null && strengthSlide(input.strength, before) === null) left.push('strengthSets');
  if (enough(current.steps) && !enough(earlier.steps)) left.push('steps');
  if (rows.length === 0) return null;
  const imported = earlier.measured.filter((d) => d.source === 'imported').length;
  return { kind: 'compare', earlier: before, earlierSource: imported * 2 > earlier.measured.length ? 'imported' : 'band', rows, left };
}

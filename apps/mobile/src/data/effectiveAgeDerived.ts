import { ACTIVITY_FULL_DAY_MINUTES, effectiveAge, overlapSeconds, parseActiveMinutes } from '@openhoop/analytics';
import type { EffectiveAgeResult } from '@openhoop/analytics';
import type { ActivityRow, DayRecord, StrengthSession } from '@openhoop/core';

import { unixToIsoDate } from '@/lib/dates';

import { dayOfActivity } from './activities';
import { addDays, mean } from './derived';
import { ageOnDay, fractionalAge, latestAwakeRestingHr } from './healthspanDerived';
import type { Profile } from './types';
import { dayStartUnix, finishedStrengthIntervals } from './weeklyPlan';

export const EXPOSURE_WINDOW_DAYS = 28;
export const EXPOSURE_MIN_DAYS = 7;
export const SRI_MIN_DAYS = 4;
export const STRENGTH_RECENT_DAYS = 90;
export const STALE_AFTER_DAYS = 7;

const WEEK_DAYS = 7;
const DAY_MS = 86_400_000;
const DAY_S = 86_400;
const PARTIAL_DAY = 'partial-day';
const MODERATE_ZONE = 1;

export function isFullDay(day: DayRecord): boolean {
  const minutes = parseActiveMinutes(day.activeMinutes ?? null);
  if (minutes !== null) return minutes.measuredMinutes >= ACTIVITY_FULL_DAY_MINUTES;
  return day.heartRate.avg !== null && !day.flags.includes(PARTIAL_DAY);
}

export function exposureWindow(days: readonly DayRecord[], today: string): DayRecord[] {
  const from = addDays(today, -EXPOSURE_WINDOW_DAYS);
  return days.filter((day) => day.day >= from && day.day < today);
}

function meanOfEnough(values: readonly number[], min: number): number | null {
  return values.length >= min ? mean(values) : null;
}

export function meanSleepHours(window: readonly DayRecord[]): number | null {
  const nights = window.flatMap((d) => (d.sleep.asleepS !== null && Number.isFinite(d.sleep.asleepS) && d.sleep.asleepS > 0 ? [d.sleep.asleepS / 3600] : []));
  return meanOfEnough(nights, EXPOSURE_MIN_DAYS);
}

export function meanSri(window: readonly DayRecord[]): number | null {
  const values = window.flatMap((d) => {
    const value = d.sleep.regularity?.value ?? null;
    return value !== null && Number.isFinite(value) ? [value] : [];
  });
  return meanOfEnough(values, SRI_MIN_DAYS);
}

export function stepsPerFullDay(window: readonly DayRecord[]): number | null {
  const values = window.filter(isFullDay).flatMap((d) => (d.steps !== null && Number.isFinite(d.steps) ? [d.steps] : []));
  return meanOfEnough(values, EXPOSURE_MIN_DAYS);
}

// A vigorous minute counts as two moderate ones; zone 1 is moderate, zones 2 to 5 are vigorous.
export function weightedMinutesPerWeek(window: readonly DayRecord[]): number | null {
  const full = window.filter(isFullDay);
  if (full.length < EXPOSURE_MIN_DAYS) return null;
  const seconds = full.reduce((sum, d) => sum + d.zoneSeconds.reduce((acc, s, zone) => acc + (zone === MODERATE_ZONE ? s : zone > MODERATE_ZONE ? 2 * s : 0), 0), 0);
  return (seconds / 60 / full.length) * WEEK_DAYS;
}

export type StrengthReading = { minutes: number } | { minutes: null; reason: 'never-logged' | 'not-logging' };

export interface StrengthLogInput {
  sessions: readonly StrengthSession[];
  activities: readonly ActivityRow[];
  days: readonly DayRecord[];
  today: string;
}

export interface StrengthDay {
  day: string;
  seconds: number;
}

function daysBetween(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
}

function offsetAt(days: readonly DayRecord[], t: number): number {
  return (dayOfActivity(days, t) ?? days[days.length - 1])?.tzOffsetS ?? 0;
}

// Finished sessions and workouts typed as strength are merged first, so time logged twice counts once. Each piece then
// goes to the local calendar day it falls on, as in the weekly plan, and today is left out.
export function strengthDays(input: StrengthLogInput): StrengthDay[] {
  const seconds = new Map<string, number>();
  for (const interval of finishedStrengthIntervals(input.sessions, input.activities)) {
    const tz = offsetAt(input.days, interval.start);
    for (let day = unixToIsoDate(interval.start, tz); day < input.today; day = addDays(day, 1)) {
      const start = dayStartUnix(day, tz);
      if (start >= interval.end) break;
      const inDay = overlapSeconds(interval, { start, end: start + DAY_S });
      if (inDay > 0) seconds.set(day, (seconds.get(day) ?? 0) + inDay);
    }
  }
  return [...seconds].map(([day, s]) => ({ day, seconds: s })).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

// Strength is only known from what is logged. Someone who does not log is left out, and someone who just started
// logging is not divided over weeks from before the first session.
export function strengthMinutesPerWeek(input: StrengthLogInput, log: readonly StrengthDay[] = strengthDays(input)): StrengthReading {
  const first = log[0]?.day ?? null;
  const newest = log[log.length - 1]?.day ?? null;
  if (first === null || newest === null) return { minutes: null, reason: 'never-logged' };
  if (newest < addDays(input.today, -STRENGTH_RECENT_DAYS)) return { minutes: null, reason: 'not-logging' };
  const weeks = Math.min(EXPOSURE_WINDOW_DAYS / WEEK_DAYS, Math.max(1, daysBetween(first, input.today) / WEEK_DAYS));
  const from = addDays(input.today, -EXPOSURE_WINDOW_DAYS);
  const seconds = log.filter((d) => d.day >= from).reduce((sum, d) => sum + d.seconds, 0);
  return { minutes: seconds / 60 / weeks };
}

export interface ExposureReadings {
  sleepHours: number | null;
  sri: number | null;
  steps: number | null;
  weightedMinutes: number | null;
  strength: StrengthReading;
  restingHr: number | null;
}

export interface ExposureRequest extends StrengthLogInput {
  profile: Profile;
}

export interface EffectiveAgeView {
  ageYears: number | null;
  readings: ExposureReadings;
  result: EffectiveAgeResult;
}

// The last four weeks only say something about now while the band is still being read.
function isFresh(days: readonly DayRecord[], today: string): boolean {
  const newest = days[days.length - 1]?.day ?? null;
  return newest !== null && newest >= addDays(today, -STALE_AFTER_DAYS);
}

export function exposureReadings(request: ExposureRequest): ExposureReadings {
  const strength = strengthMinutesPerWeek(request);
  if (!isFresh(request.days, request.today)) return { sleepHours: null, sri: null, steps: null, weightedMinutes: null, strength, restingHr: null };
  const window = exposureWindow(request.days, request.today);
  return {
    sleepHours: meanSleepHours(window),
    sri: meanSri(window),
    steps: stepsPerFullDay(window),
    weightedMinutes: weightedMinutesPerWeek(window),
    strength,
    restingHr: latestAwakeRestingHr(request.days)?.bpm ?? null,
  };
}

export function latestEffectiveAge(request: ExposureRequest): EffectiveAgeView {
  const ageYears = fractionalAge(request.profile, request.today) ?? ageOnDay(request.profile, request.today);
  const readings = exposureReadings(request);
  const result = effectiveAge({
    ageYears: ageYears ?? Number.NaN,
    sleepHours: readings.sleepHours,
    sri: readings.sri,
    steps: readings.steps,
    weightedMinutes: readings.weightedMinutes,
    strengthMinutes: readings.strength.minutes,
    restingHr: readings.restingHr,
  });
  return { ageYears, readings, result };
}

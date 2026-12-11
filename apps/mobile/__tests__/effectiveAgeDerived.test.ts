import { sleepYears, stepsYears } from '@openhoop/analytics';
import type { ActivityRow, DayRecord, StrengthSession } from '@openhoop/core';

import { addDays } from '@/data/derived';
import {
  EXPOSURE_MIN_DAYS,
  exposureWindow,
  isFullDay,
  latestEffectiveAge,
  meanSleepHours,
  meanSri,
  stepsPerFullDay,
  strengthDays,
  strengthMinutesPerWeek,
  weightedMinutesPerWeek,
  type StrengthLogInput,
} from '@/data/effectiveAgeDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import { latestAwakeRestingHr, latestVo2 } from '@/data/healthspanDerived';
import type { Profile } from '@/data/types';
import { dayStartUnix } from '@/data/weeklyPlan';
import { todayIso } from '@/lib/format';

import { FIXTURE_NOW } from './support/appData';

const fixture = createFixtureDays(FIXTURE_NOW);
const today = todayIso(FIXTURE_NOW);
const PROFILE: Profile = { birthYear: 1981, maxHeartRate: null, birthDate: '1981-06-15' };
const NO_AGE: Profile = { birthYear: null, maxHeartRate: null };

function newest(days: readonly DayRecord[]): DayRecord {
  const last = days[days.length - 1];
  if (last === undefined) throw new Error('fixture has no days');
  return last;
}

const base = newest(fixture);

const FULL = { totalMinutes: 1440, measuredMinutes: 900, thresholdBpm: 100, activeHr: [] };
const SHORT = { totalMinutes: 1440, measuredMinutes: 180, thresholdBpm: 100, activeHr: [] };

function day(ago: number, patch: Partial<DayRecord> = {}): DayRecord {
  return { ...base, day: addDays(today, -ago), flags: [], activeMinutes: FULL, steps: 8000, zoneSeconds: [0, 600, 300, 0, 0, 0], ...patch };
}

function nights(count: number, hours: number): DayRecord[] {
  return Array.from({ length: count }, (_, i) => day(count - i, { sleep: { ...base.sleep, asleepS: hours * 3600 } }));
}

function at(ago: number, hour: number): number {
  return dayStartUnix(addDays(today, -ago), 0) + hour * 3600;
}

function session(id: number, ago: number, minutes: number, hour = 10): StrengthSession {
  const startedAt = at(ago, hour);
  return { id, templateId: null, name: 'Push', day: addDays(today, -ago), startedAt, endedAt: startedAt + minutes * 60, sessionRpe: null, motionCursor: null, tombstones: [], exercises: [], sets: [] };
}

function workout(id: number, ago: number, minutes: number, over: Partial<ActivityRow> = {}): ActivityRow {
  const start = at(ago, 18);
  return {
    id,
    deviceId: 1,
    source: 'manual',
    detectedStart: null,
    type: 'strength',
    start,
    end: start + minutes * 60,
    paused: [],
    note: null,
    deletedAt: null,
    metrics: { activeS: minutes * 60, load: null, loadReason: null, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: null, maxHr: null, hrSeconds: 0, activeMinutes: null },
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

function log(sessions: readonly StrengthSession[], activities: readonly ActivityRow[] = []): StrengthLogInput {
  return { sessions, activities, days: [], today };
}

describe('full days', () => {
  it('needs ten measured hours, or no partial-day flag when the minutes are missing', () => {
    expect(isFullDay(day(1))).toBe(true);
    expect(isFullDay(day(1, { activeMinutes: SHORT }))).toBe(false);
    expect(isFullDay(day(1, { activeMinutes: null }))).toBe(true);
    expect(isFullDay(day(1, { activeMinutes: null, flags: ['partial-day'] }))).toBe(false);
  });

  it('keeps the window to the 28 days before today', () => {
    const window = exposureWindow([day(29), day(28), day(1), day(0)], today);
    expect(window.map((d) => d.day)).toEqual([addDays(today, -28), addDays(today, -1)]);
  });
});

describe('exposure readings', () => {
  const week = Array.from({ length: EXPOSURE_MIN_DAYS }, (_, i) => day(i + 1));

  it('averages steps over full days only', () => {
    expect(stepsPerFullDay([...week, day(9, { activeMinutes: SHORT, steps: 400 })])).toBe(8000);
    expect(stepsPerFullDay(week.slice(1))).toBeNull();
  });

  it('counts a vigorous minute as two moderate ones, per week of full days', () => {
    expect(weightedMinutesPerWeek(week)).toBeCloseTo(((600 + 2 * 300) / 60) * 7, 9);
    expect(weightedMinutesPerWeek([...week, day(9, { activeMinutes: SHORT, zoneSeconds: [0, 9000, 0, 0, 0, 0] })])).toBeCloseTo(140, 9);
    expect(weightedMinutesPerWeek(week.slice(1))).toBeNull();
  });

  it('needs a week of nights for sleep', () => {
    expect(meanSleepHours(nights(7, 6.5))).toBeCloseTo(6.5, 9);
    expect(meanSleepHours(nights(6, 6.5))).toBeNull();
  });

  it('takes the mean of the stored Sleep Regularity Index values and needs four of them', () => {
    const withSri = (ago: number, value: number | null): DayRecord => day(ago, { sleep: { ...base.sleep, regularity: { value, reason: value === null ? 'needs-history' : null, coverage: null, algo: 'sleep.regularity-sri@1' } } });
    expect(meanSri([withSri(1, 80), withSri(2, 84), withSri(3, 76), withSri(4, 80), withSri(5, null)])).toBeCloseTo(80, 9);
    expect(meanSri([withSri(1, 80), withSri(2, 84), withSri(3, 76)])).toBeNull();
  });
});

describe('strength minutes', () => {
  it('leaves out someone who never logged or stopped logging', () => {
    expect(strengthMinutesPerWeek(log([]))).toEqual({ minutes: null, reason: 'never-logged' });
    expect(strengthMinutesPerWeek(log([session(1, 200, 45)]))).toEqual({ minutes: null, reason: 'not-logging' });
    expect(strengthMinutesPerWeek(log([{ ...session(1, 3, 45), endedAt: null }]))).toEqual({ minutes: null, reason: 'never-logged' });
  });

  it('does not spread a first session over weeks from before it', () => {
    expect(strengthMinutesPerWeek(log([session(1, 3, 45)]))).toEqual({ minutes: 45 });
    expect(strengthMinutesPerWeek(log([session(1, 14, 40)]))).toEqual({ minutes: 20 });
  });

  it('divides by four weeks once logging is older than that, and counts none in the window as zero', () => {
    expect(strengthMinutesPerWeek(log([session(1, 60, 40), session(2, 10, 40), session(3, 3, 40)]))).toEqual({ minutes: 20 });
    expect(strengthMinutesPerWeek(log([session(1, 60, 40)]))).toEqual({ minutes: 0 });
  });

  it('counts a workout added by hand as strength, without any session', () => {
    expect(strengthDays(log([], [workout(1, 3, 45)]))).toEqual([{ day: addDays(today, -3), seconds: 45 * 60, started: true }]);
    expect(strengthMinutesPerWeek(log([], [workout(1, 3, 45)]))).toEqual({ minutes: 45 });
  });

  it('counts a detected workout that was changed to strength, but not a deleted one or another type', () => {
    expect(strengthMinutesPerWeek(log([], [workout(1, 3, 30, { source: 'auto', detectedStart: at(3, 18) })]))).toEqual({ minutes: 30 });
    expect(strengthMinutesPerWeek(log([], [workout(1, 3, 30, { deletedAt: at(2, 9) })]))).toEqual({ minutes: null, reason: 'never-logged' });
    expect(strengthMinutesPerWeek(log([], [workout(1, 3, 30, { type: 'running' })]))).toEqual({ minutes: null, reason: 'never-logged' });
  });

  it('counts paused time out of a workout', () => {
    const paused = workout(1, 3, 60);
    expect(strengthMinutesPerWeek(log([], [{ ...paused, paused: [{ start: paused.start + 600, end: paused.start + 1200 }] }]))).toEqual({ minutes: 50 });
  });

  it('counts a session and a workout that overlap only once', () => {
    const lifted = session(1, 3, 60, 18);
    const typed = workout(2, 3, 60, { start: lifted.startedAt + 1800, end: lifted.startedAt + 5400 });
    expect(strengthMinutesPerWeek(log([lifted], [typed]))).toEqual({ minutes: 90 });
    expect(strengthDays(log([lifted], [typed]))).toHaveLength(1);
    expect(strengthMinutesPerWeek(log([lifted], [workout(2, 3, 60, { start: lifted.startedAt, end: lifted.startedAt + 3600 })]))).toEqual({ minutes: 60 });
  });

  it('adds a session and a workout on different days', () => {
    expect(strengthDays(log([session(1, 2, 40)], [workout(2, 3, 30)])).map((d) => d.day)).toEqual([addDays(today, -3), addDays(today, -2)]);
    expect(strengthMinutesPerWeek(log([session(1, 2, 40)], [workout(2, 3, 30)]))).toEqual({ minutes: 70 });
  });

  it('leaves out a workout today and a session still going', () => {
    expect(strengthMinutesPerWeek(log([], [workout(1, 0, 45)]))).toEqual({ minutes: null, reason: 'never-logged' });
    expect(strengthMinutesPerWeek(log([{ ...session(1, 0, 45), endedAt: null }], [workout(2, 3, 30)]))).toEqual({ minutes: 30 });
  });

  it('keeps only the part before midnight of a workout that runs into today', () => {
    const late = workout(1, 1, 60, { start: at(0, 0) - 1800, end: at(0, 0) + 1800 });
    expect(strengthDays(log([], [late]))).toEqual([{ day: addDays(today, -1), seconds: 1800, started: true }]);
  });

  it('places a workout on the local day of the day record whose time it falls in', () => {
    const boundary = at(3, 6);
    const west = day(4, { tzOffsetS: 0, start: at(4, 6), end: boundary });
    const east = day(3, { tzOffsetS: 7200, start: boundary, end: at(2, 6) });
    const inWest = workout(1, 4, 10, { start: at(4, 23) + 1800, end: at(4, 23) + 2400 });
    const inEast = workout(2, 3, 10, { start: at(3, 23) + 1800, end: at(3, 23) + 2400 });
    const input = { ...log([], [inWest, inEast]), days: [west, east] };
    expect(strengthDays(input).map((d) => d.day)).toEqual([addDays(today, -4), addDays(today, -2)]);
  });

  it('counts a workout across midnight as one day, with its minutes on both sides', () => {
    const late = workout(1, 3, 20, { start: at(3, 23) + 3000, end: at(2, 0) + 600 });
    expect(strengthDays(log([], [late]))).toEqual([
      { day: addDays(today, -3), seconds: 600, started: true },
      { day: addDays(today, -2), seconds: 600, started: false },
    ]);
    expect(strengthMinutesPerWeek(log([], [late]))).toEqual({ minutes: 20 });
  });

  it('keeps a few seconds past midnight from making a strength day of their own', () => {
    const late = workout(1, 3, 60, { start: at(3, 23), end: at(2, 0) + 5 });
    expect(strengthDays(log([], [late])).filter((d) => d.started).map((d) => d.day)).toEqual([addDays(today, -3)]);
  });

  it('applies the 90-day and first-week rules to workouts alone', () => {
    expect(strengthMinutesPerWeek(log([], [workout(1, 200, 45)]))).toEqual({ minutes: null, reason: 'not-logging' });
    expect(strengthMinutesPerWeek(log([], [workout(1, 14, 40)]))).toEqual({ minutes: 20 });
    expect(strengthMinutesPerWeek(log([], [workout(1, 60, 40), workout(2, 10, 40), workout(3, 3, 40)]))).toEqual({ minutes: 20 });
    expect(strengthMinutesPerWeek(log([], [workout(1, 60, 40)]))).toEqual({ minutes: 0 });
  });

  it('takes the first week from whichever source started earlier', () => {
    expect(strengthMinutesPerWeek(log([session(1, 3, 40)], [workout(2, 14, 40)]))).toEqual({ minutes: 40 });
    expect(strengthMinutesPerWeek(log([session(1, 200, 40)], [workout(2, 3, 40)]))).toEqual({ minutes: 10 });
  });
});

describe('effective age view', () => {
  it('reads the awake resting heart rate the VO2 max estimate uses, also without an age', () => {
    const vo2 = latestVo2(fixture, PROFILE, 'male');
    const resting = latestAwakeRestingHr(fixture);
    expect(vo2.result.ok && vo2.result.value.inputs.restingHr).toBe(resting?.bpm);
    expect(latestVo2(fixture, NO_AGE, 'male').result.ok).toBe(false);
    expect(latestEffectiveAge({ days: fixture, profile: NO_AGE, sessions: [], activities: [], today }).readings.restingHr).toBe(resting?.bpm);
  });

  it('adds the years of each reading to the age to the day', () => {
    const days = nights(10, 6);
    const view = latestEffectiveAge({ days, profile: PROFILE, sessions: [], activities: [], today });
    expect(view.readings).toMatchObject({ sleepHours: 6, steps: 8000, weightedMinutes: 140, sri: null, strength: { minutes: null, reason: 'never-logged' } });
    expect(view.ageYears).toBeCloseTo((Date.parse(`${today}T00:00:00Z`) - Date.UTC(1981, 5, 15)) / 86_400_000 / 365.25, 9);
    const ids = view.result.exposures.map((e) => e.id);
    expect(ids).toEqual(expect.arrayContaining(['sleepDuration', 'activity']));
    const sleep = view.result.exposures.find((e) => e.id === 'sleepDuration');
    const activity = view.result.exposures.find((e) => e.id === 'activity');
    expect(sleep?.years).toBeCloseTo(sleepYears(6), 9);
    expect(activity).toMatchObject({ basis: 'steps', years: stepsYears(8000, 45) });
  });

  it('counts strength typed on a workout in the body age', () => {
    const days = nights(10, 6);
    const without = latestEffectiveAge({ days, profile: PROFILE, sessions: [], activities: [], today });
    const withWorkouts = latestEffectiveAge({ days, profile: PROFILE, sessions: [], activities: [workout(1, 2, 60), workout(2, 5, 60)], today });
    expect(without.result.exposures.some((e) => e.id === 'strength')).toBe(false);
    expect(withWorkouts.readings.strength).toEqual({ minutes: 120 });
    expect(withWorkouts.result.exposures.some((e) => e.id === 'strength')).toBe(true);
    if (!without.result.ok || !withWorkouts.result.ok) throw new Error('expected an effective age');
    expect(withWorkouts.result.age).not.toBeCloseTo(without.result.age, 6);
  });

  it('has no age to add to without a birth year, but still says what each reading is worth', () => {
    const view = latestEffectiveAge({ days: fixture, profile: NO_AGE, sessions: [], activities: [], today });
    expect(view.ageYears).toBeNull();
    expect(view.result.ok).toBe(false);
    expect(view.result.exposures.length).toBeGreaterThan(0);
  });

  it('reads nothing from the band once it has not been read for more than a week', () => {
    const stale = latestEffectiveAge({ days: fixture, profile: PROFILE, sessions: [session(1, 3, 45)], activities: [], today: addDays(today, 9) });
    expect(stale.readings).toMatchObject({ sleepHours: null, sri: null, steps: null, weightedMinutes: null, restingHr: null });
    expect(stale.result).toMatchObject({ ok: false, reason: 'too-few' });
    expect(latestEffectiveAge({ days: fixture, profile: PROFILE, sessions: [], activities: [], today: addDays(today, 6) }).readings.restingHr).not.toBeNull();
  });

  it('gives an age from the fixture that moves little from one day to the next', () => {
    const now = latestEffectiveAge({ days: fixture, profile: PROFILE, sessions: [], activities: [], today });
    const before = latestEffectiveAge({ days: fixture.filter((d) => d.day < today), profile: PROFILE, sessions: [], activities: [], today: addDays(today, -1) });
    expect(now.result.ok && before.result.ok).toBe(true);
    if (!now.result.ok || !before.result.ok) return;
    expect(Math.abs(now.result.age - before.result.age)).toBeLessThan(0.5);
  });
});

import { sleepYears, stepsYears } from '@openhoop/analytics';
import type { DayRecord, StrengthSession } from '@openhoop/core';

import { addDays } from '@/data/derived';
import {
  EXPOSURE_MIN_DAYS,
  exposureWindow,
  isFullDay,
  latestEffectiveAge,
  meanSleepHours,
  meanSri,
  stepsPerFullDay,
  strengthMinutesPerWeek,
  weightedMinutesPerWeek,
} from '@/data/effectiveAgeDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import { latestAwakeRestingHr, latestVo2 } from '@/data/healthspanDerived';
import type { Profile } from '@/data/types';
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

function session(id: number, ago: number, minutes: number): StrengthSession {
  return { id, templateId: null, name: 'Push', day: addDays(today, -ago), startedAt: 1000, endedAt: 1000 + minutes * 60, sessionRpe: null, exercises: [], sets: [] };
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
    expect(strengthMinutesPerWeek([], today)).toEqual({ minutes: null, reason: 'never-logged' });
    expect(strengthMinutesPerWeek([session(1, 200, 45)], today)).toEqual({ minutes: null, reason: 'not-logging' });
    expect(strengthMinutesPerWeek([{ ...session(1, 3, 45), endedAt: null }], today)).toEqual({ minutes: null, reason: 'never-logged' });
  });

  it('does not spread a first session over weeks from before it', () => {
    expect(strengthMinutesPerWeek([session(1, 3, 45)], today)).toEqual({ minutes: 45 });
    expect(strengthMinutesPerWeek([session(1, 14, 40)], today)).toEqual({ minutes: 20 });
  });

  it('divides by four weeks once logging is older than that, and counts none in the window as zero', () => {
    expect(strengthMinutesPerWeek([session(1, 60, 40), session(2, 10, 40), session(3, 3, 40)], today)).toEqual({ minutes: 20 });
    expect(strengthMinutesPerWeek([session(1, 60, 40)], today)).toEqual({ minutes: 0 });
  });
});

describe('effective age view', () => {
  it('reads the awake resting heart rate the VO2 max estimate uses, also without an age', () => {
    const vo2 = latestVo2(fixture, PROFILE, 'male');
    const resting = latestAwakeRestingHr(fixture);
    expect(vo2.result.ok && vo2.result.value.inputs.restingHr).toBe(resting?.bpm);
    expect(latestVo2(fixture, NO_AGE, 'male').result.ok).toBe(false);
    expect(latestEffectiveAge({ days: fixture, profile: NO_AGE, sessions: [], today }).readings.restingHr).toBe(resting?.bpm);
  });

  it('adds the years of each reading to the age to the day', () => {
    const days = nights(10, 6);
    const view = latestEffectiveAge({ days, profile: PROFILE, sessions: [], today });
    expect(view.readings).toMatchObject({ sleepHours: 6, steps: 8000, weightedMinutes: 140, sri: null, strength: { minutes: null, reason: 'never-logged' } });
    expect(view.ageYears).toBeCloseTo((Date.parse(`${today}T00:00:00Z`) - Date.UTC(1981, 5, 15)) / 86_400_000 / 365.25, 9);
    const ids = view.result.exposures.map((e) => e.id);
    expect(ids).toEqual(expect.arrayContaining(['sleepDuration', 'activity']));
    const sleep = view.result.exposures.find((e) => e.id === 'sleepDuration');
    const activity = view.result.exposures.find((e) => e.id === 'activity');
    expect(sleep?.years).toBeCloseTo(sleepYears(6), 9);
    expect(activity).toMatchObject({ basis: 'steps', years: stepsYears(8000, 45) });
  });

  it('has no age to add to without a birth year, but still says what each reading is worth', () => {
    const view = latestEffectiveAge({ days: fixture, profile: NO_AGE, sessions: [], today });
    expect(view.ageYears).toBeNull();
    expect(view.result.ok).toBe(false);
    expect(view.result.exposures.length).toBeGreaterThan(0);
  });

  it('reads nothing from the band once it has not been read for more than a week', () => {
    const stale = latestEffectiveAge({ days: fixture, profile: PROFILE, sessions: [session(1, 3, 45)], today: addDays(today, 9) });
    expect(stale.readings).toMatchObject({ sleepHours: null, sri: null, steps: null, weightedMinutes: null, restingHr: null });
    expect(stale.result).toMatchObject({ ok: false, reason: 'too-few' });
    expect(latestEffectiveAge({ days: fixture, profile: PROFILE, sessions: [], today: addDays(today, 6) }).readings.restingHr).not.toBeNull();
  });

  it('gives an age from the fixture that moves little from one day to the next', () => {
    const now = latestEffectiveAge({ days: fixture, profile: PROFILE, sessions: [], today });
    const before = latestEffectiveAge({ days: fixture.filter((d) => d.day < today), profile: PROFILE, sessions: [], today: addDays(today, -1) });
    expect(now.result.ok && before.result.ok).toBe(true);
    if (!now.result.ok || !before.result.ok) return;
    expect(Math.abs(now.result.age - before.result.age)).toBeLessThan(0.5);
  });
});

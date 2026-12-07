import { describe, expect, it } from 'vitest';
import { SET_ASIDE_HEART_RATE_REASON, SET_ASIDE_SLEEP_REASON, asideActivities, daySetAside, plausibleActivities, plausibleDay, setAsideItems, unhandledSetAside } from '../src/index';
import type { ActivityRow, DayRecord, Derived, SleepPeriodRecord, WorkoutRecord } from '../src/index';
import { blankDay } from './dayFactory';

const HOUR_S = 3_600;

function value(v: number): Derived {
  return { value: v, reason: null, coverage: 1, algo: 'test@1' };
}

function workout(start: number, end: number): WorkoutRecord {
  return { start, end, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: 120, maxHr: 150, source: 'auto', label: null };
}

function period(onset: number, offset: number, nap: boolean): SleepPeriodRecord {
  return { onset, offset, asleepS: offset - onset, inBedS: offset - onset, nap, source: 'detected', editId: null };
}

function activity(id: number, start: number, end: number, deletedAt: number | null = null): ActivityRow {
  return {
    id,
    deviceId: 1,
    source: 'manual',
    detectedStart: null,
    type: 'run',
    start,
    end,
    paused: [],
    note: null,
    deletedAt,
    metrics: { activeS: 0, load: null, loadReason: null, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: null, maxHr: null, hrSeconds: 0, activeMinutes: null },
    createdAt: start,
    updatedAt: start,
  };
}

function nightDay(onsetOffset: number): DayRecord {
  const base = blankDay(10);
  const onset = base.start;
  return blankDay(10, {
    sleep: {
      ...base.sleep,
      periods: [period(onset, onset + onsetOffset, false), period(onset + 14 * HOUR_S, onset + 15 * HOUR_S, true)],
      asleepS: onsetOffset,
      inBedS: onsetOffset,
      debt: value(0),
      consistency: value(80),
      score: value(80),
      bank: value(0),
      hrDip: value(10),
      stages: { algo: 'stages@1', reason: null, coverage: 1, totals: { wake: 0, light: 0, deep: 0, rem: 0 } },
    },
    hrv: value(60),
    restingHr: value(50),
    respiratoryRate: value(14),
    spo2: value(96),
    skinTempC: value(34),
    skinTempDeviationC: value(0),
    readiness: value(70),
    readinessContributions: { hrv: 1, sleep: 1, rhr: 1 },
    heartRate: { min: 50, avg: 70, max: 150, awakeAvg: 75 },
    hrvTrend: { algo: 'hrv.trend@1', reason: null, meanLn: 4, low: 3.9, high: 4.1, status: 'within', nights: 7, referenceNights: 28 },
  });
}

describe('a day with nothing implausible', () => {
  it('is returned as it is', () => {
    const day = nightDay(8 * HOUR_S);
    expect(plausibleDay(day)).toBe(day);
    expect(daySetAside(day)).toEqual([]);
  });
});

describe('workouts', () => {
  it('leaves out a workout longer than 24 h or ending before it starts and lists both', () => {
    const start = blankDay(10).start;
    const day = blankDay(10, { workouts: [workout(start, start + HOUR_S), workout(start, start + 24 * HOUR_S + 1), workout(start, start - 60)] });
    expect(plausibleDay(day).workouts).toEqual([workout(start, start + HOUR_S)]);
    expect(daySetAside(day)).toEqual([
      { kind: 'workout', day: day.day, start, end: start + 24 * HOUR_S + 1, reason: 'too-long' },
      { kind: 'workout', day: day.day, start, end: start - 60, reason: 'end-not-after-start' },
    ]);
  });

  it('does not change the stored record', () => {
    const start = blankDay(10).start;
    const day = blankDay(10, { workouts: [workout(start, start + 25 * HOUR_S)] });
    plausibleDay(day);
    expect(day.workouts).toHaveLength(1);
  });
});

describe('sleep periods', () => {
  it('drops a nap longer than 20 h and keeps the night values', () => {
    const day = nightDay(8 * HOUR_S);
    const onset = day.start + 2 * HOUR_S;
    const withLongNap = { ...day, sleep: { ...day.sleep, periods: [...day.sleep.periods, period(onset, onset + 20 * HOUR_S + 1, true)] } };
    const clean = plausibleDay(withLongNap);
    expect(clean.sleep.periods).toEqual(day.sleep.periods);
    expect(clean.sleep.score.value).toBe(80);
    expect(clean.hrv.value).toBe(60);
  });

  it('sets aside every value of a main night longer than 20 h, with the reason', () => {
    const day = nightDay(20 * HOUR_S + 1);
    const clean = plausibleDay(day);
    expect(clean.sleep.periods.map((p) => p.nap)).toEqual([true]);
    expect([clean.sleep.asleepS, clean.sleep.inBedS]).toEqual([null, null]);
    for (const d of [clean.sleep.debt, clean.sleep.consistency, clean.sleep.score, clean.hrv, clean.restingHr, clean.respiratoryRate, clean.spo2, clean.readiness]) {
      expect(d).toMatchObject({ value: null, reason: SET_ASIDE_SLEEP_REASON });
    }
    expect(clean.sleep.bank?.reason).toBe(SET_ASIDE_SLEEP_REASON);
    expect(clean.sleep.stages).toMatchObject({ reason: SET_ASIDE_SLEEP_REASON, totals: null });
    expect(clean.readinessContributions).toBeNull();
    expect(clean.hrvTrend).toMatchObject({ reason: SET_ASIDE_SLEEP_REASON, meanLn: null, status: null, nights: 7 });
    expect(clean.sleep.need).toEqual(day.sleep.need);
    expect(daySetAside(day)).toEqual([{ kind: 'sleep', day: day.day, start: day.start, end: day.start + 20 * HOUR_S + 1, reason: 'too-long' }]);
  });

  it('keeps a set-aside night reachable for a fix and clears the hypnogram and regularity built on it', () => {
    const base = nightDay(20 * HOUR_S + 1);
    const day = { ...base, sleep: { ...base.sleep, stateRuns: [[base.start, base.start + HOUR_S, 1] as const], regularity: value(80) } };
    const clean = plausibleDay(day);
    expect(clean.sleep.asidePeriods?.map((p) => [p.onset, p.offset])).toEqual([[day.start, day.start + 20 * HOUR_S + 1]]);
    expect(clean.sleep.stateRuns).toEqual([]);
    expect(clean.sleep.regularity).toMatchObject({ value: null, reason: SET_ASIDE_SLEEP_REASON });
    expect(plausibleDay(nightDay(8 * HOUR_S)).sleep.asidePeriods).toBeUndefined();
  });

  it('keeps a main night of exactly 20 h', () => {
    const day = nightDay(20 * HOUR_S);
    expect(plausibleDay(day)).toBe(day);
  });
});

describe('heart-rate summary values', () => {
  it('clears a summary value outside 25 to 230 bpm and keeps the others', () => {
    const day = { ...nightDay(8 * HOUR_S), heartRate: { min: 24, avg: 70, max: 231, awakeAvg: 75 } };
    expect(plausibleDay(day).heartRate).toEqual({ min: null, avg: 70, max: null, awakeAvg: 75 });
    expect(daySetAside(day)).toEqual([
      { kind: 'heart-rate', day: day.day, field: 'min', value: 24, reason: 'heart-rate-out-of-range' },
      { kind: 'heart-rate', day: day.day, field: 'max', value: 231, reason: 'heart-rate-out-of-range' },
    ]);
  });

  it('sets aside an implausible resting heart rate and the readiness built on it', () => {
    const day = { ...nightDay(8 * HOUR_S), restingHr: value(240) };
    const clean = plausibleDay(day);
    expect(clean.restingHr).toMatchObject({ value: null, reason: SET_ASIDE_HEART_RATE_REASON });
    expect(clean.readiness).toMatchObject({ value: null, reason: SET_ASIDE_HEART_RATE_REASON });
    expect(clean.readinessContributions).toBeNull();
    expect(clean.hrv.value).toBe(60);
    expect(daySetAside(day)).toEqual([{ kind: 'heart-rate', day: day.day, field: 'resting', value: 240, reason: 'heart-rate-out-of-range' }]);
  });
});

describe('activities', () => {
  it('leaves out live rows that cannot be right and keeps deleted rows as they are', () => {
    const day = blankDay(10);
    const ok = activity(1, day.start + HOUR_S, day.start + 2 * HOUR_S);
    const long = activity(2, day.start + HOUR_S, day.start + 30 * HOUR_S);
    const deleted = activity(3, day.start + HOUR_S, day.start, day.start);
    expect(plausibleActivities([ok, long, deleted])).toEqual([ok, deleted]);
    expect(setAsideItems([day], [ok, long, deleted])).toEqual([
      { kind: 'activity', id: 2, day: day.day, start: long.start, end: long.end, reason: 'too-long' },
    ]);
  });

  it('gives no day when the activity starts outside every stored day', () => {
    const day = blankDay(10);
    const lost = activity(4, day.end + 5 * 24 * HOUR_S, day.end + 5 * 24 * HOUR_S);
    expect(setAsideItems([day], [lost])).toEqual([{ kind: 'activity', id: 4, day: null, start: lost.start, end: lost.end, reason: 'end-not-after-start' }]);
  });
});

describe('set-aside items that can still be fixed', () => {
  const long = workout(1_000, 1_000 + 25 * HOUR_S);

  it('keeps a set-aside workout on the clean day so it can be opened', () => {
    const fine = workout(500, 600);
    const clean = plausibleDay(blankDay(10, { workouts: [fine, long] }));
    expect(clean.workouts).toEqual([fine]);
    expect(clean.asideWorkouts).toEqual([long]);
  });

  it('drops a detected workout once the user fixed or deleted it', () => {
    const item = { kind: 'workout' as const, day: '2026-01-11', start: long.start, end: long.end, reason: 'too-long' as const };
    const handled: ActivityRow = { ...activity(1, long.start, long.start + HOUR_S), source: 'auto', detectedStart: long.start };
    expect(unhandledSetAside([item], [])).toEqual([item]);
    expect(unhandledSetAside([item], [handled])).toEqual([]);
    expect(unhandledSetAside([item], [{ ...handled, deletedAt: 5 }])).toEqual([]);
  });

  it('hands back the live rows that were left out', () => {
    const broken = activity(1, 0, 25 * HOUR_S);
    expect(asideActivities([broken, activity(2, 0, HOUR_S), activity(3, 0, 25 * HOUR_S, 9)])).toEqual([broken]);
  });
});

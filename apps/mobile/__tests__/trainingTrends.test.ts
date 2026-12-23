import { loadFromSum } from '@openhoop/analytics';
import type { ActivityRow, WorkoutRecord } from '@openhoop/core';

import {
  LOAD_TREND_CHART_MIN_DAYS,
  RECOVERY_SHOWN,
  RECOVERY_TREND_MIN,
  activityRecovery,
  countedWorkouts,
  effortType,
  isPossibleWorkout,
  loadTrendCard,
  loadTrendView,
  recoveryCard,
  recoveryTrend,
} from '@/data/trainingTrends';

import { addDays } from '@/data/derived';

import { event, trainingDays } from './support/trainingDays';

const workout = (start: number, possible: boolean): WorkoutRecord => ({
  start,
  end: start + 900,
  zoneSeconds: [0, 0, 900, 0, 0, 0],
  avgHr: 150,
  maxHr: 160,
  source: 'auto',
  label: null,
  trigger: possible ? 'hr' : 'hr+cadence',
  possible,
});

function row(over: Partial<ActivityRow>): ActivityRow {
  return {
    id: 1,
    deviceId: 1,
    source: 'auto',
    detectedStart: null,
    type: 'running',
    start: 0,
    end: 0,
    paused: [],
    note: null,
    deletedAt: null,
    metrics: { activeS: 0, load: null, loadReason: null, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: null, maxHr: null, hrSeconds: 0, activeMinutes: null },
    createdAt: 0,
    updatedAt: 0,
    ...over,
  };
}

describe('load trend view', () => {
  it('passes the state and both averages once the trend is ready', () => {
    const days = trainingDays([{ dose: 100, trend: { reason: null, fatigue: 130, fitness: 100, state: 'building' } }]);
    expect(loadTrendView(days, 0)).toEqual({ state: 'building', fatigue: 130, fitness: 100 });
  });

  it('loadTrendView passes the days still needed', () => {
    const sixteen = trainingDays(Array.from({ length: 16 }, () => ({ dose: 80 })));
    expect(loadTrendView(sixteen, 15)).toEqual({ reason: 'needs-history', daysNeeded: 12 });
    const patchy = trainingDays(Array.from({ length: 30 }, (_, i) => ({ dose: i % 2 === 0 ? 80 : null, trend: { reason: 'low-coverage' } })));
    expect(loadTrendView(patchy, 29)).toEqual({ reason: 'low-coverage', daysNeeded: 14 });
  });

  it('builds the card from the stored days and counts full days while calibrating', () => {
    const doses = Array.from({ length: 16 }, (_, i) => ({ dose: i === 3 ? null : 50 + i }));
    const days = trainingDays(doses);
    const card = loadTrendCard(days, 15);
    expect(card).toMatchObject({ have: 15, need: 28, expectedDay: days[15] === undefined ? null : expect.any(String) });
    expect(card.chart).toBeNull();
    expect(card).not.toHaveProperty('soFar');
    const ready = trainingDays(
      Array.from({ length: 100 }, (_, i) => ({ dose: 100, trend: { reason: null, fatigue: 100 + i, fitness: 100, state: 'steady' as const } })),
    );
    const view = loadTrendCard(ready, 99);
    expect(view.chart).toHaveLength(91);
    expect(view.chart?.[90]).toEqual({ day: ready[99]?.day, fatigue: loadFromSum(199), fitness: loadFromSum(100) });
    expect(view.chart?.[0]?.fatigue).toBeCloseTo(loadFromSum(109), 9);
  });

  it('draws no chart from a few trend days and starts the chart at the first one', () => {
    const readyFor = (count: number) =>
      trainingDays(
        Array.from({ length: 40 }, (_, i) => ({ dose: 100, trend: i >= 40 - count ? { reason: null, fatigue: 100 + i, fitness: 100, state: 'steady' as const } : { reason: 'needs-history' } })),
      );
    for (const count of [1, 3, LOAD_TREND_CHART_MIN_DAYS - 1]) {
      const card = loadTrendCard(readyFor(count), 39);
      expect('state' in card.view).toBe(true);
      expect(card.chart).toBeNull();
      expect(card.trendDays).toBe(count);
    }
    const days = readyFor(LOAD_TREND_CHART_MIN_DAYS + 3);
    const card = loadTrendCard(days, 39);
    expect(card.chart).toHaveLength(LOAD_TREND_CHART_MIN_DAYS + 3);
    expect(card.chart?.[0]).toEqual({ day: days[40 - LOAD_TREND_CHART_MIN_DAYS - 3]?.day, fatigue: loadFromSum(100 + 40 - LOAD_TREND_CHART_MIN_DAYS - 3), fitness: loadFromSum(100) });
    expect(card.chart?.every((p) => p.fatigue !== null)).toBe(true);
  });
});

describe('heart-rate recovery', () => {
  it('recoveryTrend keeps the best event per day', () => {
    const days = trainingDays([{ events: [event(100, 170, 25, 40), event(900, 176, 22, 38)] }, { events: [] }, { events: [event(5_000, 165, 30, 45)] }]);
    const trend = recoveryTrend(days);
    expect(trend).toEqual([
      { day: days[0]?.day, stopT: 900, peakHr: 176, hrr60: 22, hrr120: 38 },
      { day: days[2]?.day, stopT: 5_000, peakHr: 165, hrr60: 30, hrr120: 45 },
    ]);
  });

  it('needs six efforts for the comparison and shows the last eight', () => {
    expect(RECOVERY_TREND_MIN).toBe(6);
    expect(RECOVERY_SHOWN).toBe(8);
    expect(recoveryCard(trainingDays([{}, {}]), 1)).toMatchObject({ state: 'none', latest: null, needed: 6 });
    const one = recoveryCard(trainingDays([{ events: [event(10, 172, 28, 41)] }, {}]), 1);
    expect(one).toMatchObject({ state: 'first', count: 1, needed: 5, latest: { peakHr: 172, hrr60: 28, hrr120: 41 } });
    const ten = trainingDays(Array.from({ length: 10 }, (_, i) => ({ events: [event(i * 100, 170, 20 + i, 40)] })));
    const card = recoveryCard(ten, 9);
    expect(card).toMatchObject({ state: 'trend', count: 8, from: 23, to: 28, direction: 'same' });
    expect(card.points.map((p) => p.hrr60)).toEqual([22, 23, 24, 25, 26, 27, 28, 29]);
    expect(card.average60).toBeCloseTo(25.5, 9);
  });

  it('compares the first three with the last three and calls less than 8 bpm the same', () => {
    const card = (drops: number[]) => recoveryCard(trainingDays(drops.map((v, i) => ({ events: [event(i, 170, v, 40)] }))), drops.length - 1);
    expect(card([20, 22, 24, 27, 29, 31])).toMatchObject({ state: 'trend', from: 22, to: 29, direction: 'same' });
    expect(card([20, 22, 24, 28, 30, 32])).toMatchObject({ from: 22, to: 30, direction: 'quicker' });
    expect(card([28, 30, 32, 20, 22, 24])).toMatchObject({ from: 30, to: 22, direction: 'slower' });
    expect(card([22, 22, 22, 22, 22, 40])).toMatchObject({ from: 22, to: 28, direction: 'same' });
  });

  it('makes no claim before the sixth effort', () => {
    const five = trainingDays([20, 20, 30, 40, 40].map((v, i) => ({ events: [event(i, 170, v, 45)] })));
    expect(recoveryCard(five, 4)).toMatchObject({ state: 'first', count: 5, needed: 1, average60: 30, from: null, to: null, direction: null });
  });

  it('finds the reading of an activity or says the stop was not still', () => {
    const days = trainingDays([{ events: [event(10_000 + 2_530, 172, 28, 41)] }]);
    const start = 10_000;
    expect(activityRecovery(days, { start, end: start + 2_530, zoneSeconds: [0, 0, 0, 600, 600, 0] })).toMatchObject({ kind: 'measured', event: { peakHr: 172 } });
    expect(activityRecovery(days, { start: 50_000, end: 52_000, zoneSeconds: [0, 0, 0, 0, 150, 40] })).toEqual({ kind: 'moving' });
    expect(activityRecovery(days, { start: 50_000, end: 52_000, zoneSeconds: [0, 600, 0, 100, 0, 0] })).toBeNull();
  });
});

describe('possible workouts', () => {
  it('isPossibleWorkout is false once confirmed', () => {
    const w = workout(1_000, true);
    expect(isPossibleWorkout(w, [])).toBe(true);
    expect(isPossibleWorkout(w, [row({ detectedStart: 1_000 })])).toBe(false);
    expect(isPossibleWorkout(w, [row({ detectedStart: 1_000, deletedAt: 5 })])).toBe(true);
    expect(countedWorkouts([w], [row({ detectedStart: 1_000, deletedAt: 5 })])).toEqual([]);
    expect(isPossibleWorkout(workout(1_000, false), [])).toBe(false);
    expect(isPossibleWorkout({ ...w, possible: undefined }, [])).toBe(false);
  });
});

describe('effort type', () => {
  it('names the activity around a stop, else a workout', () => {
    const rows = [row({ type: 'running', start: 100, end: 2_000 }), row({ id: 2, type: 'cycling', start: 5_000, end: 6_000, deletedAt: 9 })];
    expect(effortType(rows, 2_100)).toBe('running');
    expect(effortType(rows, 2_400)).toBe('other');
    expect(effortType(rows, 5_500)).toBe('other');
  });

  it('names a detected run by its kind, unless the user gave it another type', () => {
    const [day] = trainingDays([{}]);
    if (day === undefined) throw new Error('no day');
    const run: WorkoutRecord = { ...workout(day.start + 3_600, false), kind: 'running' };
    const days = [{ ...day, workouts: [run] }];
    expect(effortType([], run.end + 60, days)).toBe('running');
    expect(effortType([], run.end + 60)).toBe('other');
    expect(effortType([row({ source: 'auto', detectedStart: run.start, type: 'other', start: run.start, end: run.end })], run.end + 60, days)).toBe('other');
    expect(effortType([row({ source: 'auto', detectedStart: run.start, type: 'other', start: run.start, end: run.end, deletedAt: 5 })], run.end + 60, days)).toBe('other');
  });
});

describe('counted workouts', () => {
  it('leaves out possible workouts until they are confirmed', () => {
    const list = [workout(1_000, true), workout(5_000, false)];
    expect(countedWorkouts(list, []).map((w) => w.start)).toEqual([5_000]);
    expect(countedWorkouts(list, [row({ detectedStart: 1_000 })]).map((w) => w.start)).toEqual([1_000, 5_000]);
  });

  it('keeps a confirmation when the workout is detected again with another start', () => {
    const list = [workout(1_000, true), workout(5_000, false)];
    const confirmed = row({ detectedStart: 1_120, start: 1_120, end: 1_900 });
    expect(countedWorkouts(list, [confirmed]).map((w) => w.start)).toEqual([1_000, 5_000]);
    expect(isPossibleWorkout(workout(1_000, true), [confirmed])).toBe(false);
    expect(isPossibleWorkout(workout(1_000, true), [row({ detectedStart: 1_800, start: 1_800, end: 2_700 })])).toBe(true);
  });
});

describe('the running day on the load trend card', () => {
  it('leaves the running day out like the stored trend', () => {
    const days = trainingDays(Array.from({ length: 16 }, (_, i) => ({ dose: i === 15 ? 5 : 80 })));
    expect(loadTrendView(days, 15, true)).toEqual({ reason: 'needs-history', daysNeeded: 13 });
    expect(loadTrendView(days, 15, false)).toEqual({ reason: 'needs-history', daysNeeded: 12 });
    const running = loadTrendCard(days, 15, true);
    expect(running.have).toBe(15);
    expect(running.chart).toBeNull();
    expect(running.expectedDay).toBe(days[15] === undefined ? null : addDays(days[15].day, 13));
    expect(loadTrendCard(days, 15, false).have).toBe(16);
  });

  it('on day 28 still says it calibrates until the next day', () => {
    const days = trainingDays(Array.from({ length: 28 }, () => ({ dose: 80 })));
    const card = loadTrendCard(days, 27, true);
    expect(card.view).toEqual({ reason: 'needs-history', daysNeeded: 1 });
    expect(card.expectedDay).toBe(days[27] === undefined ? null : addDays(days[27].day, 1));
  });
});

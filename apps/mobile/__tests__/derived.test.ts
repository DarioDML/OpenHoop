import { createFixtureDays } from '@/data/fixtureSource';
import { addDays, baselineAt, daysInWeek, percentFromBaseline, rangeStatus, wearStreak, weekStart, wornDay } from '@/data/derived';
import type { DayRecord } from '@openhoop/core';
import { defaultUserData, initialOf, parseUserData, serializeUserData } from '@/data/userData';
import type * as JournalQuestions from '@/data/journalQuestions';
import { refreshesNotifications } from '@/data/notificationState';

const days = createFixtureDays(new Date('2026-11-25T12:00:00Z'));

describe('baselines', () => {
  it('excludes the day itself and needs enough nights', () => {
    expect(baselineAt(days, 2, 'hrv')).toBeNull();
    const last = days.length - 1;
    const baseline = baselineAt(days, last, 'hrv');
    expect(baseline).not.toBeNull();
    expect(baseline?.count).toBeLessThanOrEqual(30);
    expect(baseline && baseline.low < baseline.mean && baseline.mean < baseline.high).toBe(true);
  });

  it('flagged nights stay out of the normal range', () => {
    const last = days.length - 1;
    const flagged = { algo: 'flags.off-night@1', reason: null, flagged: true, level: 'first' as const, run: 1, signals: [], checks: [] };
    const marked = days.map((d, i) => (i === last - 1 ? { ...d, hrv: { ...d.hrv, value: 500 }, offNight: flagged } : d));
    const without = days.map((d, i) => (i === last - 1 ? { ...d, hrv: { ...d.hrv, value: null } } : d));
    expect(baselineAt(marked, last, 'hrv')).toEqual(baselineAt(without, last, 'hrv'));
    const unflagged = days.map((d, i) => (i === last - 1 ? { ...d, hrv: { ...d.hrv, value: 500 }, offNight: { ...flagged, flagged: false, level: 'none' as const } } : d));
    expect(baselineAt(unflagged, last, 'hrv')?.mean).toBeGreaterThan(baselineAt(without, last, 'hrv')?.mean ?? Number.POSITIVE_INFINITY);
  });

  it('classifies values against the range', () => {
    const baseline = { mean: 60, low: 55, high: 65, count: 10 };
    expect(rangeStatus(60, baseline)).toBe('within');
    expect(rangeStatus(70, baseline)).toBe('above');
    expect(rangeStatus(50, baseline)).toBe('below');
    expect(rangeStatus(null, baseline)).toBeNull();
    expect(percentFromBaseline(54, baseline)).toBeCloseTo(-10);
  });
});

describe('calendar helpers', () => {
  it('finds the Monday of a week and spans 7 days', () => {
    expect(weekStart('2026-11-25')).toBe('2026-11-23');
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(daysInWeek(days, '2026-11-25')).toHaveLength(7);
  });

  it('counts the wear streak up to the newest day', () => {
    expect(wearStreak(days)).toBeGreaterThan(0);
    expect(wearStreak([])).toBe(0);
  });

  it('counts a day as worn with heart rate or a night', () => {
    const base = days[5];
    if (base === undefined) throw new Error('no fixture day');
    const at = (avg: number | null, asleepS: number | null): DayRecord => ({ ...base, heartRate: { ...base.heartRate, avg }, sleep: { ...base.sleep, asleepS } });
    expect(wornDay(at(null, null))).toBe(false);
    expect(wornDay(at(61, null))).toBe(true);
    expect(wornDay(at(null, 25_800))).toBe(true);
  });
});

describe('user data codec', () => {
  it('round-trips and falls back on bad input', () => {
    const data = { ...defaultUserData(), name: '  Sam ', heightCm: 180, goals: ['sleep' as const] };
    const parsed = parseUserData(serializeUserData(data));
    expect(parsed.name).toBe('Sam');
    expect(parsed.heightCm).toBe(180);
    expect(parsed.goals).toEqual(['sleep']);
    expect(parseUserData('not json')).toEqual(defaultUserData());
    expect(parseUserData(JSON.stringify({ heightCm: 9999, goals: ['nope'], journal: { bad: {} } }))).toMatchObject({ heightCm: null, goals: [], journal: {} });
  });

  it('shows widget values unless turned off', () => {
    expect(defaultUserData().widgetValues).toBe(true);
    expect(parseUserData('{}').widgetValues).toBe(true);
    expect(parseUserData(JSON.stringify({ widgetValues: false })).widgetValues).toBe(false);
    expect(parseUserData(JSON.stringify({ widgetValues: 'no' })).widgetValues).toBe(true);
  });

  it('keeps the year story and its notification on unless switched off', () => {
    expect(defaultUserData().yearStory).toBe(true);
    expect(defaultUserData().notifications.yearStoryReady).not.toBe(false);
    expect(parseUserData('{}').yearStory).toBe(true);
    expect(parseUserData(JSON.stringify({ notifications: { enabled: true } })).notifications.yearStoryReady).not.toBe(false);
    expect(parseUserData(JSON.stringify({ yearStory: false })).yearStory).toBe(false);
    expect(parseUserData(JSON.stringify({ yearStory: 'no' })).yearStory).toBe(true);
    expect(parseUserData(JSON.stringify({ notifications: { yearStoryReady: false } })).notifications.yearStoryReady).toBe(false);
    expect(parseUserData(JSON.stringify({ notifications: { yearStoryReady: 0 } })).notifications.yearStoryReady).not.toBe(false);
    expect(parseUserData(serializeUserData({ ...defaultUserData(), yearStory: false })).yearStory).toBe(false);
  });

  it('refreshes notifications when the year story changes', () => {
    expect(refreshesNotifications({ yearStory: false })).toBe(true);
    expect(refreshesNotifications({ name: 'Sam' })).toBe(false);
  });

  it('makes an initial without hardcoding a name', () => {
    expect(initialOf(null)).toBeNull();
    expect(initialOf('élise')).toBe('É');
  });
});

describe('journal question selection', () => {
  it('keeps an explicitly empty selection apart from the defaults', () => {
    const { activeQuestions, DEFAULT_JOURNAL_QUESTIONS } = jest.requireActual<typeof JournalQuestions>('@/data/journalQuestions');
    expect(activeQuestions(null)).toHaveLength(DEFAULT_JOURNAL_QUESTIONS.length);
    expect(activeQuestions([])).toHaveLength(0);
    expect(parseUserData(JSON.stringify({ journalQuestions: [] })).journalQuestions).toEqual([]);
    expect(parseUserData('{}').journalQuestions).toBeNull();
  });
});

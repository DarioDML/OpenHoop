import type { DayRecord, Derived } from '@openhoop/core';

import { addDays } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';
import { historyOverview, HISTORY_VALUES, type HistoryValue, type ValueCoverage } from '@/data/historyOverview';

function has(value: number): Derived {
  return { value, reason: null, coverage: 1, algo: 'test' };
}

function lacks(reason: string | null): Derived {
  return { value: null, reason, coverage: null, algo: 'test' };
}

const template = createFixtureDays()[0];

function fullDay(index: number): DayRecord {
  if (template === undefined) throw new Error('no fixture day');
  return {
    ...template,
    day: addDays('2027-01-01', index),
    sleep: { ...template.sleep, asleepS: 28_800 },
    hrv: has(50),
    restingHr: has(60),
    respiratoryRate: has(15),
    spo2: has(97),
    skinTempC: has(34),
    readiness: has(60),
    readinessCalibrating: false,
    load: has(10),
    loadSoFar: null,
    steps: 5000,
  };
}

function history(length: number, change: (day: DayRecord, index: number) => DayRecord = (day) => day): DayRecord[] {
  return Array.from({ length }, (_, index) => change(fullDay(index), index));
}

const LATER = '2027-12-01';

function coverage(days: readonly DayRecord[], term: HistoryValue, today = LATER): ValueCoverage | undefined {
  const overview = historyOverview(days, today);
  return overview.kind === 'history' ? overview.values.find((value) => value.term === term) : undefined;
}

describe('history overview', () => {
  it('says there is no history instead of counting zeros', () => {
    expect(historyOverview([], LATER)).toEqual({ kind: 'empty' });
  });

  it('gives the first day, the last day, the count and every value', () => {
    const overview = historyOverview(history(10), LATER);
    expect(overview).toMatchObject({ kind: 'history', firstDay: '2027-01-01', lastDay: '2027-01-10', recordedDays: 10 });
    expect(overview.kind === 'history' ? overview.values : []).toEqual(
      HISTORY_VALUES.map((term) => ({
        term,
        days: 10,
        total: 10,
        completeness: 'complete',
        latestDay: '2027-01-10',
        reason: null,
        reasonDay: null,
        reasonDays: 0,
        weeks: [
          { present: 3, total: 3 },
          { present: 7, total: 7 },
        ],
      })),
    );
  });

  it('says a night was set aside instead of that there was no sleep', () => {
    const period = template?.sleep.periods[0];
    if (period === undefined) throw new Error('no fixture sleep');
    const aside = (nap: boolean) =>
      history(10, (day, index) =>
        index === 4 ? { ...day, sleep: { ...day.sleep, periods: [], asidePeriods: [{ ...period, nap }], asleepS: null }, hrv: lacks('no-sleep'), steps: null } : day,
      );
    expect(coverage(aside(false), 'asleep')).toMatchObject({ days: 9, reason: 'implausible-sleep', reasonDay: '2027-01-05' });
    expect(coverage(aside(false), 'hrv')).toMatchObject({ reason: 'implausible-sleep' });
    expect(coverage(aside(false), 'steps')).toMatchObject({ reason: 'no-data' });
    expect(coverage(aside(true), 'asleep')).toMatchObject({ reason: 'no-sleep' });
  });

  it('calls a value complete from 90 percent of the days and patchy below that', () => {
    const without = (count: number) => history(20, (day, index) => (index < count ? { ...day, hrv: lacks('low-coverage') } : day));
    expect(coverage(without(2), 'hrv')).toMatchObject({ days: 18, total: 20, completeness: 'complete', reason: 'low-coverage', reasonDays: 2 });
    expect(coverage(without(3), 'hrv')).toMatchObject({ days: 17, completeness: 'patchy', reason: 'low-coverage', reasonDay: '2027-01-03', reasonDays: 3 });
    expect(coverage(without(19), 'hrv')).toMatchObject({ days: 1, completeness: 'patchy' });
    expect(coverage(without(20), 'hrv')).toMatchObject({ days: 0, completeness: 'missing', latestDay: null, reason: 'low-coverage', reasonDay: '2027-01-20' });
  });

  it('counts the calendar days between records, so a long gap is not complete', () => {
    const january = history(5);
    const march = history(5).map((day, index) => ({ ...day, day: addDays('2027-03-01', index) }));
    const overview = historyOverview([...january, ...march], LATER);
    expect(overview).toMatchObject({ firstDay: '2027-01-01', lastDay: '2027-03-05', recordedDays: 10 });
    const hrv = coverage([...january, ...march], 'hrv');
    expect(hrv).toMatchObject({ days: 10, total: 64, completeness: 'patchy', reason: 'no-data', reasonDay: '2027-02-28', reasonDays: 54 });
    expect(hrv?.weeks).toHaveLength(10);
    expect(hrv?.weeks[5]).toEqual({ present: 0, total: 7 });
    expect(hrv?.weeks.reduce((sum, week) => sum + week.total, 0)).toBe(64);
    expect(coverage([...january, ...march], 'asleep')).toMatchObject({ completeness: 'patchy', reason: 'no-data' });
  });

  it('leaves an unfinished today out for the values it does not have yet', () => {
    const days = history(10, (day, index) => (index === 9 ? { ...day, hrv: lacks('low-coverage'), steps: 100 } : day));
    expect(coverage(days, 'hrv', '2027-01-10')).toMatchObject({ days: 9, total: 9, completeness: 'complete', latestDay: '2027-01-09', reason: null });
    expect(coverage(days, 'steps', '2027-01-10')).toMatchObject({ days: 10, total: 10, latestDay: '2027-01-10' });
    expect(coverage(days, 'hrv', '2027-01-11')).toMatchObject({ days: 9, total: 10, reason: 'low-coverage', reasonDay: '2027-01-10' });
  });

  it('has nothing to count when today is the only day and the value is not there yet', () => {
    const days = history(1, (day) => ({ ...day, hrv: lacks('low-coverage') }));
    expect(coverage(days, 'hrv', '2027-01-01')).toMatchObject({ days: 0, total: 0, completeness: 'missing', reason: null });
  });

  it('gives the latest day each value was there', () => {
    const days = history(10, (day, index) => (index > 5 ? { ...day, spo2: lacks('missing-signal') } : day));
    expect(coverage(days, 'spo2')).toMatchObject({ latestDay: '2027-01-06' });
    expect(coverage(days, 'hrv')).toMatchObject({ latestDay: '2027-01-10' });
  });

  it('counts a calibrating Readiness as absent', () => {
    const days = history(10, (day, index) => (index < 7 ? { ...day, readinessCalibrating: true } : day));
    expect(coverage(days, 'readiness')).toMatchObject({ days: 3, completeness: 'patchy', reason: 'needs-history', reasonDay: '2027-01-07', reasonDays: 7 });
  });

  it('gives the most common reason, and the latest one on a tie', () => {
    const reasons = ['no-sleep', 'no-sleep', 'low-coverage', null];
    const common = history(4, (day, index) => ({ ...day, spo2: lacks(reasons[index] ?? null) }));
    expect(coverage(common, 'spo2')).toMatchObject({ completeness: 'missing', reason: 'no-sleep', reasonDay: '2027-01-02' });
    const tied = history(2, (day, index) => ({ ...day, spo2: lacks(index === 0 ? 'no-sleep' : 'low-coverage') }));
    expect(coverage(tied, 'spo2')).toMatchObject({ reason: 'low-coverage', reasonDay: '2027-01-02' });
  });

  it('gives no reason when the records hold none', () => {
    const days = history(3, (day) => ({ ...day, restingHr: lacks(null) }));
    expect(coverage(days, 'restingHr')).toMatchObject({ days: 0, completeness: 'missing', reason: null, reasonDay: null, reasonDays: 0 });
  });

  it('names the reason the app uses for sleep and steps, which store none', () => {
    const days = history(2, (day) => ({ ...day, sleep: { ...day.sleep, asleepS: null }, steps: null }));
    expect(coverage(days, 'asleep')).toMatchObject({ completeness: 'missing', reason: 'no-sleep' });
    expect(coverage(days, 'steps')).toMatchObject({ completeness: 'missing', reason: 'no-data' });
  });

  it('counts the Load so far of the running day only, as the screens show it', () => {
    const days = history(3, (day) => ({ ...day, load: lacks('low-coverage'), loadSoFar: 5 }));
    expect(coverage(days, 'load', '2027-01-03')).toMatchObject({ days: 1, total: 3, completeness: 'patchy', latestDay: '2027-01-03', reason: 'low-coverage', reasonDay: '2027-01-02' });
  });
});

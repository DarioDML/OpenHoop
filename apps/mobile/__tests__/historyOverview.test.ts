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

function coverage(days: readonly DayRecord[], term: HistoryValue): ValueCoverage | undefined {
  const overview = historyOverview(days);
  return overview.kind === 'history' ? overview.values.find((value) => value.term === term) : undefined;
}

describe('history overview', () => {
  it('says there is no history instead of counting zeros', () => {
    expect(historyOverview([])).toEqual({ kind: 'empty' });
  });

  it('gives the first day, the last day, the count and every value', () => {
    const overview = historyOverview(history(10));
    expect(overview).toMatchObject({ kind: 'history', firstDay: '2027-01-01', lastDay: '2027-01-10', dayCount: 10 });
    expect(overview.kind === 'history' ? overview.values : []).toEqual(HISTORY_VALUES.map((term) => ({ term, days: 10, completeness: 'complete', reason: null, reasonDay: null })));
  });

  it('calls a value complete from 90 percent of the days and patchy below that', () => {
    const without = (count: number) => history(20, (day, index) => (index < count ? { ...day, hrv: lacks('low-coverage') } : day));
    expect(coverage(without(2), 'hrv')).toEqual({ term: 'hrv', days: 18, completeness: 'complete', reason: null, reasonDay: null });
    expect(coverage(without(3), 'hrv')).toEqual({ term: 'hrv', days: 17, completeness: 'patchy', reason: 'low-coverage', reasonDay: '2027-01-03' });
    expect(coverage(without(19), 'hrv')).toMatchObject({ days: 1, completeness: 'patchy' });
    expect(coverage(without(20), 'hrv')).toMatchObject({ days: 0, completeness: 'missing', reason: 'low-coverage', reasonDay: '2027-01-20' });
  });

  it('counts a calibrating Readiness as absent', () => {
    const days = history(10, (day, index) => (index < 7 ? { ...day, readinessCalibrating: true } : day));
    expect(coverage(days, 'readiness')).toEqual({ term: 'readiness', days: 3, completeness: 'patchy', reason: 'needs-history', reasonDay: '2027-01-07' });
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
    expect(coverage(days, 'restingHr')).toEqual({ term: 'restingHr', days: 0, completeness: 'missing', reason: null, reasonDay: null });
  });

  it('names the reason the app uses for sleep and steps, which store none', () => {
    const days = history(2, (day) => ({ ...day, sleep: { ...day.sleep, asleepS: null }, steps: null }));
    expect(coverage(days, 'asleep')).toMatchObject({ completeness: 'missing', reason: 'no-sleep' });
    expect(coverage(days, 'steps')).toMatchObject({ completeness: 'missing', reason: 'no-data' });
  });

  it('counts the Load so far of the running day only, as the screens show it', () => {
    const days = history(3, (day) => ({ ...day, load: lacks('low-coverage'), loadSoFar: 5 }));
    expect(coverage(days, 'load')).toEqual({ term: 'load', days: 1, completeness: 'patchy', reason: 'low-coverage', reasonDay: '2027-01-02' });
  });
});

import type { DayRecord } from '@openhoop/core';

import { createFixtureDays } from '@/data/fixtureSource';
import { rangeWindow } from '@/data/viewRange';
import { chartSeries, heartRateIn, monthlyMeans, nightsCounted, nightsIn, stretchesOutside, summarize, vitalWindowRow, weeklyMeans } from '@/data/vitalWindow';

import { FIXTURE_NOW } from './support/appData';

function withHrv(values: ReadonlyArray<number | null>): DayRecord[] {
  const base = createFixtureDays(FIXTURE_NOW);
  return base.map((day, i) => ({ ...day, hrv: { ...day.hrv, value: values[i] ?? null } }));
}

const STEADY = Array.from({ length: 40 }, (_, i) => 50 + (i % 3));

describe('a vital over a range', () => {
  it('collects the nights inside the window, gaps kept as null', () => {
    const days = withHrv(STEADY.map((v, i) => (i === 38 ? null : v)));
    const nights = nightsIn(days, rangeWindow('2026-11-25', 'week'), 'hrv');
    expect(nights.map((n) => n.day)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25']);
    expect(nights[1]?.value).toBeNull();
  });

  it('summarises mean, highest, lowest and measured nights', () => {
    const days = withHrv(STEADY.map((v, i) => (i === 39 ? 70 : i === 30 ? 30 : v)));
    const window = rangeWindow('2026-11-25', 'month');
    const summary = summarize(nightsIn(days, window, 'hrv'), nightsCounted(window, '2026-10-17', '2026-11-25'));
    expect(summary.highest).toEqual({ day: '2026-11-25', value: 70 });
    expect(summary.lowest).toEqual({ day: '2026-11-16', value: 30 });
    expect(summary.measured).toBe(25);
    expect(summary.total).toBe(25);
  });

  it('counts only nights between the first and latest recorded day', () => {
    expect(nightsCounted(rangeWindow('2026-11-25', 'year'), '2026-10-17', '2026-11-25')).toBe(40);
    expect(nightsCounted(rangeWindow('2026-11-25', 'month'), null, '2026-11-25')).toBe(0);
  });

  it('groups nights by month and by week', () => {
    const days = withHrv(STEADY);
    const nights = nightsIn(days, rangeWindow('2026-11-25', '6m'), 'hrv');
    expect(monthlyMeans(nights).map((m) => m.key)).toEqual(['2026-10', '2026-11']);
    expect(weeklyMeans(nights)[0]?.key).toBe('2026-10-12');
    expect(chartSeries(nights, '6m')).toHaveLength(weeklyMeans(nights).length);
    expect(chartSeries(nights, 'month')).toHaveLength(nights.length);
  });

  it('finds stretches of 3 or more nights in a row outside the range', () => {
    const values = STEADY.map((v, i) => (i >= 34 && i <= 37 ? 20 : i === 39 ? 90 : i === 33 ? 51 : v));
    const days = withHrv(values);
    const stretches = stretchesOutside(days, 'hrv', nightsIn(days, rangeWindow('2026-11-25', 'month'), 'hrv'));
    expect(stretches).toEqual([{ from: '2026-11-20', to: '2026-11-23', nights: 4, status: 'below' }]);
  });

  it('the Day row is that night against its baseline; longer rows average the window', () => {
    const days = withHrv(STEADY.map((v, i) => (i === 39 ? 80 : v)));
    const day = vitalWindowRow(days, rangeWindow('2026-11-25', 'day'), 'day', 'hrv');
    expect(day.value).toBe(80);
    expect(day.status).toBe('above');
    const month = vitalWindowRow(days, rangeWindow('2026-11-25', 'month'), 'month', 'hrv');
    expect(month.value).toBeCloseTo((STEADY.slice(15, 39).reduce((a, b) => a + b, 0) + 80) / 25, 6);
    expect(month.series).toHaveLength(25);
    expect(month.lastIndex).toBe(39);
  });

  it('no days or a single day never throws', () => {
    expect(vitalWindowRow([], rangeWindow('2026-11-25', 'month'), 'month', 'hrv')).toEqual({ value: null, baseline: null, status: null, series: [], lastIndex: -1 });
    const one = withHrv([55]).slice(0, 1);
    const row = vitalWindowRow(one, rangeWindow(one[0]?.day ?? '', 'day'), 'day', 'hrv');
    expect(row.value).toBe(55);
    expect(row.baseline).toBeNull();
    expect(stretchesOutside(one, 'hrv', nightsIn(one, rangeWindow(one[0]?.day ?? '', 'week'), 'hrv'))).toEqual([]);
  });
});

describe('heart rate over a range', () => {
  it('takes the lowest and highest of the window and the mean of the daily averages', () => {
    const base = createFixtureDays(FIXTURE_NOW);
    const days = base.map((day, i) => ({ ...day, heartRate: { ...day.heartRate, min: 50 + (i % 4), avg: 70, max: 150 + i } }));
    expect(heartRateIn(days, rangeWindow('2026-11-25', 'week'))).toEqual({ min: 51, avg: 70, max: 189 });
  });

  it('is null without a day that has heart rate', () => {
    const base = createFixtureDays(FIXTURE_NOW).map((day) => ({ ...day, heartRate: { min: null, avg: null, max: null } }));
    expect(heartRateIn(base, rangeWindow('2026-11-25', 'month'))).toBeNull();
    expect(heartRateIn([], rangeWindow('2026-11-25', 'day'))).toBeNull();
  });
});

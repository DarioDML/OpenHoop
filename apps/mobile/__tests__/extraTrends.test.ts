import type { DayRecord } from '@openhoop/core';

import { createFixtureDays } from '@/data/fixtureSource';
import { daytimeHighShare, intensityMinutes, intensitySeries, intensityTotals, restorativePercent, stressPairMeans, stressPairs } from '@/data/extraTrends';

import { FIXTURE_NOW } from './support/appData';

function firstDay(): DayRecord {
  const first = createFixtureDays(FIXTURE_NOW)[0];
  if (first === undefined) throw new Error('fixture');
  return first;
}

const base = firstDay();

function day(index: number, over: Partial<DayRecord> = {}): DayRecord {
  return { ...base, day: `2026-01-${String(index + 1).padStart(2, '0')}`, ...over };
}

describe('aerobic and high-intensity minutes', () => {
  it('splits zones 1 to 3 from zones 4 and 5 and ignores time below zone 1', () => {
    expect(intensityMinutes({ zoneSeconds: [600, 60, 120, 180, 240, 300] })).toEqual({ aerobicMin: 6, highMin: 9 });
    expect(intensityMinutes({ zoneSeconds: [0, 0, 0, 0, 0, 0] })).toEqual({ aerobicMin: 0, highMin: 0 });
  });

  it('gives no value for a broken zone list', () => {
    expect(intensityMinutes({ zoneSeconds: [1, 2, 3] })).toBeNull();
    expect(intensityMinutes({ zoneSeconds: [0, -60, 0, 0, 0, 0] })).toBeNull();
  });

  it('adds up the days that have zones and the share of high intensity', () => {
    const points = intensitySeries([day(0, { zoneSeconds: [0, 600, 600, 600, 300, 300] }), day(1, { zoneSeconds: [] }), day(2, { zoneSeconds: [0, 0, 0, 0, 0, 0] })]);
    expect(points.map((p) => p.aerobicMin)).toEqual([30, null, 0]);
    expect(intensityTotals(points)).toEqual({ aerobicMin: 30, highMin: 10, highShare: 25, days: 2 });
    expect(intensityTotals([]).highShare).toBeNull();
  });
});

describe('restorative sleep', () => {
  function staged(totals: { wake: number; light: number; deep: number; rem: number } | null): DayRecord {
    return day(0, { sleep: { ...base.sleep, stages: { algo: 'test', reason: totals === null ? 'no-sleep' : null, coverage: totals === null ? null : 1, totals } } });
  }

  it('is deep plus REM over light, deep and REM sleep', () => {
    expect(restorativePercent(staged({ wake: 1_800, light: 14_400, deep: 3_600, rem: 3_600 }))).toBe(33);
  });

  it('gives no value without stages or sleep', () => {
    expect(restorativePercent(staged(null))).toBeNull();
    expect(restorativePercent(staged({ wake: 600, light: 0, deep: 0, rem: 0 }))).toBeNull();
    expect(restorativePercent(day(0, { sleep: { ...base.sleep, stages: undefined } }))).toBeNull();
  });
});

describe('daytime and sleep stress', () => {
  function stressed(index: number, scores: readonly (number | null)[]): DayRecord {
    const windows = scores.map((score, i) => ({ t: i * 300, hr: 70, rmssd: null, score }));
    return day(index, { stress: { algo: 'test', reason: null, baselineDays: 10, windows } });
  }

  it('is the share of scored daytime windows at the high level', () => {
    const scores = [...Array<number>(9).fill(0.5), 2.5, 2.5, 2.5, null];
    expect(daytimeHighShare(stressed(0, scores))).toBe(25);
  });

  it('needs an hour of scored windows, as the sleep value does', () => {
    expect(daytimeHighShare(stressed(0, Array<number>(11).fill(2.5)))).toBeNull();
    expect(daytimeHighShare(day(0, { stress: null }))).toBeNull();
    expect(daytimeHighShare(undefined)).toBeNull();
  });

  it('pairs the daytime share with the night value of the same day', () => {
    const days = [stressed(0, Array<number>(12).fill(2.5)), stressed(1, Array<number>(12).fill(0))];
    const pairs = stressPairs(days, new Map([['2026-01-01', 10]]));
    expect(pairs).toEqual([
      { day: '2026-01-01', daytime: 100, sleep: 10 },
      { day: '2026-01-02', daytime: 0, sleep: null },
    ]);
    expect(stressPairMeans(pairs)).toEqual({ daytime: 50, sleep: 10 });
  });
});

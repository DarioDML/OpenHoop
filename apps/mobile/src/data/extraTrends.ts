import { STRESS_MIN_DAY_WINDOWS, STRESS_WINDOW_S } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';

import { mean } from './derived';
import { restorativePct } from './sleepDerived';
import { stressForDay } from './stressDerived';

const ZONE_COUNT = 6;
export const AEROBIC_ZONES: readonly number[] = [1, 2, 3];
export const HIGH_ZONES: readonly number[] = [4, 5];
export const STRESS_COMPARE_DAYS = 28;

export interface IntensityPoint {
  day: string;
  aerobicMin: number | null;
  highMin: number | null;
}

export interface IntensityTotals {
  aerobicMin: number;
  highMin: number;
  highShare: number | null;
  days: number;
}

function zoneMinutes(zoneSeconds: readonly number[], zones: readonly number[]): number {
  return zones.reduce((sum, z) => sum + (zoneSeconds[z] ?? 0), 0) / 60;
}

export function intensityMinutes(day: Pick<DayRecord, 'zoneSeconds'>): { aerobicMin: number; highMin: number } | null {
  const zones = day.zoneSeconds;
  if (!Array.isArray(zones) || zones.length !== ZONE_COUNT || zones.some((s) => typeof s !== 'number' || !Number.isFinite(s) || s < 0)) return null;
  return { aerobicMin: zoneMinutes(zones, AEROBIC_ZONES), highMin: zoneMinutes(zones, HIGH_ZONES) };
}

export function intensitySeries(days: readonly DayRecord[]): IntensityPoint[] {
  return days.map((day) => {
    const minutes = intensityMinutes(day);
    return { day: day.day, aerobicMin: minutes?.aerobicMin ?? null, highMin: minutes?.highMin ?? null };
  });
}

export function intensityTotals(points: readonly IntensityPoint[]): IntensityTotals {
  let aerobicMin = 0;
  let highMin = 0;
  let days = 0;
  for (const p of points) {
    if (p.aerobicMin === null || p.highMin === null) continue;
    aerobicMin += p.aerobicMin;
    highMin += p.highMin;
    days++;
  }
  const total = aerobicMin + highMin;
  return { aerobicMin, highMin, highShare: total > 0 ? (highMin / total) * 100 : null, days };
}

export function restorativePercent(day: Pick<DayRecord, 'sleep'>): number | null {
  return restorativePct(day.sleep.stages?.totals);
}

export function restorativeSeries(days: readonly DayRecord[]): (number | null)[] {
  return days.map(restorativePercent);
}

export function daytimeHighShare(day: DayRecord | undefined): number | null {
  const { low, medium, high } = stressForDay(day).seconds;
  const total = low + medium + high;
  if (total < STRESS_MIN_DAY_WINDOWS * STRESS_WINDOW_S) return null;
  return Math.round((high / total) * 100);
}

export interface StressPair {
  day: string;
  daytime: number | null;
  sleep: number | null;
}

export function stressPairs(days: readonly DayRecord[], sleepByDay: ReadonlyMap<string, number | null>): StressPair[] {
  return days.map((day) => ({ day: day.day, daytime: daytimeHighShare(day), sleep: sleepByDay.get(day.day) ?? null }));
}

export function stressPairMeans(pairs: readonly StressPair[]): { daytime: number | null; sleep: number | null } {
  return { daytime: mean(pairs.map((p) => p.daytime)), sleep: mean(pairs.map((p) => p.sleep)) };
}

export const MONTH_BUCKETS_FROM_DAYS = 62;
export const WEEK_BUCKETS_FROM_DAYS = 32;
export const HARD_SHARE_STEADY_POINTS = 5;

export interface IntensityBucket {
  key: string;
  aerobicMin: number | null;
  highMin: number | null;
}

export function intensityBuckets(points: readonly IntensityPoint[], byMonth: boolean): IntensityBucket[] {
  const buckets: IntensityBucket[] = [];
  for (const p of points) {
    const key = byMonth ? p.day.slice(0, 7) : p.day;
    let bucket = buckets[buckets.length - 1];
    if (bucket === undefined || bucket.key !== key) {
      bucket = { key, aerobicMin: null, highMin: null };
      buckets.push(bucket);
    }
    if (p.aerobicMin === null || p.highMin === null) continue;
    bucket.aerobicMin = (bucket.aerobicMin ?? 0) + p.aerobicMin;
    bucket.highMin = (bucket.highMin ?? 0) + p.highMin;
  }
  return buckets;
}

export type HardTrend = 'up' | 'down' | 'same';

function hardShare(buckets: readonly IntensityBucket[]): number | null {
  const totals = intensityTotals(buckets.map((b) => ({ day: b.key, aerobicMin: b.aerobicMin, highMin: b.highMin })));
  return totals.highShare;
}

export function hardShareTrend(buckets: readonly IntensityBucket[]): HardTrend | null {
  const filled = buckets.filter((b) => b.aerobicMin !== null && b.highMin !== null && b.aerobicMin + b.highMin > 0);
  if (filled.length < 2) return null;
  const half = Math.floor(filled.length / 2);
  const before = hardShare(filled.slice(0, half));
  const after = hardShare(filled.slice(filled.length - half));
  if (before === null || after === null) return null;
  if (after - before > HARD_SHARE_STEADY_POINTS) return 'up';
  if (before - after > HARD_SHARE_STEADY_POINTS) return 'down';
  return 'same';
}

export interface WeekPoint {
  key: string;
  value: number | null;
}

export function weeklyMeans(days: readonly string[], values: readonly (number | null)[], weekOf: (day: string) => string): WeekPoint[] {
  const out: { key: string; sum: number; n: number }[] = [];
  days.forEach((day, i) => {
    const key = weekOf(day);
    let bucket = out[out.length - 1];
    if (bucket === undefined || bucket.key !== key) {
      bucket = { key, sum: 0, n: 0 };
      out.push(bucket);
    }
    const value = values[i] ?? null;
    if (value === null) return;
    bucket.sum += value;
    bucket.n += 1;
  });
  return out.map((b) => ({ key: b.key, value: b.n === 0 ? null : b.sum / b.n }));
}

export function weeksOutside(points: readonly WeekPoint[], band: { low: number; high: number }): { inside: number; outside: number } {
  let inside = 0;
  let outside = 0;
  for (const p of points) {
    if (p.value === null) continue;
    if (p.value < band.low || p.value > band.high) outside += 1;
    else inside += 1;
  }
  return { inside, outside };
}

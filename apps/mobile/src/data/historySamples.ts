import type { DayRecord, SampleRow } from '@openhoop/core';

import { unixToIsoDate } from '@/lib/dates';

import { mainPeriod } from './dailyDerived';

export interface ValueRange {
  low: number;
  high: number;
}

export interface HistorySamplesView {
  from: number;
  to: number;
  samples: number;
  motionG: number[];
  skinTempC: number[];
  rrMs: number[];
  skinRange: ValueRange | null;
  rrRange: ValueRange | null;
}

export const HISTORY_TRACE_BUCKETS = 240;

export interface MainNight {
  day: string;
  from: number;
  to: number;
}

export function latestMainNight(days: readonly DayRecord[]): MainNight | null {
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i];
    const period = day === undefined ? null : mainPeriod(day);
    if (day !== undefined && period !== null) return { day: day.day, from: period.onset, to: period.offset };
  }
  return null;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function widen(range: ValueRange | null, value: number): ValueRange {
  return range === null ? { low: value, high: value } : { low: Math.min(range.low, value), high: Math.max(range.high, value) };
}

interface Mean {
  sum: number;
  n: number;
}

function add(mean: Mean, value: number): void {
  mean.sum += value;
  mean.n += 1;
}

function average(mean: Mean, digits: number): number {
  return mean.n === 0 ? Number.NaN : round(mean.sum / mean.n, digits);
}

export function historySamplesView(rows: readonly SampleRow[], from: number, to: number, buckets: number = HISTORY_TRACE_BUCKETS): HistorySamplesView {
  const history = rows.filter((row) => row.source === 'history' && row.t >= from && row.t < to);
  const count = history.length === 0 ? 0 : Math.max(1, buckets);
  const width = Math.max(1, (to - from) / Math.max(1, count));
  const means = Array.from({ length: count }, () => ({ motion: { sum: 0, n: 0 }, temp: { sum: 0, n: 0 }, rr: { sum: 0, n: 0 } }));
  let skinRange: ValueRange | null = null;
  let rrRange: ValueRange | null = null;
  for (const row of history) {
    const bucket = means[Math.min(count - 1, Math.floor((row.t - from) / width))];
    if (bucket === undefined) continue;
    if (row.motionG !== null) add(bucket.motion, row.motionG);
    if (row.skinTempC !== null) {
      add(bucket.temp, row.skinTempC);
      skinRange = widen(skinRange, row.skinTempC);
    }
    for (const rr of row.rr) {
      add(bucket.rr, rr);
      rrRange = widen(rrRange, rr);
    }
  }
  return {
    from,
    to,
    samples: history.length,
    motionG: means.map((bucket) => average(bucket.motion, 3)),
    skinTempC: means.map((bucket) => average(bucket.temp, 2)),
    rrMs: means.map((bucket) => average(bucket.rr, 0)),
    skinRange,
    rrRange,
  };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function localTime(unixS: number, tzOffsetS: number): string {
  const date = new Date((unixS + tzOffsetS) * 1000);
  return `${unixToIsoDate(unixS, tzOffsetS)} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

export function historySamplesCsv(rows: readonly SampleRow[], tzOffsetOf: (unixS: number) => number): string {
  const lines = ['local_time,unix_s,motion_g,skin_temp_c,rr_ms'];
  for (const row of rows) {
    if (row.source !== 'history') continue;
    lines.push([localTime(row.t, tzOffsetOf(row.t)), row.t, row.motionG ?? '', row.skinTempC ?? '', row.rr.join(' ')].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function historySamplesFileName(nowS: number): string {
  return `openhoop-history-samples-${new Date(nowS * 1000).toISOString().slice(0, 10)}.csv`;
}

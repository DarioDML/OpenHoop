import type { DayRecord } from '@openhoop/core';

import { addDays, baselineAt, mean, metricValue, rangeStatus, weekStart, type Baseline, type MetricKey, type RangeStatus } from './derived';
import type { RangeKey, RangeWindow } from './viewRange';

export interface NightValue {
  day: string;
  index: number;
  value: number | null;
}

export interface Extreme {
  day: string;
  value: number;
}

export interface WindowSummary {
  mean: number | null;
  measured: number;
  total: number;
  highest: Extreme | null;
  lowest: Extreme | null;
}

export interface PeriodMean {
  key: string;
  mean: number | null;
}

export interface Stretch {
  from: string;
  to: string;
  nights: number;
  status: 'above' | 'below';
}

export interface VitalWindowRow {
  value: number | null;
  baseline: Baseline | null;
  status: RangeStatus | null;
  series: Array<number | null>;
  lastIndex: number;
}

export const STRETCH_MIN_NIGHTS = 3;

export function nightsIn(days: readonly DayRecord[], window: RangeWindow, key: MetricKey): NightValue[] {
  const out: NightValue[] = [];
  days.forEach((day, index) => {
    if (day.day >= window.from && day.day <= window.to) out.push({ day: day.day, index, value: metricValue(day, key) });
  });
  return out;
}

export function nightsCounted(window: RangeWindow, first: string | null, latest: string): number {
  if (first === null) return 0;
  const from = window.from > first ? window.from : first;
  const to = window.to < latest ? window.to : latest;
  if (to < from) return 0;
  let count = 0;
  for (let day = from; day <= to; day = addDays(day, 1)) count++;
  return count;
}

export function summarize(nights: readonly NightValue[], total: number): WindowSummary {
  let highest: Extreme | null = null;
  let lowest: Extreme | null = null;
  for (const night of nights) {
    if (night.value === null) continue;
    if (highest === null || night.value > highest.value) highest = { day: night.day, value: night.value };
    if (lowest === null || night.value < lowest.value) lowest = { day: night.day, value: night.value };
  }
  return { mean: mean(nights.map((n) => n.value)), measured: nights.filter((n) => n.value !== null).length, total, highest, lowest };
}

function groupMeans(nights: readonly NightValue[], keyOf: (day: string) => string): PeriodMean[] {
  const groups = new Map<string, Array<number | null>>();
  for (const night of nights) {
    const key = keyOf(night.day);
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [night.value]);
    else list.push(night.value);
  }
  return [...groups.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([key, values]) => ({ key, mean: mean(values) }));
}

export function monthlyMeans(nights: readonly NightValue[]): PeriodMean[] {
  return groupMeans(nights, (day) => day.slice(0, 7));
}

export function weeklyMeans(nights: readonly NightValue[]): PeriodMean[] {
  return groupMeans(nights, weekStart);
}

export function chartSeries(nights: readonly NightValue[], range: RangeKey): Array<number | null> {
  if (range === '6m' || range === 'year' || range === 'all') return weeklyMeans(nights).map((w) => w.mean);
  return nights.map((n) => n.value);
}

export function stretchesOutside(days: readonly DayRecord[], key: MetricKey, nights: readonly NightValue[], min: number = STRETCH_MIN_NIGHTS): Stretch[] {
  const out: Stretch[] = [];
  let run: { from: string; to: string; nights: number; status: 'above' | 'below' } | null = null;
  const close = (): void => {
    if (run !== null && run.nights >= min) out.push(run);
    run = null;
  };
  for (const night of nights) {
    const status = rangeStatus(night.value, baselineAt(days, night.index, key));
    if (status !== 'above' && status !== 'below') {
      close();
      continue;
    }
    if (run !== null && run.status === status && addDays(run.to, 1) === night.day) {
      run.to = night.day;
      run.nights++;
    } else {
      close();
      run = { from: night.day, to: night.day, nights: 1, status };
    }
  }
  close();
  return out;
}

export function vitalWindowRow(days: readonly DayRecord[], window: RangeWindow, range: RangeKey, key: MetricKey): VitalWindowRow {
  const nights = nightsIn(days, window, key);
  const measured = nights.filter((n) => n.value !== null);
  const last = measured[measured.length - 1] ?? nights[nights.length - 1];
  const lastIndex = last?.index ?? -1;
  const value = range === 'day' ? (nights[0]?.value ?? null) : mean(nights.map((n) => n.value));
  const baseline = lastIndex >= 0 ? baselineAt(days, lastIndex, key) : null;
  return { value, baseline, status: rangeStatus(value, baseline), series: chartSeries(nights, range), lastIndex };
}

export interface HeartRateRange {
  min: number;
  avg: number;
  max: number;
}

export function heartRateIn(days: readonly DayRecord[], window: RangeWindow): HeartRateRange | null {
  let min: number | null = null;
  let max: number | null = null;
  const avgs: number[] = [];
  for (const day of days) {
    if (day.day < window.from || day.day > window.to) continue;
    const { avg } = day.heartRate;
    if (avg === null) continue;
    avgs.push(avg);
    const low = day.heartRate.min ?? avg;
    const high = day.heartRate.max ?? avg;
    min = min === null ? low : Math.min(min, low);
    max = max === null ? high : Math.max(max, high);
  }
  const average = mean(avgs);
  return min === null || max === null || average === null ? null : { min, avg: average, max };
}

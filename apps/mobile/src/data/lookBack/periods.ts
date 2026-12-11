import { mean } from '../derived';
import type { MonthDial, MonthValue, StoryDay, StorySource } from './types';

const DAY_MS = 86_400_000;

export interface YearPeriod {
  first: string;
  last: string;
  days: number;
}

export function pad(n: number): string {
  return n.toString().padStart(2, '0');
}

function epochDay(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
}

export function monthStart(year: number, month: number): string {
  return `${year}-${pad(month)}-01`;
}

export function dayOfYear(day: string): number {
  return dayCount(`${day.slice(0, 4)}-01-01`, day) - 1;
}

export function daysInYear(year: number): number {
  return dayCount(`${year}-01-01`, `${year}-12-31`);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function dayCount(first: string, last: string): number {
  return Math.max(0, epochDay(last) - epochDay(first) + 1);
}

export function yearPeriod(year: number, today: string): YearPeriod {
  const first = `${year}-01-01`;
  const end = `${year}-12-31`;
  const last = today < end ? today : end;
  return { first, last, days: dayCount(first, last) };
}

export function monthDials(days: readonly StoryDay[], year: number, firstDay: string, lastDay: string, run: { first: string; last: string } | null): MonthDial[] {
  const measured = new Set(days.filter((d) => d.measured).map((d) => d.day));
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const length = daysInMonth(year, month);
    const monthStart = `${year}-${pad(month)}-01`;
    const monthEnd = `${year}-${pad(month)}-${pad(length)}`;
    const from = monthStart > firstDay ? monthStart : firstDay;
    const to = monthEnd < lastDay ? monthEnd : lastDay;
    const counted = dayCount(from, to);
    const gaps: number[] = [];
    const inRun: number[] = [];
    let measuredCount = 0;
    for (let dayOfMonth = 1; dayOfMonth <= length; dayOfMonth++) {
      const day = `${year}-${pad(month)}-${pad(dayOfMonth)}`;
      if (run !== null && day >= run.first && day <= run.last) inRun.push(dayOfMonth);
      if (day < from || day > to) continue;
      if (measured.has(day)) measuredCount++;
      else gaps.push(dayOfMonth);
    }
    return { month, days: length, counted, from: counted === 0 ? 1 : Number(from.slice(8, 10)), measured: measuredCount, gaps, run: inRun };
  });
}

export function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle] ?? 0;
  if (sorted.length % 2 === 1) return high;
  return ((sorted[middle - 1] ?? high) + high) / 2;
}

export function monthOfDay(day: string): number {
  return Number(day.slice(5, 7));
}

export function monthlyValues(days: readonly StoryDay[], pick: (d: StoryDay) => number | null): number[][] {
  const months: number[][] = Array.from({ length: 12 }, () => []);
  for (const day of days) {
    const value = pick(day);
    if (value !== null) months[monthOfDay(day.day) - 1]?.push(value);
  }
  return months;
}

export function monthlyMeans(days: readonly StoryDay[], pick: (d: StoryDay) => number | null): Array<number | null> {
  return monthlyValues(days, pick).map((values) => mean(values));
}

export interface FirstLast {
  first: MonthValue;
  last: MonthValue;
  perMonth: Array<number | null>;
}

export function firstLastMonths(
  days: readonly StoryDay[],
  pick: (d: StoryDay) => number | null,
  minCount: number,
  aggregate: (values: readonly number[]) => number | null = mean,
): FirstLast | null {
  const sources: StorySource[] = ['band', 'imported'];
  for (const source of sources) {
    const months = monthlyValues(
      days.filter((d) => d.source === source),
      pick,
    );
    const perMonth = months.map((values) => (values.length >= minCount ? aggregate(values) : null));
    const qualifying = perMonth.flatMap((value, index) => (value === null ? [] : [{ month: index + 1, value, count: months[index]?.length ?? 0, source }]));
    const first = qualifying[0];
    const last = qualifying[qualifying.length - 1];
    if (first !== undefined && last !== undefined && first.month !== last.month) return { first, last, perMonth };
  }
  return null;
}

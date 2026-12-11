import type { MonthDial, StoryDay } from './types';

const DAY_MS = 86_400_000;

export interface YearPeriod {
  first: string;
  last: string;
  days: number;
}

function pad(n: number): string {
  return n.toString().padStart(2, '0');
}

function epochDay(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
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
    return { month, days: length, counted, measured: measuredCount, gaps, run: inRun };
  });
}

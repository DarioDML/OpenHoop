import { formatLongDay, formatMonthTitle, isDayString } from './dailyDerived';
import { addDays, weekStart } from './derived';
import type { Language } from './types';

export type RangeKey = 'day' | 'week' | 'month' | '6m' | 'year' | 'all';

export const RANGE_KEYS: readonly RangeKey[] = ['day', 'week', 'month', '6m', 'year', 'all'];

export interface RangeWindow {
  from: string;
  to: string;
  days: number;
}

const DAY_MS = 86_400_000;
const RANGE_MONTHS: Readonly<Record<'month' | '6m' | 'year', number>> = { month: 1, '6m': 6, year: 12 };

interface YearMonthDay {
  year: number;
  month: number;
  date: number;
}

function parts(day: string): YearMonthDay {
  const [year, month, date] = day.split('-').map(Number);
  return { year: year ?? 1970, month: month ?? 1, date: date ?? 1 };
}

function pad(n: number): string {
  return n.toString().padStart(2, '0');
}

function format({ year, month, date }: YearMonthDay): string {
  return `${year.toString().padStart(4, '0')}-${pad(month)}-${pad(date)}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function addMonths(day: string, delta: number): string {
  const { year, month, date } = parts(day);
  const total = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  return format({ year: nextYear, month: nextMonth, date: Math.min(date, daysInMonth(nextYear, nextMonth)) });
}

function monthStart(day: string): string {
  return format({ ...parts(day), date: 1 });
}

function monthEnd(day: string): string {
  const { year, month } = parts(day);
  return format({ year, month, date: daysInMonth(year, month) });
}

function epochDay(day: string): number {
  const { year, month, date } = parts(day);
  return Date.UTC(year, month - 1, date) / DAY_MS;
}

function windowOf(from: string, to: string): RangeWindow {
  return { from, to, days: epochDay(to) - epochDay(from) + 1 };
}

export function rangeWindow(day: string, range: RangeKey, first: string | null = null): RangeWindow {
  if (range === 'day') return windowOf(day, day);
  if (range === 'all') return windowOf(first !== null && first < day ? first : day, day);
  if (range === 'week') {
    const from = weekStart(day);
    return windowOf(from, addDays(from, 6));
  }
  return windowOf(addMonths(monthStart(day), 1 - RANGE_MONTHS[range]), monthEnd(day));
}

export function spanDays(days: ReadonlyArray<{ day: string }>): number {
  const first = days[0];
  const last = days[days.length - 1];
  return first === undefined || last === undefined ? 0 : windowOf(first.day, last.day).days;
}

export function effectiveRange(ranges: readonly RangeKey[], chosen: RangeKey | null, defaultRange: RangeKey): RangeKey {
  if (chosen !== null && ranges.includes(chosen)) return chosen;
  if (ranges.includes(defaultRange)) return defaultRange;
  return ranges[0] ?? defaultRange;
}

export function hasPreviousRange(range: RangeKey): boolean {
  return range !== 'all';
}

export function stepDay(day: string, range: RangeKey, direction: -1 | 1): string {
  if (range === 'all') return day;
  if (range === 'day') return addDays(day, direction);
  if (range === 'week') return addDays(day, 7 * direction);
  return addMonths(day, RANGE_MONTHS[range] * direction);
}

export function resolveViewDay(requested: string | null, recordedDays: readonly string[], calendarToday: string): string {
  const first = recordedDays[0];
  const latest = recordedDays[recordedDays.length - 1];
  if (first === undefined || latest === undefined) return calendarToday;
  if (!isDayString(requested) || requested < first || requested > latest) return latest;
  return requested;
}

function localeOf(language: Language): string {
  return language === 'nl' ? 'nl-NL' : 'en-GB';
}

function formatPart(day: string, language: Language, options: Intl.DateTimeFormatOptions): string {
  const { year, month, date } = parts(day);
  return new Date(Date.UTC(year, month - 1, date)).toLocaleDateString(localeOf(language), { ...options, timeZone: 'UTC' });
}

export function rangeLabel(window: RangeWindow, range: RangeKey, language: Language): string {
  const from = parts(window.from);
  const to = parts(window.to);
  if (range === 'day') return formatLongDay(window.to, language);
  if (range === 'month') return formatMonthTitle(to.year, to.month, language);
  if (range === 'week') {
    const end = formatPart(window.to, language, { day: 'numeric', month: 'short' });
    const sameMonth = from.year === to.year && from.month === to.month;
    const start = sameMonth ? String(from.date) : formatPart(window.from, language, { day: 'numeric', month: 'short' });
    return `${start} – ${end}`;
  }
  const startMonth = formatPart(window.from, language, { month: 'short' });
  const endMonth = formatPart(window.to, language, { month: 'short' });
  if (from.year === to.year) return `${startMonth} – ${endMonth} ${to.year}`;
  return `${startMonth} ${from.year} – ${endMonth} ${to.year}`;
}

import type { DayRecord } from '@openhoop/core';

import { addDays, mean, metricValue } from './derived';

export const SPO2_WEEK_NIGHTS = 7;
export const SPO2_WEEK_MIN_NIGHTS = 4;
export const SPO2_WEEK_CHART_DAYS = 42;

export interface Spo2Week {
  mean: number | null;
  nights: number;
  chart: Array<number | null>;
}

export function spo2Week(days: readonly DayRecord[], index: number): Spo2Week | null {
  const day = days[index]?.day;
  if (day === undefined) return null;
  const values = new Map(days.slice(0, index + 1).map((d) => [d.day, metricValue(d, 'spo2')]));
  const nightsUpTo = (end: string): number[] =>
    Array.from({ length: SPO2_WEEK_NIGHTS }, (_, ago) => values.get(addDays(end, -ago)) ?? null).filter((v): v is number => v !== null);
  const averageUpTo = (end: string): number | null => {
    const nights = nightsUpTo(end);
    return nights.length < SPO2_WEEK_MIN_NIGHTS ? null : mean(nights);
  };
  return {
    mean: averageUpTo(day),
    nights: nightsUpTo(day).length,
    chart: Array.from({ length: SPO2_WEEK_CHART_DAYS }, (_, i) => averageUpTo(addDays(day, i - SPO2_WEEK_CHART_DAYS + 1))),
  };
}

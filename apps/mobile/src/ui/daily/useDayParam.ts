import type { DayRecord } from '@openhoop/core';
import { useLocalSearchParams, type Href } from 'expo-router';

import { indexOfDay, isDayString, singleParam } from '@/data/dailyDerived';
import type { MetricSlug } from '@/ui/daily/metrics';

export function dayIndexFor(days: readonly DayRecord[], requested: string | null): number {
  if (requested === null) return days.length - 1;
  return isDayString(requested) ? indexOfDay(days, requested) : -1;
}

export function useDayIndex(days: readonly DayRecord[]): number {
  const params = useLocalSearchParams<{ day?: string | string[] }>();
  return dayIndexFor(days, singleParam(params.day));
}

export function useDayIndexOr(days: readonly DayRecord[], fallback: number): number {
  const params = useLocalSearchParams<{ day?: string | string[] }>();
  const requested = singleParam(params.day);
  const index = isDayString(requested) ? indexOfDay(days, requested) : -1;
  return index >= 0 ? index : fallback;
}

export function pastDayOf(days: readonly DayRecord[], index: number): string | null {
  if (index === days.length - 1) return null;
  return days[index]?.day ?? null;
}

export type DayRoute = '/readiness' | '/training' | '/sleep' | '/health/vitals' | '/health/stress' | `/recovery/metric/${MetricSlug}`;

export function withDay(path: DayRoute, pastDay: string | null): Href {
  if (pastDay === null) return path;
  return `${path}?day=${encodeURIComponent(pastDay)}`;
}

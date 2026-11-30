import type { DayRecord } from '@openhoop/core';
import { useLocalSearchParams, type Href } from 'expo-router';

import { indexOfDay, isDayString, singleParam } from '@/data/dailyDerived';
import type { VitalRoute } from '@/ui/daily/metrics';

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

export type DayRoute = '/readiness' | '/training' | '/sleep' | '/sleep/need' | '/health' | '/health/stress' | '/health/heart-rate' | VitalRoute;

export function withDay(path: DayRoute, pastDay: string | null): Href {
  if (pastDay === null) return path;
  return `${path}?day=${encodeURIComponent(pastDay)}`;
}

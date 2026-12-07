import type { ActivityRow, DayRecord, SetAsideHeartRate, SetAsideHeartRateField, SetAsideItem } from '@openhoop/core';
import type { Href } from 'expo-router';

import { deviceTzOffsetS } from '@/lib/dates';

import { toActivityType } from './activities';
import type { ActivityType } from './activityDerived';

export type SetAsideSpanItem = Exclude<SetAsideItem, SetAsideHeartRate>;

export interface SetAsideEntry {
  key: string;
  item: SetAsideItem;
  day: string | null;
  at: number;
  tzOffsetS: number;
  activityType: ActivityType | null;
  nap: boolean;
  href: Href | null;
}

export function isSpanItem(item: SetAsideItem): item is SetAsideSpanItem {
  return item.kind !== 'heart-rate';
}

export function spanSeconds(item: SetAsideSpanItem): number {
  return Math.max(0, item.end - item.start);
}

function entryOf(item: SetAsideItem, days: readonly DayRecord[], rows: readonly ActivityRow[]): SetAsideEntry {
  const record = item.day === null ? undefined : days.find((d) => d.day === item.day);
  const at = isSpanItem(item) ? item.start : (record?.start ?? 0);
  const base = { item, day: item.day, at, tzOffsetS: record?.tzOffsetS ?? deviceTzOffsetS(new Date(at * 1000)), activityType: null, nap: false };
  switch (item.kind) {
    case 'activity': {
      const row = rows.find((r) => r.id === item.id);
      return { ...base, key: `activity-${item.id}`, activityType: row === undefined ? null : toActivityType(row.type), href: { pathname: '/activity/details', params: { id: String(item.id) } } };
    }
    case 'workout': {
      const workout = record?.asideWorkouts?.find((w) => w.start === item.start);
      return { ...base, key: `workout-${item.start}`, activityType: workout?.kind ?? null, href: { pathname: '/activity/details', params: { day: item.day, aside: String(item.start) } } };
    }
    case 'sleep': {
      const period = record?.sleep.asidePeriods?.find((p) => p.onset === item.start);
      return { ...base, key: `sleep-${item.start}`, nap: period?.nap === true, href: { pathname: '/sleep/edit', params: { day: item.day } } };
    }
    case 'heart-rate':
      return { ...base, key: `heart-${item.day}-${item.field}`, href: null };
  }
}

export function setAsideEntries(items: readonly SetAsideItem[], days: readonly DayRecord[], rows: readonly ActivityRow[]): SetAsideEntry[] {
  return items.map((item) => entryOf(item, days, rows)).sort((a, b) => b.at - a.at);
}

export function entryOnDay(entry: SetAsideEntry, day: DayRecord): boolean {
  if (entry.day === day.day) return true;
  const { item } = entry;
  return isSpanItem(item) && item.start < day.end && item.end > day.start;
}

export function heartRateAside(items: readonly SetAsideItem[], day: string | undefined): SetAsideHeartRate[] {
  return items.filter((item): item is SetAsideHeartRate => item.kind === 'heart-rate' && item.day === day);
}

export function isHeartRateAside(items: readonly SetAsideItem[], day: string | undefined, field: SetAsideHeartRateField): boolean {
  return heartRateAside(items, day).some((item) => item.field === field);
}

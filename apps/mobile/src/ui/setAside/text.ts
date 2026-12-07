import type { SetAsideItem } from '@openhoop/core';

import { formatLongDay } from '@/data/dailyDerived';
import { setAsideText } from '@/data/explainMissing';
import type { SetAsideEntry } from '@/data/setAside';
import { termName } from '@/data/terms';
import type { Language } from '@/data/types';
import type { TFunction } from '@/i18n/useT';
import { unixToIsoDate } from '@/lib/dates';
import { formatClock } from '@/lib/format';

export function dayLabel(epochS: number, tzOffsetS: number, language: Language): string {
  return formatLongDay(unixToIsoDate(epochS, tzOffsetS), language);
}

export function rangeText(t: TFunction, language: Language, start: number, end: number, tzOffsetS: number): string {
  const day = dayLabel(start, tzOffsetS, language);
  const endDay = dayLabel(end, tzOffsetS, language);
  const from = formatClock(start, tzOffsetS);
  const to = formatClock(end, tzOffsetS);
  if (day === endDay) return t('setAside.rangeSameDay', { day, from, to });
  return t('setAside.range', { from: `${day} ${from}`, to: `${endDay} ${to}` });
}

export function entryName(t: TFunction, entry: SetAsideEntry): string {
  switch (entry.item.kind) {
    case 'activity':
    case 'workout':
      return entry.activityType === null ? t(`setAside.kind.${entry.item.kind}`) : t(`activity.type.${entry.activityType}`);
    case 'sleep':
      return t(entry.nap ? 'setAside.kind.nap' : 'setAside.kind.night');
    case 'heart-rate':
      return termName('heartRate', t);
  }
}

export function shortReason(t: TFunction, item: SetAsideItem): string {
  const text = setAsideText(item);
  return t(text.short, text.params);
}

export function fullReason(t: TFunction, item: SetAsideItem): string {
  const text = setAsideText(item);
  return t(text.why, text.params);
}

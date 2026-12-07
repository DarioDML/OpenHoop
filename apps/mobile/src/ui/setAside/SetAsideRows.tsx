import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';

import { useAppData } from '@/data/context';
import { entryOnDay, isSpanItem, setAsideEntries, spanSeconds, type SetAsideEntry } from '@/data/setAside';
import { useT } from '@/i18n/useT';
import { formatClock } from '@/lib/format';
import { formatHm } from '@/data/dailyDerived';

import { entryIcon, SetAsideRow } from './SetAsideRow';
import { dayLabel, entryName, rangeText, shortReason } from './text';

export function useSetAsideEntries(): SetAsideEntry[] {
  const { setAside, days, asideActivities } = useAppData();
  return setAsideEntries(setAside, days, asideActivities);
}

export function ActivityAsideRows({ day }: { day: DayRecord }): ReactElement | null {
  const { t, language } = useT();
  const entries = useSetAsideEntries().filter((entry) => (entry.item.kind === 'activity' || entry.item.kind === 'workout') && entryOnDay(entry, day));
  return (
    <>
      {entries.map((entry) => {
        const { item } = entry;
        if (!isSpanItem(item)) return null;
        return (
          <SetAsideRow
            key={entry.key}
            testID={`aside-${entry.key}`}
            icon={entryIcon(entry)}
            title={entryName(t, entry)}
            subtitle={rangeText(t, language, item.start, item.end, entry.tzOffsetS)}
            tags={[t('setAside.tag')]}
            note={shortReason(t, item)}
            href={entry.href}
          />
        );
      })}
    </>
  );
}

export function SleepAsideRows({ days }: { days: readonly DayRecord[] }): ReactElement | null {
  const { t, language } = useT();
  const shown = new Set(days.map((d) => d.day));
  const entries = useSetAsideEntries().filter((entry) => entry.item.kind === 'sleep' && entry.day !== null && shown.has(entry.day));
  return (
    <>
      {entries.map((entry) => {
        const { item } = entry;
        if (!isSpanItem(item)) return null;
        return (
          <SetAsideRow
            key={entry.key}
            testID={`aside-${entry.key}`}
            icon="moon"
            title={t(entry.nap ? 'setAside.rowNap' : 'setAside.rowNight', { day: dayLabel(item.start, entry.tzOffsetS, language) })}
            subtitle={`${formatClock(item.start, entry.tzOffsetS)} – ${formatClock(item.end, entry.tzOffsetS)} · ${formatHm(spanSeconds(item))}`}
            tags={[t('setAside.tag')]}
            note={shortReason(t, item)}
            href={entry.href}
          />
        );
      })}
    </>
  );
}

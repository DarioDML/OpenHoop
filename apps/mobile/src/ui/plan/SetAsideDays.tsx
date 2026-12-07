import type { DayRecord } from '@openhoop/core';
import type { Href } from 'expo-router';
import type { ReactElement } from 'react';

import { formatLongDay } from '@/data/dailyDerived';
import { entryOnDay, type SetAsideEntry } from '@/data/setAside';
import { useT, type TFunction } from '@/i18n/useT';
import { formatLoad } from '@/lib/loadDisplay';
import type { Language } from '@/data/types';

import { entryIcon, SetAsideRow } from '../setAside/SetAsideRow';
import { useSetAsideEntries } from '../setAside/SetAsideRows';
import { entryName } from '../setAside/text';

function loadLine(t: TFunction, language: Language, day: DayRecord, first: SetAsideEntry): string {
  if (day.load.value === null) return t('setAside.week.noLoad');
  const value = formatLoad(day.load.value, language);
  const { kind } = first.item;
  return kind === 'activity' || kind === 'workout' ? t('setAside.week.without', { value, name: entryName(t, first).toLowerCase() }) : t('setAside.week.load', { value });
}

function hrefFor(day: DayRecord, first: SetAsideEntry): Href {
  return first.href ?? { pathname: '/health/heart-rate', params: { day: day.day } };
}

export function SetAsideDays({ days }: { days: readonly DayRecord[] }): ReactElement | null {
  const { t, language } = useT();
  const entries = useSetAsideEntries();
  return (
    <>
      {days.map((day) => {
        const onDay = entries.filter((entry) => entryOnDay(entry, day)).sort((a, b) => Number(a.href === null) - Number(b.href === null));
        const first = onDay[0];
        if (first === undefined) return null;
        const names = [...new Set(onDay.map((entry) => entryName(t, entry)))];
        return (
          <SetAsideRow
            key={day.day}
            testID={`week-aside-${day.day}`}
            icon={entryIcon(first)}
            title={formatLongDay(day.day, language)}
            subtitle={loadLine(t, language, day, first)}
            tags={names.map((name) => t('setAside.tagNamed', { name }))}
            href={hrefFor(day, first)}
          />
        );
      })}
    </>
  );
}

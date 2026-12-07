import type { DayRecord } from '@openhoop/core';
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatLongDay } from '@/data/dailyDerived';
import { addDays, visibleReadiness } from '@/data/derived';
import { feelingFirst, lastEasyDay, type FeelingFirst } from '@/data/feelingFirst';
import { aimAt } from '@/data/loadDerived';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { formatLoad } from '@/lib/loadDisplay';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { Sheet } from '@/ui/Sheet';
import { readinessBand, spacing, useTheme } from '@/ui/theme';

interface Props {
  feeling: FeelingFirst;
  days: readonly DayRecord[];
  index: number;
  onClose: () => void;
}

function TextCard({ title, body, testID }: { title: string; body: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <Card style={{ gap: spacing.md }} testID={testID}>
      <AppText variant="cardTitle">{title}</AppText>
      <AppText variant="body" color={colors.textSoft}>
        {body}
      </AppText>
    </Card>
  );
}

function DayRows({ today, last }: { today: string; last: string }) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const rows: string[] = [];
  for (let day = today; day <= addDays(last, 1); day = addDays(day, 1)) rows.push(day);
  return (
    <Card style={{ gap: 0, paddingVertical: spacing.xs }} testID="easy-days">
      {rows.map((day, i) => {
        const date = formatLongDay(day, language);
        const isToday = day === today;
        const state = day > last ? t('easy.usual') : t('easy.easy');
        return (
          <View
            key={day}
            accessible
            testID={`easy-day-${day}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.md,
              minHeight: 52,
              paddingVertical: 10,
              borderBottomWidth: i < rows.length - 1 ? 1 : 0,
              borderBottomColor: colors.border,
            }}>
            <AppText variant={isToday ? 'bodyStrong' : 'body'} color={isToday ? colors.text : colors.textSoft} style={{ flexShrink: 1 }}>
              {isToday ? t('easy.dayToday', { date }) : date}
            </AppText>
            <AppText variant="body" color={isToday ? colors.textSoft : colors.textMuted} style={{ flexShrink: 1, textAlign: 'right' }}>
              {state}
            </AppText>
          </View>
        );
      })}
    </Card>
  );
}

export function WhyEasySheet({ feeling, days, index, onClose }: Props): ReactElement | null {
  const { t, language } = useT();
  const { userData, cycle, updateUserData } = useAppData();
  const [previousWellDay] = useState(userData.feelingWellDay);
  const day = days[index];
  if (!day) return null;

  const ended = feelingFirst(userData, day.day) === null;
  const date = formatLongDay(feeling.day, language);
  const aim = loadTargetsHidden(userData.pregnancyPrefs, cycle) ? null : aimAt(days, index, userData);
  const aimText = aim === null ? null : t('easy.meansAim', { low: formatLoad(aim.low, language), high: formatLoad(aim.high, language) });
  const readiness = visibleReadiness(day).value;
  const band = readinessBand(readiness);
  const joined = (...parts: (string | null)[]): string => parts.filter((part): part is string => part !== null).join(' ');

  if (ended) {
    const todayText = joined(band === null ? null : t(`brief.sum.${band}`), aimText);
    return (
      <Sheet visible onClose={onClose} title={t('easy.endedTitle')} subtitle={t('easy.endedSubtitle')} testID="easy-sheet">
        <AppText variant="lead" soft>
          {t('easy.endedBody', { date })}
        </AppText>
        {todayText === '' ? null : <TextCard title={t('easy.endedToday')} body={todayText} testID="easy-today" />}
        <Button label={t('easy.done')} onPress={onClose} testID="easy-done" />
        <Button label={t('easy.undo')} variant="tertiary" icon="undo" onPress={() => void updateUserData({ feelingWellDay: previousWellDay })} testID="easy-undo" />
      </Sheet>
    );
  }

  const readinessText = joined(
    readiness === null || band === null ? null : t('easy.readinessToday', { value: formatNumber(readiness, 0, language), band: t(`readiness.${band}`).toLocaleLowerCase(language) }),
    t('easy.readinessBody'),
  );
  return (
    <Sheet visible onClose={onClose} title={t('easy.title')} subtitle={t('easy.subtitle')} testID="easy-sheet">
      <AppText variant="lead" soft>
        {feeling.daysAgo === 0 ? t('easy.introToday', { what: t(feeling.phraseKey) }) : t('easy.intro', { what: t(feeling.phraseKey), date })}
      </AppText>
      <DayRows today={day.day} last={lastEasyDay(feeling)} />
      <TextCard title={t('easy.readinessTitle')} body={readinessText} testID="easy-readiness" />
      <TextCard title={t('easy.meansTitle')} body={joined(aimText, t('easy.meansBody'))} testID="easy-means" />
      <View style={{ gap: spacing.sm }}>
        <Button label={t('easy.well')} variant="secondary" icon="check" onPress={() => void updateUserData({ feelingWellDay: day.day })} testID="easy-well" />
        <AppText variant="caption" muted style={{ textAlign: 'center' }}>
          {t('easy.wellNote')}
        </AppText>
      </View>
      <AppText variant="caption" muted style={{ textAlign: 'center' }}>
        {t('easy.disclaimer')}
      </AppText>
    </Sheet>
  );
}

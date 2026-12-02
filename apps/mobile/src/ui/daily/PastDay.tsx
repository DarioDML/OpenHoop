import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { formatLongDay } from '@/data/dailyDerived';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { CoachAsk } from '@/ui/CoachAsk';
import { useLayout } from '@/ui/layout';
import { StateCard } from '@/ui/StateCard';
import { radius, spacing, useTheme } from '@/ui/theme';

import { MyDayCard, StressCard, VitalsCard } from './cards';
import { Notices } from './HomeBody';

export function PastDayBanner({ day, onToday }: { day: string; onToday: () => void }): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { compact } = useLayout();
  return (
    <View
      testID="past-day-banner"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        minHeight: 48,
        paddingVertical: spacing.sm,
        paddingLeft: spacing.lg,
        paddingRight: spacing.xs,
        borderRadius: radius.pill,
        backgroundColor: colors.primary,
      }}>
      <AppText variant="bodyStrong" color={colors.primaryOn} testID="past-day-viewing" style={{ flex: 1 }}>
        {t('home.viewing', { day: formatLongDay(day, language) })}
      </AppText>
      <Pressable
        testID="back-today"
        accessibilityRole="link"
        accessibilityLabel={t('daily.backToToday')}
        onPress={onToday}
        hitSlop={6}
        style={{ minHeight: 44, flexShrink: 0, justifyContent: 'center', paddingHorizontal: compact ? spacing.sm : spacing.md }}>
        <AppText variant="name" color={colors.primaryOn}>
          {compact ? t('common.today') : t('daily.backToToday')} →
        </AppText>
      </Pressable>
    </View>
  );
}

export function PastDayBody({ days, index, day }: { days: readonly DayRecord[]; index: number; day: string }): ReactElement {
  const { t, language } = useT();
  const record = days[index];
  const label = formatLongDay(day, language);
  if (record === undefined) return <StateCard icon="calendar" tone="neutral" title={t('daily.noDataTitle')} body={t('daily.noDataBody', { day: label })} testID="past-day-none" />;
  return (
    <>
      <Notices day={record} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
        <VitalsCard days={days} index={index} big />
        <StressCard days={days} index={index} big />
      </View>
      <MyDayCard days={days} index={index} actions={false} />
      <CoachAsk question={t('home.askAboutDay', { day: label })} testID="past-day-ask" />
    </>
  );
}

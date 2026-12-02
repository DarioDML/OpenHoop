import type { DayRecord } from '@openhoop/core';
import { router } from 'expo-router';
import { useMemo, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { joinedNames, standOutView, type StandOutView } from '@/data/standOutView';
import { useT, type TFunction } from '@/i18n/useT';
import { useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Icon } from '@/ui/Icon';
import { radius, spacing, useTheme } from '@/ui/theme';

import { StandOutStrip } from './StandOutParts';

/** What stood out on one day, without the other days: for Today and the brief. */
export function useStandOutView(days: readonly DayRecord[], index: number): StandOutView {
  const { t, language } = useT();
  const units = useUnits();
  const { userData } = useAppData();
  return useMemo(
    () => standOutView({ days, index, journal: userData.journal, questions: userData.journalQuestions }, { t, language, units }, { history: false }),
    [days, index, userData.journal, userData.journalQuestions, t, language, units],
  );
}

/** The one answer in a sentence: the headline and what went which way. */
export function standOutSentence(view: StandOutView): string {
  const headline = /[.!?]$/.test(view.headline) ? view.headline : `${view.headline}.`;
  const rest = view.sub ?? view.body;
  return rest === null ? headline : `${headline} ${rest}`;
}

function waitingLine(view: StandOutView, t: TFunction): string | null {
  if (view.waiting === null || view.waiting.values.length === 0) return null;
  return t('standOut.card.follow', { names: joinedNames(view.waiting.values.map((value) => value.name), t) });
}

/** The second section on Today: what stood out on the day in view, with the strip of values, opening the page. */
export function StandOutCard({ days, index }: { days: readonly DayRecord[]; index: number }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const view = useStandOutView(days, index);
  const day = days[index]?.day ?? null;
  const legend = [view.rows.length === 0 ? null : t('standOut.card.legend'), waitingLine(view, t)].filter((part): part is string => part !== null).join(' ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('standOut.title')}. ${standOutSentence(view)}`}
      onPress={() => router.push(day === null ? '/stood-out' : { pathname: '/stood-out', params: { day } })}
      testID="card-stood-out"
      style={({ pressed }) => ({ backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
        <AppText variant="cardTitle" style={{ flexShrink: 1 }}>
          {t('standOut.title')}
        </AppText>
        <Icon name="chevronRight" size={18} color={colors.textMuted} />
      </View>
      <AppText variant="body" soft testID="card-stood-out-text">
        {standOutSentence(view)}
      </AppText>
      {view.rows.length === 0 ? null : <StandOutStrip view={view} size="small" ring={colors.surface} testID="card-stood-out-strip" />}
      {legend === '' ? null : (
        <AppText variant="label" muted testID="card-stood-out-legend">
          {legend}
        </AppText>
      )}
    </Pressable>
  );
}

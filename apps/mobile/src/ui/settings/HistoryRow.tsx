import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import type { ValueCoverage, WeekCoverage } from '@/data/historyOverview';
import { TERMS, termName } from '@/data/terms';
import { countKey, reasonText } from '@/i18n';
import { useT } from '@/i18n/useT';

import { AppText } from '../AppText';
import { Icon } from '../Icon';
import { spacing, useTheme } from '../theme';

const WEEKS_PER_LINE = 26;
const BLOCK_GAP = 3;

function WeekStrip({ weeks, label, testID }: { weeks: readonly WeekCoverage[]; label: string; testID: string }): ReactElement {
  const { colors } = useTheme();
  const lines = Array.from({ length: Math.ceil(weeks.length / WEEKS_PER_LINE) }, (_, i) => weeks.slice(i * WEEKS_PER_LINE, (i + 1) * WEEKS_PER_LINE));
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} testID={testID} style={{ gap: BLOCK_GAP }}>
      {lines.map((line, row) => (
        <View key={row} style={{ flexDirection: 'row', gap: BLOCK_GAP }}>
          {line.map((week, i) => (
            <View
              key={i}
              testID={`${testID}-week-${row * WEEKS_PER_LINE + i}`}
              style={{
                flex: 1,
                height: 18,
                borderRadius: 3,
                backgroundColor: week.present === 0 ? colors.surfaceAlt : colors.text,
                opacity: week.present === 0 ? 1 : week.present === week.total ? 0.9 : 0.25 + (0.5 * week.present) / week.total,
              }}
            />
          ))}
          {lines.length > 1 ? Array.from({ length: WEEKS_PER_LINE - line.length }, (_, i) => <View key={`pad-${i}`} style={{ flex: 1 }} />) : null}
        </View>
      ))}
    </View>
  );
}

interface Props {
  value: ValueCoverage;
  onWhy: (() => void) | null;
}

export function HistoryRow({ value, onWhy }: Props): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { term, days, total, reason, reasonDays, weeks } = value;
  const nights = TERMS[term].window === 'night' && term !== 'readiness';
  const name = termName(term, t);
  const absent = total - days;

  const count = (n: number): string => t(nights ? countKey(n, 'history.nightOne', 'history.nights') : countKey(n, 'history.dayOne', 'history.days'), { count: n });
  const why = (): string => {
    if (reason === null) return t('history.without', { count: count(absent) });
    const main = t('history.reason', { reason: reasonText(language, reason), count: count(reasonDays) });
    return absent > reasonDays ? `${main} ${t('history.others', { count: count(absent - reasonDays) })}` : main;
  };
  const line = (
    <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
      <Icon name="info" size={16} color={onWhy === null ? colors.textMuted : colors.link} />
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="label" color={colors.textSoft} testID={`history-${term}-reason`}>
          {why()}
        </AppText>
        {onWhy === null ? null : <AppText variant="link">{t('history.why')}</AppText>}
      </View>
    </View>
  );

  return (
    <View style={{ gap: 6, paddingVertical: 14 }} testID={`history-${term}`}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: spacing.md }}>
        <AppText variant="bodyStrong" style={{ flexShrink: 1 }}>
          {name}
        </AppText>
        <AppText variant="bodyStrong" numeric color={colors.textSoft} testID={`history-${term}-count`}>
          {t(nights ? 'history.ofNights' : 'history.ofDays', { present: days, total })}
        </AppText>
      </View>
      <AppText variant="label" muted>
        {t(`history.what.${term}`)}
      </AppText>
      <WeekStrip
        weeks={weeks}
        label={t(countKey(weeks.length, 'history.stripOne', 'history.strip'), { name, count: weeks.length, weeks: weeks.map((week) => t('history.week', { present: week.present, total: week.total })).join(', ') })}
        testID={`history-${term}-strip`}
      />
      {absent === 0 ? null : onWhy === null ? (
        line
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={`${name}. ${why()} ${t('history.why')}`} onPress={onWhy} testID={`history-${term}-why`} style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
          {line}
        </Pressable>
      )}
    </View>
  );
}

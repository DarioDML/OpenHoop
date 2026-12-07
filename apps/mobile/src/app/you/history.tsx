import { useMemo } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { formatLongDay } from '@/data/dailyDerived';
import { historyOverview, type ValueCoverage } from '@/data/historyOverview';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { todayIso } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { Num } from '@/ui/Num';
import { SetAsideIcon } from '@/ui/setAside/SetAsideRow';
import { useSetAsideEntries } from '@/ui/setAside/SetAsideRows';
import { HistoryRow } from '@/ui/settings/HistoryRow';
import { StateCard } from '@/ui/StateCard';
import { radius, spacing, useTheme } from '@/ui/theme';

export default function HistoryScreen() {
  const { days } = useAppData();
  const { t, language } = useT();
  const { colors, dark } = useTheme();
  const explain = useExplain();
  const setAside = useSetAsideEntries().length;
  const today = todayIso(new Date());
  const overview = useMemo(() => historyOverview(days, today), [days, today]);

  if (overview.kind === 'empty') {
    return (
      <SettingsPage title={t('history.title')} testID="history">
        <StateCard icon="calendar" tone="neutral" title={t('empty.title')} body={t('empty.body')} testID="history-empty" />
      </SettingsPage>
    );
  }

  const whyFor = ({ term, completeness, reason, reasonDay }: ValueCoverage): (() => void) | null => {
    if (completeness === 'complete' || reason === null || reasonDay === null) return null;
    const index = days.findIndex((day) => day.day === reasonDay);
    return () => explain.why({ term, index, shown: { value: null, unit: null, reason }, href: index < 0 ? null : undefined });
  };
  const sleep = overview.values.find((value) => value.term === 'asleep');

  return (
    <SettingsPage title={t('history.title')} testID="history">
      <View style={{ gap: spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <Num size={64} testID="history-days">
            {String(overview.recordedDays)}
          </Num>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="cardTitle">{t(countKey(overview.recordedDays, 'history.ofDataOne', 'history.ofData'))}</AppText>
            <AppText variant="label" muted testID="history-since">
              {t('history.since', { day: `${formatLongDay(overview.firstDay, language)} ${overview.firstDay.slice(0, 4)}` })}
            </AppText>
          </View>
        </View>
        {sleep === undefined ? null : (
          <AppText variant="body" color={colors.textSoft} testID="history-sleep">
            {t('history.sleep', { present: sleep.days, total: sleep.total })}
          </AppText>
        )}
      </View>
      <CapHeader title={t('history.complete')} />
      <AppText variant="label" muted>
        {t(dark ? 'history.legend.lighter' : 'history.legend.darker')}
      </AppText>
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg }}>
        {overview.values.map((value, index) => (
          <View key={value.term} style={index < overview.values.length - 1 ? { borderBottomWidth: 1, borderBottomColor: colors.border } : null}>
            <HistoryRow value={value} onWhy={whyFor(value)} />
          </View>
        ))}
      </View>
      {setAside === 0 ? null : (
        <ListGroup>
          <ListRow
            leading={<SetAsideIcon icon="layers" />}
            title={t('set.setAside')}
            subtitle={t(countKey(setAside, 'history.setAsideOne', 'history.setAside'), { count: setAside })}
            href="/you/set-aside"
            testID="history-set-aside"
          />
        </ListGroup>
      )}
      <AppText variant="label" muted>
        {t('history.footnote')}
      </AppText>
    </SettingsPage>
  );
}

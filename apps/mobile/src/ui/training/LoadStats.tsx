import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { formatWeekday, isLoadDay, LOAD_DAY_MIN, periodStats } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { daysOnTarget } from '@/data/loadDerived';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import { useT } from '@/i18n/useT';
import { formatShortDay } from '@/lib/format';
import { displayLoadThreshold, toDisplayLoad, toDisplayLoadOrNull } from '@/lib/loadDisplay';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { MetricTile } from '@/ui/MetricTile';
import { PARITY } from '@/ui/parity';
import { spacing } from '@/ui/theme';

interface Props {
  days: readonly DayRecord[];
  startIndex: number;
  shown: readonly DayRecord[];
}

export function LoadStats({ days, startIndex, shown }: Props): ReactElement {
  const { userData, cycle } = useAppData();
  const targetsHidden = loadTargetsHidden(userData.pregnancyPrefs, cycle);
  const { t, language } = useT();
  const stats = periodStats(shown);
  const total = shown.reduce((sum, d) => sum + (d.load.value === null ? 0 : toDisplayLoad(d.load.value)), 0);
  const onTarget = daysOnTarget(days, startIndex, startIndex + shown.length);
  const loadDays = shown.filter((d) => isLoadDay(d)).length;
  const endIndex = startIndex + shown.length - 1;
  const peakDay = stats.peakLoad?.day;
  const peakIndex = peakDay === undefined ? endIndex : days.findIndex((d) => d.day === peakDay);
  const windowDays = shown.length === 0 ? 0 : Math.round(((shown[shown.length - 1]?.start ?? 0) - (shown[0]?.start ?? 0)) / 86_400) + 1;
  const share = onTarget.measured === 0 ? null : Math.round((onTarget.on / onTarget.measured) * 100);

  return (
    <>
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <MetricTile explain={{ term: 'load', index: endIndex, label: t('loadTrends.avgLoad'), windowDays }} label={t('loadTrends.avgLoad')} value={toDisplayLoadOrNull(stats.load)} level={PARITY.load} reason="no-data" size={40} style={{ flex: 1 }} testID="trend-avg" />
        <MetricTile
          explain={{ term: 'load', index: peakIndex }}
          label={t('loadx.trends.highest')}
          value={toDisplayLoadOrNull(stats.peakLoad?.value ?? null)}
          level={PARITY.load}
          reason="no-data"
          size={40}
          chip={stats.peakLoad ? { label: t('loadTrends.peakChip', { day: formatWeekday(stats.peakLoad.day, language, 'long'), date: formatShortDay(stats.peakLoad.day, language) }), tone: 'neutral' } : null}
          style={{ flex: 1 }}
          testID="trend-peak"
        />
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        {targetsHidden ? (
          <Card style={{ flex: 1, gap: 10 }} testID="trend-ontarget">
            <AppText variant="capSmall" muted>
              {t('loadTrends.onTarget')}
            </AppText>
            <AppText variant="label" muted testID="trend-ontarget-hidden">
              {t('loadTarget.hidden.pill')}
            </AppText>
          </Card>
        ) : (
          <MetricTile
            explain={{ term: 'loadTarget', index: endIndex, label: t('loadTrends.onTarget') }}
            label={t('loadTrends.onTarget')}
            value={onTarget.measured === 0 ? null : onTarget.on}
            format={(on) => `${on}/${onTarget.measured}`}
            level={PARITY.load}
            reason="needs-history"
            size={40}
            chip={share === null ? null : { label: t('loadTrends.onTargetShare', { percent: share }), tone: share >= 50 ? 'positive' : 'neutral' }}
            style={{ flex: 1 }}
            testID="trend-ontarget"
          />
        )}
        <MetricTile explain={{ term: 'load', index: endIndex, label: t('loadTrends.total'), windowDays }} label={t('loadTrends.total')} value={total} level={PARITY.load} size={40} style={{ flex: 1 }} testID="trend-total" />
      </View>
      <AppText variant="label" muted testID="trend-loaddays">
        {t('loadTrends.loadDays', { count: loadDays, total: shown.length })}
      </AppText>
      <AppText variant="caption" muted>
        {t('loadx.trends.loadDayNote', { threshold: displayLoadThreshold(LOAD_DAY_MIN) })}
      </AppText>
      <AppText variant="caption" muted testID="trend-ontarget-note">
        {targetsHidden ? t('loadTarget.hidden.body') : t('loadTrends.onTargetNote')}
      </AppText>
    </>
  );
}

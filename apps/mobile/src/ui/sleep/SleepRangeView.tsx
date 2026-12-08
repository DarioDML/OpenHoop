import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { formatHm } from '@/data/dailyDerived';
import { restorativePercent } from '@/data/extraTrends';
import { RESTORATIVE_TYPICAL, contributorStatus, rangeFlag, sleepTrendStats, type ContributorStatus } from '@/data/sleepDerived';
import { termName } from '@/data/terms';
import { hasPreviousRange, rangeWindow, spanDays, stepDay, type RangeKey, type RangeWindow } from '@/data/viewRange';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import type { ChipTone } from '@/ui/Chip';
import { TrendCard } from '@/ui/daily/charts';
import { MetricTile } from '@/ui/MetricTile';
import { PARITY } from '@/ui/parity';
import { StageTrend } from '@/ui/StageTrend';
import { StateCard } from '@/ui/StateCard';
import { spacing, useTheme } from '@/ui/theme';

import { SleepAsideRows } from '../setAside/SetAsideRows';
import { BedWakeChart } from './BedWakeChart';

export function sliceWindow(days: readonly DayRecord[], window: RangeWindow): DayRecord[] {
  return days.filter((d) => d.day >= window.from && d.day <= window.to);
}

function previousCount(days: readonly DayRecord[], window: RangeWindow, range: RangeKey): number {
  if (!hasPreviousRange(range)) return 0;
  const before = rangeWindow(stepDay(window.to, range, -1), range);
  return sliceWindow(days, before).length;
}

export function SleepRangeView({ days, window, range }: { days: readonly DayRecord[]; window: RangeWindow; range: RangeKey }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const slice = sliceWindow(days, window);
  const last = slice[slice.length - 1];
  if (last === undefined) {
    return <StateCard icon="calendar" tone="neutral" title={t('daily.noDataTitle')} body={t('sleepTrends.noNights')} testID="sleep-range-none" />;
  }

  const index = days.indexOf(last);
  const stats = sleepTrendStats(slice);
  const windowDays = spanDays(slice);
  const tile = { style: { flexBasis: '47%', flexGrow: 1 }, size: 40 } as const;
  const statusChip = (status: ContributorStatus | null): { label: string; tone: ChipTone } | null => {
    if (status === null) return null;
    if (status === 'optimal') return { label: t('sleepTrends.statusOptimal'), tone: 'positive' };
    if (status === 'poor') return { label: t('sleepTrends.statusPoor'), tone: 'warning' };
    return { label: t('sleepTrends.statusSufficient'), tone: 'neutral' };
  };
  const restorativeFlag = stats.restorative === null ? null : rangeFlag(stats.restorative, RESTORATIVE_TYPICAL);
  const restorativeChip =
    stats.restorative === null
      ? null
      : {
          label: t(restorativeFlag === null ? 'sleepTrends.within' : restorativeFlag === 'above' ? 'sleepTrends.above' : 'sleepTrends.below', { low: RESTORATIVE_TYPICAL.low, high: RESTORATIVE_TYPICAL.high }),
          tone: restorativeFlag === null ? ('positive' as const) : ('warning' as const),
        };
  const debtChip = stats.debtS === null ? null : stats.debtS > 0 ? { label: t('sleepTrends.carrying'), tone: 'warning' as const } : { label: t('sleepTrends.noDebt'), tone: 'positive' as const };
  const missing = slice.some((d) => d.sleep.asleepS !== null) ? 'needs-history' : 'no-sleep';

  return (
    <View style={{ gap: spacing.md }} testID="sleep-trends">
      {slice.length < window.days ? (
        <AppText variant="label" muted testID="sleep-range-few">
          {previousCount(days, window, range) > slice.length ? t(countKey(slice.length, 'sleepDay.fewEarlierOne', 'sleepDay.fewEarlier'), { count: slice.length }) : t(countKey(slice.length, 'trends.fewDaysOne', 'trends.fewDays'), { count: slice.length })}
        </AppText>
      ) : null}
      <SleepAsideRows days={slice} />
      <TrendCard testID="score" title={termName('sleepScore', t)} slice={slice} pick={(d) => d.sleep.score.value} decimals={0} minSpan={10} color={colors.metric.sleep} unit="%" />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }} testID="trend-stats">
        <MetricTile
          {...tile}
          testID="stat-consistency"
          explain={{ term: 'consistency', index, label: t('sleepTrends.average'), windowDays }}
          label={termName('consistency', t)}
          value={stats.consistency}
          reason={missing}
          unit="%"
          chip={statusChip(contributorStatus('consistency', stats.consistency))}
          caption={t('sleepTrends.average')}
          level={PARITY.consistency}
        />
        <MetricTile
          {...tile}
          testID="stat-efficiency"
          explain={{ term: 'efficiency', index, label: t('sleepTrends.average'), windowDays }}
          label={termName('efficiency', t)}
          value={stats.efficiency}
          reason="no-sleep"
          unit="%"
          chip={statusChip(contributorStatus('efficiency', stats.efficiency))}
          caption={t('sleepTrends.average')}
          level={PARITY.sleep}
        />
        <MetricTile
          {...tile}
          testID="stat-debt"
          explain={{ term: 'sleepDebt', index, label: t('sleepTrends.latest') }}
          label={termName('sleepDebt', t)}
          value={stats.debtS}
          reason={missing}
          format={formatHm}
          chip={debtChip}
          caption={t('sleepTrends.latest')}
          level={PARITY.sleepNeed}
        />
        <MetricTile
          {...tile}
          testID="stat-restorative"
          explain={{ term: 'restorative', index, label: t('sleepTrends.average'), windowDays }}
          label={termName('restorative', t)}
          value={stats.restorative}
          reason={slice.some((d) => d.sleep.stages?.totals) ? 'missing-signal' : 'no-sleep'}
          unit="%"
          chip={restorativeChip}
          caption={t('sleepTrends.average')}
          level={PARITY.stages}
        />
      </View>

      <BedWakeChart slice={slice} />

      <AppText variant="section" accessibilityRole="header">
        {t('sleepTrends.more')}
      </AppText>
      <TrendCard testID="asleep" title={termName('asleep', t)} slice={slice} pick={(d) => (d.sleep.asleepS === null ? null : d.sleep.asleepS / 3600)} decimals={1} minSpan={2} color={colors.metric.sleep} unit="h" />
      <StageTrend slice={slice} />
      <TrendCard testID="restorative" title={termName('restorative', t)} slice={slice} pick={restorativePercent} decimals={0} minSpan={10} color={colors.metric.sleep} band={RESTORATIVE_TYPICAL} unit="%" />
      <TrendCard testID="consistency" title={termName('consistency', t)} slice={slice} pick={(d) => d.sleep.consistency.value} decimals={0} minSpan={10} color={colors.metric.sleep} unit="%" />
      <TrendCard testID="debt" title={termName('sleepDebt', t)} slice={slice} pick={(d) => (d.sleep.debt.value === null ? null : d.sleep.debt.value / 3600)} decimals={1} minSpan={1} color={colors.metric.sleep} unit="h" />
    </View>
  );
}

import type { ReactElement } from 'react';
import { View } from 'react-native';

import { formatWeekday, isLoadDay, LOAD_DAY_MIN, periodStats } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { addDays, series } from '@/data/derived';
import { daysOnTarget } from '@/data/loadDerived';
import { loadTargetsHidden } from '@/data/pregnancyPrefs';
import type { RangeWindow } from '@/data/viewRange';
import { useT } from '@/i18n/useT';
import { formatNumber, formatShortDay } from '@/lib/format';
import { displayLoadThreshold, formatLoad, LOAD_DISPLAY_MAX, toDisplayLoad, toDisplayLoadOrNull } from '@/lib/loadDisplay';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { ChartLegend, DualLineChart } from '@/ui/DualLineChart';
import { MetricTile } from '@/ui/MetricTile';
import { PARITY } from '@/ui/parity';
import { weekdayShort } from '@/ui/readiness/format';
import { spacing, useTheme } from '@/ui/theme';

function elapsedDays(span: RangeWindow, latest: string): number {
  const end = span.to < latest ? span.to : latest;
  let count = 0;
  for (let day = span.from; day <= end; day = addDays(day, 1)) count++;
  return count;
}

interface Props {
  span: RangeWindow;
}

export function TrendsView({ span }: Props): ReactElement {
  const { days, userData, cycle } = useAppData();
  const targetsHidden = loadTargetsHidden(userData.pregnancyPrefs, cycle);
  const { t, language } = useT();
  const { colors } = useTheme();
  const from = days.findIndex((d) => d.day >= span.from);
  const startIndex = from === -1 ? days.length : from;
  const shown = days.slice(startIndex).filter((d) => d.day <= span.to);
  const latest = days[days.length - 1]?.day ?? span.to;
  const expected = elapsedDays(span, latest);

  if (shown.length === 0) {
    return (
      <Card testID="trends-empty">
        <AppText variant="body" muted>
          {t('training.trends.empty')}
        </AppText>
      </Card>
    );
  }

  const stats = periodStats(shown);
  const fmt = (v: number, d = 1): string => formatNumber(v, d, language);
  const total = shown.reduce((sum, d) => sum + (d.load.value === null ? 0 : toDisplayLoad(d.load.value)), 0);
  const onTarget = daysOnTarget(days, startIndex, startIndex + shown.length);
  const loadDays = shown.filter((d) => isLoadDay(d)).length;
  const labels = shown.map((d) => (shown.length <= 7 ? weekdayShort(d.day, language) : formatShortDay(d.day, language)));
  const loadSeries = series(shown, 'load').map(toDisplayLoadOrNull);
  const readinessSeries = series(shown, 'readiness');
  const share = onTarget.measured === 0 ? null : Math.round((onTarget.on / onTarget.measured) * 100);

  return (
    <>
      <AppText variant="capLarge" testID="trends-title">
        {t('loadx.trends.title')}
      </AppText>
      {shown.length < expected ? (
        <AppText variant="label" muted testID="trends-few">
          {t('trends.fewDays', { count: shown.length })}
        </AppText>
      ) : null}
      <Card testID="trend-chart-card" style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
          <AppText variant="cap" muted style={{ flexShrink: 1 }}>
            {t('loadTrends.chartTitle')}
          </AppText>
          <AppText variant="label" muted testID="trend-chart-avg">
            {stats.load === null ? t('trends.noValues') : t('loadTrends.avgShort', { value: formatLoad(stats.load, language) })}
          </AppText>
        </View>
        <DualLineChart
          testID="trend-chart"
          accessibilityLabel={t('loadTrends.chartA11y', { count: shown.length })}
          primary={{ data: loadSeries, max: LOAD_DISPLAY_MAX, color: colors.metric.loadBright, dots: true }}
          secondary={{ data: readinessSeries, max: 100, color: colors.metric.readinessMid }}
          labels={labels}
        />
      </Card>
      <ChartLegend
        testID="trend-legend"
        items={[
          { label: t('loadTrends.legendLoad'), color: colors.metric.loadBright, series: loadSeries },
          {
            series: readinessSeries,
            label: stats.readiness === null ? t('loadTrends.legendReadiness') : t('loadTrends.legendReadinessAvg', { value: fmt(stats.readiness, 0) }),
            color: colors.metric.readinessMid,
          },
        ]}
      />
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <MetricTile label={t('loadTrends.avgLoad')} value={toDisplayLoadOrNull(stats.load)} level={PARITY.load} reason="no-data" size={40} style={{ flex: 1 }} testID="trend-avg" />
        <MetricTile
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
        <MetricTile label={t('loadTrends.total')} value={total} level={PARITY.load} size={40} style={{ flex: 1 }} testID="trend-total" />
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

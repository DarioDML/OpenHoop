import type { ReactElement } from 'react';
import { View } from 'react-native';

import { periodStats } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { addDays, series } from '@/data/derived';
import type { RangeWindow } from '@/data/viewRange';
import { useT } from '@/i18n/useT';
import { formatNumber, formatShortDay } from '@/lib/format';
import { formatLoad, LOAD_DISPLAY_MAX, toDisplayLoadOrNull } from '@/lib/loadDisplay';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { ChartLegend, DualLineChart } from '@/ui/DualLineChart';
import { HoldHint } from '@/ui/HoldHint';
import { weekdayShort } from '@/ui/readiness/format';
import { spacing, useTheme } from '@/ui/theme';

import { IntensityTrend } from './IntensityTrend';
import { LoadStats } from './LoadStats';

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
  const { days } = useAppData();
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
  const labels = shown.map((d) => (shown.length <= 7 ? weekdayShort(d.day, language) : formatShortDay(d.day, language)));
  const loadSeries = series(shown, 'load').map(toDisplayLoadOrNull);
  const readinessSeries = series(shown, 'readiness');
  const scrubLabel = (index: number): string => {
    const day = shown[index];
    const load = loadSeries[index] ?? null;
    const readiness = readinessSeries[index] ?? null;
    return t('loadTrends.scrub', {
      day: day ? formatShortDay(day.day, language) : '',
      load: load === null ? '–' : fmt(load, 0),
      readiness: readiness === null ? '–' : fmt(readiness, 0),
    });
  };

  return (
    <>
      <AppText variant="section" testID="trends-title">
        {t('loadx.trends.title')}
      </AppText>
      <HoldHint testID="trends-hold-hint" />
      {shown.length < expected ? (
        <AppText variant="label" muted testID="trends-few">
          {t('trends.fewDays', { count: shown.length })}
        </AppText>
      ) : null}
      <Card testID="trend-chart-card" style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
          <AppText variant="cardTitle" style={{ flexShrink: 1 }}>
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
          scrubLabel={scrubLabel}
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
      <IntensityTrend shown={shown} />
      <LoadStats days={days} startIndex={startIndex} shown={shown} />
    </>
  );
}

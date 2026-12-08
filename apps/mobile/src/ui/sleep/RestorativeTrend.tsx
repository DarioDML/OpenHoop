import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { weekStart } from '@/data/derived';
import { WEEK_BUCKETS_FROM_DAYS, restorativeSeries, weeklyMeans, weeksOutside, type WeekPoint } from '@/data/extraTrends';
import { RESTORATIVE_TYPICAL } from '@/data/sleepDerived';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatNumber, formatShortDay } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { ChartLegend } from '@/ui/DualLineChart';
import { LineChart } from '@/ui/LineChart';
import { spacing, useTheme } from '@/ui/theme';

export function RestorativeTrend({ slice }: { slice: readonly DayRecord[] }): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const weekly = slice.length >= WEEK_BUCKETS_FROM_DAYS;
  const values = restorativeSeries(slice);
  const points: WeekPoint[] = weekly ? weeklyMeans(slice.map((d) => d.day), values, weekStart) : slice.map((d, i) => ({ key: d.day, value: values[i] ?? null }));
  const data = points.map((p) => (p.value === null ? null : Math.round(p.value)));
  const latest = [...data].reverse().find((v): v is number => v !== null) ?? null;
  const pct = (v: number): string => `${formatNumber(v, 0, language)}%`;
  const typical = { low: RESTORATIVE_TYPICAL.low, high: RESTORATIVE_TYPICAL.high };
  const counts = weeksOutside(points, typical);
  const filled = counts.inside + counts.outside;
  const color = colors.metric.sleep;
  const first = points[0];
  const last = points[points.length - 1];
  const scrubLabel = (i: number): string => {
    const point = points[i];
    const value = data[i] ?? null;
    const day = point ? formatShortDay(point.key, language) : '';
    const when = weekly ? t('restorativeTrend.weekOf', { day }) : day;
    return value === null ? t('trends.scrubNone', { day: when }) : t('trends.scrubValue', { day: when, value: pct(value) });
  };

  return (
    <Card style={{ gap: spacing.md }} testID="card-restorative">
      <AppText variant="title">{t('restorativeTrend.title')}</AppText>
      <View testID="restorative-headline">
        <AppText variant="h2" numeric color={color}>
          {latest === null ? '–' : pct(latest)}
        </AppText>
        <AppText variant="label" muted>
          {t(weekly ? 'restorativeTrend.latestWeek' : 'restorativeTrend.latestNight', { low: typical.low, high: typical.high })}
        </AppText>
      </View>
      <AppText variant="body" muted>
        {t(weekly ? 'restorativeTrend.explainWeek' : 'restorativeTrend.explainNight')}
      </AppText>
      <LineChart
        testID="chart-restorative"
        data={data}
        minSpan={10}
        color={color}
        band={typical}
        formatTick={(v) => pct(v)}
        emptyLabel={t('trends.noValues')}
        startLabel={first ? formatShortDay(first.key, language) : undefined}
        endLabel={last ? formatShortDay(last.key, language) : undefined}
        scrubLabel={scrubLabel}
      />
      <ChartLegend
        testID="restorative-legend"
        items={[
          { label: t('restorativeTrend.legendShare'), color, series: data },
          { label: t('restorativeTrend.legendTypical'), color: colors.surfaceAlt },
        ]}
      />
      {weekly && filled > 1 ? (
        <AppText variant="body" soft testID="restorative-takeaway">
          {t(countKey(counts.inside, 'restorativeTrend.insideOne', 'restorativeTrend.inside'), { count: counts.inside, total: filled })}
        </AppText>
      ) : null}
    </Card>
  );
}

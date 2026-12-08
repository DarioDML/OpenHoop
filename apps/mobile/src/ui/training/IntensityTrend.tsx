import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { formatHm } from '@/data/dailyDerived';
import { MONTH_BUCKETS_FROM_DAYS, hardShareTrend, intensityBuckets, intensitySeries, intensityTotals, type IntensityBucket } from '@/data/extraTrends';
import type { Language } from '@/data/types';
import { useT } from '@/i18n/useT';
import { formatNumber, formatShortDay } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { ChartLegend } from '@/ui/DualLineChart';
import { PairBarChart } from '@/ui/PairBarChart';
import { spacing, useTheme } from '@/ui/theme';

const MIN_SCALE_MIN = 30;

function monthName(key: string, language: Language, month: 'short' | 'long'): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1)).toLocaleDateString(language === 'nl' ? 'nl-NL' : 'en-GB', { month, timeZone: 'UTC' });
}

function bucketLabel(bucket: IntensityBucket, byMonth: boolean, language: Language, month: 'short' | 'long'): string {
  return byMonth ? monthName(bucket.key, language, month) : formatShortDay(bucket.key, language);
}

export function IntensityTrend({ shown }: { shown: readonly DayRecord[] }): ReactElement | null {
  const { t, language } = useT();
  const { colors } = useTheme();
  const points = intensitySeries(shown);
  const totals = intensityTotals(points);
  if (totals.days === 0) return null;
  const byMonth = shown.length >= MONTH_BUCKETS_FROM_DAYS;
  const buckets = intensityBuckets(points, byMonth);
  const total = totals.aerobicMin + totals.highMin;
  const easyPct = total > 0 ? Math.round((totals.aerobicMin / total) * 100) : null;
  const hardPct = easyPct === null ? null : 100 - easyPct;
  const trend = hardShareTrend(buckets);
  const easyColor = colors.zones[1];
  const hardColor = colors.zones[3];
  const hours = byMonth;
  const tick = (minutes: number): string => (hours ? t('intensityTrend.hours', { value: formatNumber(minutes / 60, 0, language) }) : t('intensityTrend.minutes', { value: formatNumber(minutes, 0, language) }));
  const amount = (minutes: number | null): string => (minutes === null ? '–' : hours ? formatHm(minutes * 60) : formatNumber(minutes, 0, language));
  const takeaway = easyPct === null || trend === null ? null : t(`intensityTrend.takeaway.${easyPct >= 50 ? 'easy' : 'hard'}.${trend}`);

  return (
    <Card testID="intensity-card" style={{ gap: spacing.md }}>
      <AppText variant="title">{t('intensityTrend.title')}</AppText>
      {easyPct === null || hardPct === null ? (
        <AppText variant="label" muted testID="intensity-share">
          {t('intensityTrend.noZoneTime')}
        </AppText>
      ) : (
        <View style={{ flexDirection: 'row', gap: spacing.xl }} testID="intensity-share">
          <View>
            <AppText variant="h2" numeric color={easyColor}>
              {`${easyPct}%`}
            </AppText>
            <AppText variant="label" muted>
              {t('intensityTrend.easyZones')}
            </AppText>
          </View>
          <View>
            <AppText variant="h2" numeric color={hardColor}>
              {`${hardPct}%`}
            </AppText>
            <AppText variant="label" muted>
              {t('intensityTrend.hardZones')}
            </AppText>
          </View>
        </View>
      )}
      <AppText variant="body" muted>
        {t(byMonth ? 'intensityTrend.explainMonth' : 'intensityTrend.explainDay')}
      </AppText>
      <PairBarChart
        testID="intensity-chart"
        mode="stack"
        accessibilityLabel={t('intensityTrend.a11y', { count: shown.length, aerobic: formatHm(totals.aerobicMin * 60), high: formatHm(totals.highMin * 60) })}
        bars={buckets.map((b) => ({ a: b.aerobicMin, b: b.highMin }))}
        colors={{ a: easyColor, b: hardColor }}
        names={{ a: t('intensityTrend.easyShort'), b: t('intensityTrend.hardShort') }}
        max={MIN_SCALE_MIN}
        formatTick={tick}
        labels={buckets.map((b) => bucketLabel(b, byMonth, language, 'short'))}
        tooltip={(i) => {
          const bucket = buckets[i];
          return {
            title: bucket === undefined ? '' : bucketLabel(bucket, byMonth, language, 'long'),
            a: amount(bucket?.aerobicMin ?? null),
            b: amount(bucket?.highMin ?? null),
          };
        }}
      />
      <ChartLegend
        testID="intensity-legend"
        items={[
          { label: t('intensityTrend.legendEasy'), color: easyColor, series: buckets.map((b) => b.aerobicMin) },
          { label: t('intensityTrend.legendHard'), color: hardColor, series: buckets.map((b) => b.highMin) },
        ]}
      />
      {takeaway === null ? null : (
        <AppText variant="body" soft testID="intensity-takeaway">
          {takeaway}
        </AppText>
      )}
    </Card>
  );
}

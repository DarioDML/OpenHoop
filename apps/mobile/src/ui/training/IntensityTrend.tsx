import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { intensitySeries, intensityTotals } from '@/data/extraTrends';
import { useT } from '@/i18n/useT';
import { formatNumber, formatShortDay } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { ChartLegend, DualLineChart, type DualSeriesKey } from '@/ui/DualLineChart';
import { spacing, useTheme } from '@/ui/theme';

const MIN_SCALE_MIN = 30;

export function IntensityTrend({ shown, labels }: { shown: readonly DayRecord[]; labels: readonly string[] }): ReactElement | null {
  const { t, language } = useT();
  const { colors } = useTheme();
  const points = intensitySeries(shown);
  const totals = intensityTotals(points);
  if (totals.days === 0) return null;
  const aerobic = points.map((p) => p.aerobicMin);
  const high = points.map((p) => p.highMin);
  const max = Math.max(MIN_SCALE_MIN, ...aerobic.map((v) => v ?? 0), ...high.map((v) => v ?? 0));
  const minutes = (v: number): string => formatNumber(v, 0, language);
  const aerobicColor = colors.zones[1];
  const highColor = colors.zones[3];
  const scrubLabel = (index: number, series: DualSeriesKey): string => {
    const point = points[index];
    const day = point ? formatShortDay(point.day, language) : '';
    const value = series === 'primary' ? (point?.aerobicMin ?? null) : (point?.highMin ?? null);
    const name = t(series === 'primary' ? 'intensityTrend.aerobicShort' : 'intensityTrend.highShort');
    return value === null ? t('intensityTrend.scrubNone', { day, name }) : t('intensityTrend.scrub', { day, name, value: minutes(value) });
  };

  return (
    <Card testID="intensity-card" style={{ gap: spacing.md }}>
      <View style={{ gap: 2 }}>
        <AppText variant="cardTitle">{t('intensityTrend.title')}</AppText>
        <AppText variant="label" muted testID="intensity-share">
          {totals.highShare === null ? t('intensityTrend.noZoneTime') : t('intensityTrend.share', { percent: Math.round(totals.highShare) })}
        </AppText>
      </View>
      <DualLineChart
        testID="intensity-chart"
        accessibilityLabel={t('intensityTrend.a11y', { count: shown.length, aerobic: minutes(totals.aerobicMin), high: minutes(totals.highMin) })}
        primary={{ data: aerobic, max, color: aerobicColor, dots: true }}
        secondary={{ data: high, max, color: highColor, dots: true }}
        labels={labels}
        scrubLabel={scrubLabel}
      />
      <ChartLegend
        testID="intensity-legend"
        items={[
          { label: t('intensityTrend.legendAerobic', { value: minutes(totals.aerobicMin) }), color: aerobicColor, series: aerobic },
          { label: t('intensityTrend.legendHigh', { value: minutes(totals.highMin) }), color: highColor, series: high },
        ]}
      />
      <AppText variant="caption" muted>
        {t('intensityTrend.note')}
      </AppText>
    </Card>
  );
}

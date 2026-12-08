import type { DayRecord } from '@openhoop/core';
import { View } from 'react-native';

import { mean } from '@/data/derived';
import { useT } from '@/i18n/useT';
import { formatNumber, formatShortDay } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { LineChart } from '@/ui/LineChart';
import { spacing } from '@/ui/theme';

interface TrendCardProps {
  title: string;
  slice: readonly DayRecord[];
  pick: (day: DayRecord) => number | null;
  decimals: number;
  minSpan: number;
  color?: string;
  band?: { low: number; high: number } | null;
  unit?: string;
  testID: string;
  height?: number;
}

export function TrendCard({ title, slice, pick, decimals, minSpan, color, band = null, unit, testID, height }: TrendCardProps) {
  const { t, language } = useT();
  const values = slice.map(pick);
  const withUnit = (v: number): string => `${formatNumber(v, decimals, language)}${unit ? (unit === '%' ? '%' : ` ${unit}`) : ''}`;
  const scrubLabel = (i: number): string => {
    const day = slice[i];
    const value = values[i] ?? null;
    const date = day ? formatShortDay(day.day, language) : '';
    return value === null ? t('trends.scrubNone', { day: date }) : t('trends.scrubValue', { day: date, value: withUnit(value) });
  };
  const average = mean(values);
  const first = slice[0];
  const last = slice[slice.length - 1];
  return (
    <Card style={{ gap: spacing.md }} testID={`card-${testID}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
          <AppText variant="bodyStrong" style={{ flexShrink: 1 }}>
            {title}
          </AppText>
        </View>
        {average !== null ? (
          <AppText variant="label" muted numeric testID={`avg-${testID}`}>
            {t('trends.average', { value: withUnit(average) })}
          </AppText>
        ) : null}
      </View>
      <LineChart
        testID={`chart-${testID}`}
        data={values}
        height={height}
        minSpan={minSpan}
        color={color}
        band={band}
        formatTick={(v) => formatNumber(v, decimals, language)}
        emptyLabel={t('trends.noValues')}
        startLabel={first ? formatShortDay(first.day, language) : undefined}
        endLabel={last ? formatShortDay(last.day, language) : undefined}
        scrubLabel={scrubLabel}
      />
    </Card>
  );
}

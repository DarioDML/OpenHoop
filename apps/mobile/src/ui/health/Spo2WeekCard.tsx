import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';

import { addDays } from '@/data/derived';
import { SPO2_WEEK_CHART_DAYS, SPO2_WEEK_MIN_NIGHTS, SPO2_WEEK_NIGHTS, spo2Week } from '@/data/spo2Week';
import { useT } from '@/i18n/useT';
import { formatNumber, formatShortDay } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { LineChart } from '@/ui/LineChart';
import { Num } from '@/ui/Num';
import { spacing, useTheme } from '@/ui/theme';

const SPO2_CLAMP = { max: 100 } as const;

export function Spo2WeekCard({ days, index, testID }: { days: readonly DayRecord[]; index: number; testID: string }): ReactElement | null {
  const { t, language } = useT();
  const { colors } = useTheme();
  const week = spo2Week(days, index);
  const day = days[index]?.day;
  if (week === null || day === undefined) return null;
  const hasLine = week.chart.some((v) => v !== null);
  return (
    <Card testID={testID} style={{ gap: spacing.md }}>
      <AppText variant="cardTitle">{t('spo2Week.title', { nights: SPO2_WEEK_NIGHTS })}</AppText>
      {week.mean === null ? (
        <AppText variant="body" muted testID={`${testID}-none`}>
          {t('spo2Week.none', { min: SPO2_WEEK_MIN_NIGHTS, nights: SPO2_WEEK_NIGHTS, have: week.nights })}
        </AppText>
      ) : (
        <Num size={44} unit={t('unit.percent')} unitSize={20} unitColor={colors.textMuted} testID={`${testID}-value`}>
          {formatNumber(week.mean, 1, language)}
        </Num>
      )}
      {hasLine ? (
        <LineChart
          testID={`${testID}-chart`}
          data={week.chart}
          color={colors.text}
          minSpan={3}
          clamp={SPO2_CLAMP}
          formatTick={(v) => formatNumber(v, 1, language)}
          emptyLabel={t('trends.noValues')}
          startLabel={formatShortDay(addDays(day, 1 - SPO2_WEEK_CHART_DAYS), language)}
          endLabel={formatShortDay(day, language)}
        />
      ) : null}
      <AppText variant="label" muted testID={`${testID}-note`}>
        {t('spo2Week.note')}
      </AppText>
    </Card>
  );
}

import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { formatWeekday } from '@/data/activityDerived';
import { readinessBandCounts } from '@/data/dailyDerived';
import { addDays, baselineAt, mean, visibleReadiness } from '@/data/derived';
import { lowestReadinessDay, readinessBars, READINESS_HIGH, type LowestDay, type ReadinessBar } from '@/data/readinessDerived';
import { termName } from '@/data/terms';
import type { Language } from '@/data/types';
import type { RangeKey, RangeWindow } from '@/data/viewRange';
import { countKey } from '@/i18n';
import { useT, type TFunction } from '@/i18n/useT';
import { formatNumber, formatShortDay } from '@/lib/format';
import { scaleLoadDifference, toDisplayLoadOrNull } from '@/lib/loadDisplay';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { CoachAsk } from '@/ui/CoachAsk';
import { TrendCard } from '@/ui/daily/charts';
import { PARITY } from '@/ui/parity';
import { BandSplit } from '@/ui/readiness/BandSplit';
import { monthShort, weekdayShort } from '@/ui/readiness/format';
import { StateCard } from '@/ui/StateCard';
import { readinessColor, spacing, useTheme } from '@/ui/theme';
import { ValueBars } from '@/ui/ValueBars';

type BarRange = Exclude<RangeKey, 'day'>;

function barLabel(bar: ReadinessBar, language: Language): string {
  if (bar.kind === 'day') return weekdayShort(bar.start, language);
  if (bar.kind === 'week') return formatShortDay(bar.start, language);
  return monthShort(bar.start, language);
}

function coachQuestion(t: TFunction, language: Language, range: BarRange, lowest: LowestDay | null): string {
  if (lowest === null) return t('readinessTrends.ask.none');
  if (lowest.value >= READINESS_HIGH) return t('readinessTrends.ask.high');
  const weekday = formatWeekday(lowest.day, language, 'long');
  const day = range === 'week' ? weekday : `${weekday} ${formatShortDay(lowest.day, language)}`;
  return t('readinessTrends.ask.low', { day });
}

function daysBetween(from: string, to: string): number {
  let count = 0;
  for (let day = from; day <= to; day = addDays(day, 1)) count += 1;
  return count;
}

interface Props {
  days: readonly DayRecord[];
  window: RangeWindow;
  range: BarRange;
}

export function ReadinessRangeView({ days, window, range }: Props): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const slice = days.filter((d) => d.day >= window.from && d.day <= window.to);
  const last = slice[slice.length - 1];
  if (last === undefined) {
    return <StateCard icon="calendar" tone="neutral" title={t('daily.noDataTitle')} body={t('empty.body')} testID="readiness-range-none" />;
  }

  const index = days.indexOf(last);
  const latest = days[days.length - 1]?.day ?? window.to;
  const expected = daysBetween(window.from, window.to < latest ? window.to : latest);
  const values = slice.map((d) => visibleReadiness(d).value);
  const counts = readinessBandCounts(values);
  const average = mean(values);
  const bars = readinessBars(slice, range === 'week' ? '1W' : range === 'month' ? '1M' : '6M');
  const hrvBand = baselineAt(days, index, 'hrv');
  const question = coachQuestion(t, language, range, lowestReadinessDay(slice));

  return (
    <View style={{ gap: spacing.md }} testID="readiness-range">
      {slice.length < expected ? (
        <AppText variant="label" muted testID="readiness-range-few">
          {t(countKey(slice.length, 'trends.fewDaysOne', 'trends.fewDays'), { count: slice.length })}
        </AppText>
      ) : null}

      <Card testID="card-readiness-bars" style={{ gap: spacing.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <AppText variant="cardTitle" accessibilityRole="header">
            {termName('readiness', t)}
          </AppText>
          {average === null ? null : (
            <AppText variant="label" muted testID="avg-readiness">
              {t('readinessTrends.avg', { value: formatNumber(average, 0, language) })}
            </AppText>
          )}
        </View>
        <ValueBars
          testID="chart-readiness"
          max={100}
          height={96}
          barWidth={bars.length > 7 ? 14 : 22}
          highlight={bars.length - 1}
          bars={bars.map((bar) => ({
            key: bar.key,
            value: bar.value,
            display: bar.value === null ? undefined : formatNumber(bar.value, 0, language),
            label: barLabel(bar, language),
            color: readinessColor(colors, bar.value),
          }))}
        />
        {range === 'week' ? null : (
          <AppText variant="caption" muted>
            {t(range === 'month' ? 'readinessTrends.per.week' : 'readinessTrends.per.month')}
          </AppText>
        )}
      </Card>

      <Card testID="card-band-counts" style={{ gap: spacing.md }}>
        <AppText variant="cardTitle" accessibilityRole="header">
          {t('readinessTrends.lastDays', { days: slice.length })}
        </AppText>
        <BandSplit high={counts.high} medium={counts.medium} low={counts.low} testID="band-split" />
      </Card>

      <TrendCard
        testID="hrv"
        title={t('readinessTrends.hrvTitle')}
        slice={slice}
        pick={(d) => d.hrv.value}
        decimals={0}
        minSpan={10}
        level={PARITY.hrv}
        color={colors.text}
        band={hrvBand}
        unit={t('unit.ms')}
      />
      <TrendCard testID="rhr" title={termName('restingHr', t)} slice={slice} pick={(d) => d.restingHr.value} decimals={0} minSpan={6} level={PARITY.restingHr} unit={t('unit.bpm')} />
      <TrendCard testID="load" title={termName('load', t)} slice={slice} pick={(d) => toDisplayLoadOrNull(d.load.value)} decimals={0} minSpan={scaleLoadDifference(4)} level={PARITY.load} color={colors.metric.loadBright} />
      <TrendCard testID="sleep" title={termName('sleepScore', t)} slice={slice} pick={(d) => d.sleep.score.value} decimals={0} minSpan={10} level={PARITY.sleepScore} color={colors.metric.sleep} unit="%" />
      {hrvBand ? (
        <AppText variant="caption" muted>
          {t('readinessx.bandNote')}
        </AppText>
      ) : null}

      <CoachAsk question={question} testID="trends-coach" />
    </View>
  );
}

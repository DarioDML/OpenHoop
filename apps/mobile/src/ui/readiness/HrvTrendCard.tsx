import type { DayRecord } from '@openhoop/core';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { formatLongDay } from '@/data/dailyDerived';
import { addDays } from '@/data/derived';
import { HRV_TREND_CHART_DAYS, hrvTrendView, type HrvTrendView } from '@/data/recoveryFlags';
import type { Language } from '@/data/types';
import { useT, type TFunction } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { dayMonth } from '@/ui/calculation/previewText';
import { Card } from '@/ui/Card';
import type { ExplainFacts, ExplainTarget } from '@/ui/explain/ExplainProvider';
import { MetricName } from '@/ui/explain/MetricName';
import { Icon } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { radius, spacing, useTheme } from '@/ui/theme';

import { weekdayShort } from './format';
import { TrendBandChart } from './TrendBandChart';

interface Props {
  days: readonly DayRecord[];
  index: number;
  testID: string;
}

const WEEKS_FROM_DAYS = 14;
const MIN_NIGHTS = 3;

function ms(value: number, language: Language): string {
  return formatNumber(value, 0, language);
}

function duration(t: TFunction, days: number): string {
  if (days >= WEEKS_FROM_DAYS) return t('hrvTrendCard.duration.weeks', { count: Math.floor(days / 7) });
  return days === 1 ? t('hrvTrendCard.duration.dayOne') : t('hrvTrendCard.duration.days', { count: days });
}

function weekSpan(day: string, language: Language): { from: string; to: string } {
  const start = addDays(day, -6);
  const to = dayMonth(day, language);
  const from = start.slice(0, 7) === day.slice(0, 7) ? String(Number(start.slice(8, 10))) : dayMonth(start, language);
  return { from, to };
}

function factsOf(t: TFunction, language: Language, view: HrvTrendView, day: string, current: boolean): ExplainFacts | undefined {
  if (view.kind === 'none') return undefined;
  const span = weekSpan(day, language);
  const weekRow = (meanMs: number | null, nights: number) =>
    meanMs === null || nights < MIN_NIGHTS
      ? { label: t('hrvTrendSheet.week'), value: t('hrvTrendSheet.noWeek'), caption: t('hrvTrendSheet.noWeekSub', { count: nights }) }
      : { label: t('hrvTrendSheet.week'), value: `${ms(meanMs, language)} ${t('unit.ms')}`, caption: t('hrvTrendSheet.weekSub', span) };
  const normalRow = (lowMs: number, highMs: number) => ({
    label: t('hrvTrendSheet.normal'),
    value: `${ms(lowMs, language)}–${ms(highMs, language)} ${t('unit.ms')}`,
    caption: t('hrvTrendSheet.normalSub'),
  });
  if (view.kind === 'status') return { heading: null, layout: 'stacked', rows: [weekRow(view.meanMs, MIN_NIGHTS), normalRow(view.lowMs, view.highMs)] };
  if (view.kind === 'needs') {
    const rows = [weekRow(null, view.recorded)];
    if (view.lowMs !== null && view.highMs !== null) rows.push(normalRow(view.lowMs, view.highMs));
    return { heading: null, layout: 'stacked', rows };
  }
  const building = {
    label: t('hrvTrendSheet.normal'),
    value: t('hrvTrendSheet.building'),
    caption: current
      ? t('hrvTrendSheet.buildingSub', { have: view.have, need: view.need, date: formatLongDay(addDays(day, view.more), language) })
      : t('hrvTrendSheet.buildingSubPast', { have: view.have, need: view.need }),
  };
  return { heading: null, layout: 'stacked', rows: [weekRow(view.meanMs, view.nights), building] };
}

function NextRow({ title, body, testID }: { title: string; body: string; testID: string }): ReactElement {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start', paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="calendar" size={20} color={colors.textMuted} />
      </View>
      <View style={{ flex: 1, gap: 4 }} testID={testID}>
        <AppText variant="bodyStrong">{title}</AppText>
        <AppText variant="label" muted>
          {body}
        </AppText>
      </View>
    </View>
  );
}

export function HrvTrendCard({ days, index, testID }: Props): ReactElement | null {
  const { t, language } = useT();
  const { colors } = useTheme();
  const view = hrvTrendView(days, index);
  const day = days[index]?.day;
  if (view.kind === 'none' || day === undefined) return null;
  const current = index === days.length - 1;
  const target: ExplainTarget = { term: 'hrvTrend', index, shown: null, facts: factsOf(t, language, view, day, current) };
  const status = (text: string) => (
    <AppText variant="title" testID={`${testID}-status`}>
      {text}
    </AppText>
  );
  const value = (meanMs: number) => (
    <Num size={44} unit={t('unit.ms')} unitSize={20} unitColor={colors.textMuted} testID={`${testID}-value`}>
      {ms(meanMs, language)}
    </Num>
  );
  const sub = (text: string) => (
    <AppText variant="label" soft testID={`${testID}-sub`}>
      {text}
    </AppText>
  );
  const chart = view.kind === 'status' || view.kind === 'building' ? view.chart : null;
  const start = addDays(day, -(HRV_TREND_CHART_DAYS - 1));

  return (
    <Card testID={testID} style={{ gap: spacing.md }}>
      <View style={{ alignSelf: 'flex-start' }}>
        <MetricName target={target} label={t('hrvTrendCard.title')} variant="cardTitle" testID={`${testID}-name`} />
      </View>
      {view.kind === 'status' ? (
        <View style={{ gap: 10, marginTop: -4 }}>
          {status(t(`hrvTrendCard.status.${view.status}`))}
          {value(view.meanMs)}
          {sub(`${t('hrvTrendCard.range', { low: ms(view.lowMs, language), high: ms(view.highMs, language) })} ${t(`hrvTrendCard.held.${view.status}`, { duration: duration(t, view.streakDays) })}`)}
        </View>
      ) : null}
      {view.kind === 'building' ? (
        <View style={{ gap: 10, marginTop: -4 }}>
          {status(t('hrvTrendCard.building.title'))}
          {view.meanMs === null ? null : value(view.meanMs)}
          {sub(`${view.meanMs === null ? '' : `${t('hrvTrendCard.building.average')} `}${t('hrvTrendCard.building.need', { need: view.need, have: view.have })}`)}
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t('hrvTrendCard.building.progress', { have: view.have, need: view.need })}
            testID={`${testID}-progress`}
            style={{ height: 8, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, flexDirection: 'row' }}>
            <View style={{ width: `${Math.round((100 * view.have) / view.need)}%`, borderRadius: radius.pill, backgroundColor: colors.info }} />
          </View>
        </View>
      ) : null}
      {view.kind === 'needs' ? (
        <View style={{ gap: spacing.md, marginTop: -4 }}>
          {status(view.more === 1 ? t('hrvTrendCard.needs.titleOne') : t('hrvTrendCard.needs.title', { count: view.more }))}
          {sub(
            `${t('hrvTrendCard.needs.body', { count: view.recorded })} ${t(view.offWrist ? 'hrvTrendCard.needs.offWrist' : 'hrvTrendCard.needs.noReading', { count: 7 - view.recorded })}`,
          )}
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={t('hrvTrendCard.needs.week', { count: view.recorded })}
            testID={`${testID}-week`}
            style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
            {view.week.map((night) => (
              <View key={night.day} testID={`${testID}-night-${night.day}`} style={{ flex: 1, alignItems: 'center', gap: spacing.sm }}>
                <View
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: radius.pill,
                    backgroundColor: night.recorded ? colors.text : 'transparent',
                    borderWidth: night.recorded ? 0 : 1.5,
                    borderColor: colors.textFaint,
                  }}
                />
                <AppText variant="caption" muted={!night.recorded} soft={night.recorded}>
                  {weekdayShort(night.day, language)}
                </AppText>
              </View>
            ))}
          </View>
          {current ? (
            <NextRow
              testID={`${testID}-next`}
              title={view.more === 1 ? t('hrvTrendCard.needs.tomorrow') : t('hrvTrendCard.needs.on', { date: formatLongDay(addDays(day, view.more), language) })}
              body={view.more === 1 ? t('hrvTrendCard.needs.tomorrowBody') : t('hrvTrendCard.needs.onBody')}
            />
          ) : null}
        </View>
      ) : null}
      {chart === null ? null : (
        <View style={{ gap: spacing.sm }}>
          <TrendBandChart points={chart} showBand={view.kind === 'status'} label={t('hrvTrendCard.chart')} testID={`${testID}-chart`} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <AppText variant="caption" muted>
              {dayMonth(start, language)}
            </AppText>
            <AppText variant="caption" muted>
              {dayMonth(addDays(start, Math.floor(HRV_TREND_CHART_DAYS / 2)), language)}
            </AppText>
            <AppText variant="caption" muted testID={`${testID}-end`}>
              {current ? t('common.today') : dayMonth(day, language)}
            </AppText>
          </View>
          <View testID={`${testID}-legend`} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View style={{ width: 18, height: 3, borderRadius: 2, backgroundColor: colors.text }} />
              <AppText variant="caption" soft>
                {t('hrvTrendCard.legend.average')}
              </AppText>
            </View>
            {view.kind === 'status' ? (
              <View testID={`${testID}-legend-normal`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <View style={{ width: 18, height: 12, borderRadius: 3, backgroundColor: `${colors.info}59` }} />
                <AppText variant="caption" soft>
                  {t('hrvTrendCard.legend.normal')}
                </AppText>
              </View>
            ) : null}
          </View>
          {view.kind === 'building' && current ? (
            <NextRow
              testID={`${testID}-next`}
              title={t('hrvTrendCard.building.from', { date: formatLongDay(addDays(day, view.more), language) })}
              body={t('hrvTrendCard.building.fromBody')}
            />
          ) : null}
        </View>
      )}
    </Card>
  );
}

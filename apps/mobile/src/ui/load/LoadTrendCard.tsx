import { LOAD_TREND_MIN_DOSES } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { formatLongDay } from '@/data/dailyDerived';
import { LOAD_TREND_CHART_DAYS, LOAD_TREND_CHART_MIN_DAYS, loadTrendCard, type LoadTrendPoint } from '@/data/trainingTrends';
import { TERMS, basisKey, termFull } from '@/data/terms';
import { useT } from '@/i18n/useT';
import { ProgressBar } from '@/ui/activity/parts';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { MetricName } from '@/ui/explain/MetricName';
import { Icon } from '@/ui/Icon';
import { Sheet } from '@/ui/Sheet';
import { radius, spacing, useTheme } from '@/ui/theme';

import { TrendChart } from './TrendChart';
import { dayMonth } from './trendText';

const STATES = ['building', 'steady', 'easing'] as const;

function Swatch({ dashed }: { dashed: boolean }): ReactElement {
  const { colors } = useTheme();
  return dashed ? (
    <View style={{ width: 18, height: 0, borderTopWidth: 2, borderStyle: 'dashed', borderColor: colors.textSoft }} />
  ) : (
    <View style={{ width: 18, height: 3, borderRadius: 2, backgroundColor: colors.accent }} />
  );
}

function LegendItem({ label, dashed, testID }: { label: string; dashed: boolean; testID: string }): ReactElement {
  return (
    <View style={{ flexShrink: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Swatch dashed={dashed} />
      <AppText variant="label" muted style={{ flexShrink: 1 }} testID={testID}>
        {label}
      </AppText>
    </View>
  );
}

function axisLabels(points: readonly LoadTrendPoint[], today: boolean, language: 'en' | 'nl', todayLabel: string): string[] {
  const first = points[0]?.day;
  const middle = points[Math.floor(points.length / 2)]?.day;
  const last = points[points.length - 1]?.day;
  if (first === undefined || middle === undefined || last === undefined) return [];
  return [dayMonth(first, language), dayMonth(middle, language), today ? todayLabel : dayMonth(last, language)];
}

function ExpectedRow({ date }: { date: string }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start', paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border }} testID="load-trend-expected">
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="calendar" size={20} color={colors.textMuted} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <AppText variant="bodyStrong">{t('loadTrend.expected', { date })}</AppText>
        <AppText variant="label" muted>
          {t('loadTrend.expectedHint')}
        </AppText>
      </View>
    </View>
  );
}

interface SheetProps {
  day: DayRecord | undefined;
  onClose: () => void;
}

function TrendSheet({ day, onClose }: SheetProps): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const basis = basisKey(TERMS.loadTrend, day);
  const divider = { borderBottomWidth: 1, borderBottomColor: colors.border } as const;
  return (
    <Sheet visible onClose={onClose} title={t(TERMS.loadTrend.name)} subtitle={t(termFull('loadTrend'))} testID="load-trend-sheet">
      <AppText variant="body" soft>
        {t('loadTrend.sheet.body')}
      </AppText>
      <View>
        {STATES.map((state, i) => (
          <View key={state} style={[{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start', paddingVertical: spacing.md }, i < STATES.length - 1 ? divider : null]}>
            <View style={{ width: 8, height: 8, borderRadius: radius.pill, backgroundColor: colors.accent, marginTop: 9 }} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="bodyStrong">{t(`loadTrend.state.${state}`)}</AppText>
              <AppText variant="caption" muted>
                {t(`loadTrend.sheet.${state}`)}
              </AppText>
            </View>
          </View>
        ))}
      </View>
      <AppText variant="label" muted>
        {t('loadTrend.sheet.note')}
      </AppText>
      {basis === null ? null : (
        <AppText variant="caption" muted style={{ paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border }} testID="load-trend-sheet-basis">
          {t('explain.basedOn', { sources: t(basis) })}
        </AppText>
      )}
    </Sheet>
  );
}

interface Props {
  days: readonly DayRecord[];
  index: number;
  today: boolean;
}

export function LoadTrendCard({ days, index, today }: Props): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const model = loadTrendCard(days, index, today && index === days.length - 1);
  const { view, chart } = model;
  const target = { term: 'loadTrend' as const, index, shown: null };
  const coverage = 'reason' in view && view.reason === 'low-coverage';
  const need = coverage ? LOAD_TREND_MIN_DOSES : model.need;
  return (
    <Card testID="card-load-trend" style={{ gap: spacing.md }}>
      <MetricName target={target} variant="cardTitle" accessibilityLabel={t('loadTrend.about')} onPress={() => setOpen(true)} testID="load-trend-name" />
      {'state' in view ? (
        <>
          <View style={{ gap: spacing.sm, marginTop: -4 }}>
            <AppText variant="title" testID="load-trend-state">
              {t(`loadTrend.state.${view.state}`)}
            </AppText>
            <AppText variant="label" soft>
              {t(`loadTrend.sub.${view.state}`)}
            </AppText>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.sm, paddingVertical: 4 }} testID="load-trend-legend">
            <LegendItem label={t('loadTrend.short')} dashed={false} testID="load-trend-short" />
            <LegendItem label={t('loadTrend.long')} dashed testID="load-trend-long" />
          </View>
          {chart === null ? (
            <AppText variant="label" muted testID="load-trend-chart-soon">
              {t('loadTrend.chartSoon', { need: LOAD_TREND_CHART_MIN_DAYS, have: model.trendDays })}
            </AppText>
          ) : (
            <TrendChart
              testID="load-trend-chart"
              height={140}
              accessibilityLabel={chart.length === LOAD_TREND_CHART_DAYS ? t('loadTrend.chartLabel') : t('loadTrend.chartLabelDays', { count: chart.length })}
              labels={axisLabels(chart, today, language, t('loadTrend.today'))}
              dots="end"
              series={[
                { data: chart.map((p) => p.fitness), color: colors.textSoft, dashed: true, strokeWidth: 2 },
                { data: chart.map((p) => p.fatigue), color: colors.accent },
              ]}
            />
          )}
        </>
      ) : (
        <>
          <View style={{ gap: 10, marginTop: -4 }}>
            <AppText variant="title" testID="load-trend-state">
              {t('loadTrend.calibrating')}
            </AppText>
            <AppText variant="label" soft testID="load-trend-body">
              {coverage
                ? t('loadTrend.coverageBody', { need: LOAD_TREND_MIN_DOSES, have: model.have })
                : model.have === 1
                  ? t('loadTrend.calibratingBodyOne')
                  : t('loadTrend.calibratingBody', { have: model.have })}
            </AppText>
            <View testID="load-trend-progress" accessible accessibilityLabel={t('loadTrend.progress', { have: model.have, need })}>
              <ProgressBar fraction={model.have / need} label={t('loadTrend.progress', { have: model.have, need })} />
            </View>
          </View>
          {model.expectedDay === null ? null : <ExpectedRow date={formatLongDay(model.expectedDay, language)} />}
        </>
      )}
      {open ? <TrendSheet day={days[index]} onClose={() => setOpen(false)} /> : null}
    </Card>
  );
}

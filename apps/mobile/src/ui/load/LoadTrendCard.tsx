import { LOAD_TREND_MIN_DOSES } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { formatLongDay } from '@/data/dailyDerived';
import { loadTrendCard, type LoadTrendCard as CardModel } from '@/data/trainingTrends';
import { TERMS, basisKey, termFull } from '@/data/terms';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { ProgressBar } from '@/ui/activity/parts';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { MetricName } from '@/ui/explain/MetricName';
import { Icon } from '@/ui/Icon';
import { Num } from '@/ui/Num';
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

function Average({ label, value, dashed, testID }: { label: string; value: string; dashed: boolean; testID: string }): ReactElement {
  const { t } = useT();
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Swatch dashed={dashed} />
        <AppText variant="capSmall" muted style={{ flexShrink: 1 }}>
          {label}
        </AppText>
      </View>
      <Num size={44} testID={testID}>
        {value}
      </Num>
      <AppText variant="label" muted>
        {t('loadTrend.perDay')}
      </AppText>
    </View>
  );
}

function axisLabels(model: CardModel, today: boolean, language: 'en' | 'nl', todayLabel: string): string[] {
  const first = model.points[0]?.day;
  const middle = model.points[Math.floor(model.points.length / 2)]?.day;
  const last = model.points[model.points.length - 1]?.day;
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
  model: CardModel;
  day: DayRecord | undefined;
  onClose: () => void;
}

function TrendSheet({ model, day, onClose }: SheetProps): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const basis = basisKey(TERMS.loadTrend, day);
  const fmt = (v: number): string => formatNumber(v, 1, language);
  const { view } = model;
  const ready = 'state' in view;
  const short = ready ? fmt(model.points[model.points.length - 1]?.fatigue ?? 0) : model.soFar === null ? null : fmt(model.soFar);
  const long = ready ? t('loadTrend.valuePerDay', { value: fmt(model.points[model.points.length - 1]?.fitness ?? 0) }) : model.expectedDay === null ? t('loadTrend.calibrating') : t('loadTrend.sheet.readyFrom', { date: formatLongDay(model.expectedDay, language) });
  const divider = { borderBottomWidth: 1, borderBottomColor: colors.border } as const;
  return (
    <Sheet visible onClose={onClose} title={t(TERMS.loadTrend.name)} subtitle={t(termFull('loadTrend'))} testID="load-trend-sheet">
      <AppText variant="body" soft>
        {t('loadTrend.sheet.body')}
      </AppText>
      <Card style={{ gap: 0, paddingVertical: 2 }}>
        <View style={[{ gap: 4, paddingVertical: 14 }, divider]}>
          <AppText variant="capSmall" muted>
            {t('loadTrend.sheet.short')}
          </AppText>
          <Num size={36} testID="load-trend-sheet-short">
            {short === null ? '—' : t('loadTrend.valuePerDay', { value: short })}
          </Num>
        </View>
        <View style={{ gap: 4, paddingVertical: 14 }}>
          <AppText variant="capSmall" muted>
            {t('loadTrend.sheet.long')}
          </AppText>
          <Num size={36} testID="load-trend-sheet-long">
            {long}
          </Num>
        </View>
      </Card>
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
  const { view } = model;
  const fmt = (v: number): string => formatNumber(v, 1, language);
  const target = { term: 'loadTrend' as const, index, shown: null };
  const last = model.points[model.points.length - 1];
  const labels = axisLabels(model, today, language, t('loadTrend.today'));
  const coverage = 'reason' in view && view.reason === 'low-coverage';
  return (
    <Card testID="card-load-trend" style={{ gap: spacing.md }}>
      <MetricName target={target} variant="cap" accessibilityLabel={t('loadTrend.about')} onPress={() => setOpen(true)} testID="load-trend-name" />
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
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, paddingVertical: 4 }}>
            <Average label={t('loadTrend.short')} value={fmt(last?.fatigue ?? 0)} dashed={false} testID="load-trend-short" />
            <Average label={t('loadTrend.long')} value={fmt(last?.fitness ?? 0)} dashed testID="load-trend-long" />
          </View>
          <TrendChart
            testID="load-trend-chart"
            height={140}
            accessibilityLabel={t('loadTrend.chartLabel')}
            labels={labels}
            dots="end"
            series={[
              { data: model.points.map((p) => p.fitness), color: colors.textSoft, dashed: true, strokeWidth: 2 },
              { data: model.points.map((p) => p.fatigue), color: colors.accent },
            ]}
          />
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
            <View testID="load-trend-progress" accessible accessibilityLabel={t('loadTrend.progress', { have: model.have, need: coverage ? LOAD_TREND_MIN_DOSES : model.need })}>
              <ProgressBar fraction={model.have / (coverage ? LOAD_TREND_MIN_DOSES : model.need)} label={t('loadTrend.progress', { have: model.have, need: coverage ? LOAD_TREND_MIN_DOSES : model.need })} />
            </View>
            {model.soFar === null ? null : (
              <View style={{ gap: 6, paddingTop: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <Swatch dashed={false} />
                  <AppText variant="capSmall" muted style={{ flexShrink: 1 }}>
                    {t('loadTrend.shortSoFar')}
                  </AppText>
                </View>
                <Num size={44} testID="load-trend-so-far">
                  {fmt(model.soFar)}
                </Num>
                <AppText variant="label" muted>
                  {t('loadTrend.perDay')}
                </AppText>
              </View>
            )}
          </View>
          {model.soFarPoints.length > 1 ? (
            <TrendChart
              testID="load-trend-chart"
              height={140}
              accessibilityLabel={t('loadTrend.chartLabelSoFar', { count: model.soFarPoints.length })}
              labels={labels}
              dots="end"
              series={[{ data: [...Array.from({ length: Math.max(0, model.points.length - model.soFarPoints.length) }, () => null), ...model.soFarPoints], color: colors.accent }]}
            />
          ) : null}
          {model.expectedDay === null ? null : <ExpectedRow date={formatLongDay(model.expectedDay, language)} />}
        </>
      )}
      {open ? <TrendSheet model={model} day={days[index]} onClose={() => setOpen(false)} /> : null}
    </Card>
  );
}

import { PREVIEW_WINDOWS, SLOTS, dayNumber, firstDiffers, nightsWithValue, recentNights, type CandidateMetric, type PreviewPoint, type PreviewSeries, type PreviewSummary } from '@openhoop/core/calculations';
import { useEffect, useState, type ReactElement } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { CHOICE_NAME, calculationOptions, firstSelection, previewSummaries, windowPoints, type CalculationOption } from '@/data/calculationChoice';
import { useAppData, useSyncProgress } from '@/data/context';
import { useT } from '@/i18n/useT';
import { todayIso } from '@/lib/format';
import { useUnits } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Button, Segmented, Toggle } from '@/ui/controls';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { Icon } from '@/ui/Icon';
import { useLayout } from '@/ui/layout';
import { Num } from '@/ui/Num';
import { Screen } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { radius, spacing, useTheme, type Tint } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

import { CHART_HEIGHT, PreviewChart } from './PreviewChart';
import { averageText, bandsText, basedOnText, dayMonth, importedText, largestText, nightLine, noDifferenceText, shiftDay, type StatText, type TextContext } from './previewText';

type WindowValue = `${(typeof PREVIEW_WINDOWS)[number]}`;

const TINT: Readonly<Record<CandidateMetric, Tint>> = {
  hrv: 'recovery',
  restingHr: 'recovery',
  respiratory: 'recovery',
  skinTemp: 'recovery',
  readiness: 'recovery',
  sleepScore: 'sleep',
  maxHr: 'load',
  load: 'load',
  stages: 'sleep',
};

const RECENT_NIGHTS = 7;

const FEEDS_THE_PLAN: readonly CandidateMetric[] = ['hrv', 'restingHr', 'readiness', 'sleepScore', 'maxHr', 'load'];

function OptionCard({ option, selected, onPress }: { option: CalculationOption; selected: boolean; onPress: () => void }): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={`calc-option-${option.algo}`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        borderRadius: radius.md,
        borderWidth: 2,
        borderColor: selected ? colors.accent : 'transparent',
        backgroundColor: colors.surface,
        paddingVertical: 14,
        paddingHorizontal: spacing.lg,
        gap: 6,
        opacity: pressed ? 0.85 : 1,
      })}>
      <View testID={`calc-option-${option.algo}-head`} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
        <AppText variant="bodyStrong" style={{ flexShrink: 1 }}>
          {t(option.name)}
        </AppText>
        {option.active ? <Chip label={t('calc.option.inUse')} tone="positive" /> : null}
      </View>
      <AppText variant="label" soft>
        {t(option.line)}
      </AppText>
      {option.basis === null ? null : (
        <AppText variant="caption" muted>
          {t('explain.basedOn', { sources: t(option.basis) })}
        </AppText>
      )}
    </Pressable>
  );
}

function StatBlock({ label, text, last }: { label: string; text: StatText; last: boolean }): ReactElement {
  const { colors } = useTheme();
  return (
    <View style={{ gap: spacing.xs, paddingVertical: 14, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.border }}>
      <AppText variant="label" muted>
        {label}
      </AppText>
      <Num size={28}>{text.title}</Num>
      <AppText variant="caption" soft>
        {text.body}
      </AppText>
    </View>
  );
}

function Stats({ metric, summary, ctx }: { metric: CandidateMetric; summary: PreviewSummary; ctx: TextContext }): ReactElement {
  const { colors } = useTheme();
  const { t } = ctx;
  const blocks: [string, StatText][] = [
    [t('calc.stat.average'), averageText(metric, summary, ctx)],
    [t('calc.stat.bands'), bandsText(summary, ctx)],
  ];
  if (summary.largest !== null) blocks.push([t('calc.stat.largest'), largestText(metric, summary.largest, ctx)]);
  return (
    <View testID="calc-stats" style={{ backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg, paddingVertical: 2 }}>
      {blocks.map(([label, text], i) => (
        <StatBlock key={label} label={label} text={text} last={i === blocks.length - 1} />
      ))}
      <View style={{ gap: spacing.xs, paddingVertical: 14, borderTopWidth: 1, borderTopColor: colors.border }}>
        <AppText variant="caption" soft>
          {basedOnText(summary, ctx)}
        </AppText>
        {summary.settled ? null : (
          <AppText variant="caption" muted>
            {t('calc.settling')}
          </AppText>
        )}
      </View>
    </View>
  );
}

interface NightsProps {
  metric: CandidateMetric;
  points: readonly PreviewPoint[];
  names: { inUse: string; option: string };
  today: string;
  ctx: TextContext;
}

function Nights({ metric, points, names, today, ctx }: NightsProps): ReactElement {
  const { colors } = useTheme();
  const { t, language } = ctx;
  return (
    <View testID="calc-nights" style={{ gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md }}>
      <AppText variant="label" muted>
        {t('calc.night.title')}
      </AppText>
      {recentNights(points, RECENT_NIGHTS).map((point) => (
        <View key={point.day} testID={`calc-night-${point.day}`} style={{ gap: 2 }}>
          <AppText variant="caption" muted>
            {point.day === today ? t('calc.night.last') : dayMonth(point.day, language)}
          </AppText>
          <AppText variant="label">{nightLine(metric, point, names, ctx)}</AppText>
        </View>
      ))}
    </View>
  );
}

function Notice({ text, testID, tone }: { text: string; testID: string; tone: 'neutral' | 'positive' }): ReactElement {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingVertical: spacing.md, paddingHorizontal: 14, borderRadius: 14, backgroundColor: tone === 'positive' ? colors.positiveSoft : colors.surfaceAlt }}>
      <Icon name="check" size={20} color={colors.positive} strokeWidth={2.25} />
      <AppText variant="label" soft style={{ flex: 1 }}>
        {text}
      </AppText>
    </View>
  );
}

interface Props {
  metric: CandidateMetric;
}

export function CalculationScreen({ metric }: Props): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { compact } = useLayout();
  const units = useUnits();
  const explain = useExplain();
  const progress = useSyncProgress();
  const { algoChoices, calculation, calculationFailure, days, vendorImportedAt, previewCalculation, setAlgoChoice } = useAppData();
  const options = calculationOptions(metric, algoChoices);
  const active = options.find((o) => o.active) ?? options[0];
  const activeAlgo = active?.algo ?? '';
  const [selected, setSelected] = useState(() => firstSelection(options));
  const [windowDays, setWindowDays] = useState<WindowValue>('30');
  const [showReference, setShowReference] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState(false);
  const [kept, setKept] = useState<PreviewSeries | null>(null);

  const ours = calculation.metric === metric;
  const busy = calculation.status === 'recalculating';
  const recalculating = ours && busy;
  const failure = calculationFailure !== null && calculationFailure.metric === metric && !busy ? calculationFailure : null;
  const failed = ours && calculation.status === 'failed';
  const current = ours && calculation.preview !== null && calculation.preview.optionAlgo === selected && calculation.preview.inUseAlgo === activeAlgo ? calculation.preview : null;
  const preview = current ?? (recalculating ? kept : null);

  useEffect(() => {
    if (current !== null) setKept(current);
  }, [current]);

  useEffect(() => {
    if (!busy) void previewCalculation(metric, selected);
  }, [metric, selected, activeAlgo, busy, previewCalculation]);

  const metricName = t(CHOICE_NAME[metric]);
  const ctx: TextContext = { t, language, units };
  const span = Number(windowDays);
  const summary = preview === null ? null : (previewSummaries(preview).find((s) => s.windowDays === span) ?? null);
  const points = preview === null ? [] : windowPoints(preview, span);
  const hasReference = points.some((p) => p.reference !== null);
  const same = selected === activeAlgo;
  const chosen = options.find((o) => o.algo === selected) ?? active;
  const showStats = summary !== null && summary.state !== 'no-pairs' && !same;
  const total = progress !== null && progress.daysTotal > 0 ? progress.daysTotal : days.length;
  const percent = progress !== null && progress.daysTotal > 0 ? Math.round((progress.daysDone / progress.daysTotal) * 100) : 0;
  const lastDay = points[points.length - 1]?.day ?? null;
  const firstDay = points[0]?.day ?? null;
  const shown = lastDay === null || firstDay === null ? span : Math.min(span, dayNumber(lastDay) - dayNumber(firstDay) + 1);
  const today = todayIso(new Date(explain.nowS() * 1000));

  const pick = (algo: string): void => {
    if (algo !== selected) setDone(false);
    setSelected(algo);
  };

  const switchTo = async (algo: string | null): Promise<void> => {
    setConfirming(false);
    setDone(false);
    setDone(await setAlgoChoice(metric, algo));
  };

  const axis = (): readonly [string, string, string] => {
    if (lastDay === null) return ['', '', ''];
    const first = shiftDay(lastDay, 1 - shown);
    const end = lastDay === today ? t('common.today') : dayMonth(lastDay, language);
    if (shown === 1) return ['', end, ''];
    return [dayMonth(first, language), shown > 2 ? dayMonth(shiftDay(first, Math.floor(shown / 2)), language) : '', end];
  };

  const previewBody = (): ReactElement | null => {
    if (preview === null) {
      if (recalculating) return null;
      if (failed) {
        return (
          <View style={{ gap: spacing.sm }}>
            <AppText variant="label" soft>
              {t('calc.failed')}
            </AppText>
            <Button label={t('calc.retry')} variant="soft" compact onPress={() => void previewCalculation(metric, selected)} style={{ alignSelf: 'flex-start' }} />
          </View>
        );
      }
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: CHART_HEIGHT / 2 }}>
          <ActivityIndicator color={colors.accent} />
          <AppText variant="label" muted style={{ flex: 1 }}>
            {t('calc.loading')}
          </AppText>
        </View>
      );
    }
    if (summary !== null && summary.state === 'no-pairs') {
      return (
        <View style={{ gap: spacing.md, paddingVertical: spacing.sm }}>
          <AppText variant="bodyStrong">{t('calc.noPairs.title')}</AppText>
          <AppText variant="label" soft>
            {t('calc.noPairs.body')}
          </AppText>
          <AppText variant="caption" muted>
            {t('calc.noPairs.note')}
          </AppText>
        </View>
      );
    }
    return (
      <>
        <PreviewChart
          metric={metric}
          points={points}
          windowDays={shown}
          showReference={hasReference && showReference}
          dimmed={recalculating}
          bandLabels={{ high: t('calc.band.high'), medium: t('calc.band.medium'), low: t('calc.band.low') }}
          axis={axis()}
          legend={{ now: t('calc.chart.now', { name: t(active?.name ?? 'calc.current.name') }), option: t(chosen?.name ?? 'calc.current.name'), reference: t('calc.chart.reference') }}
          accessibilityLabel={t('calc.chart.label', { metric: metricName })}
        />
        {metric === 'stages' ? (
          <AppText variant="caption" muted>
            {t('calc.stages.previewValue')}
          </AppText>
        ) : null}
        {hasReference ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: 48, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm }}>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="label">{t('calc.reference.toggle')}</AppText>
              {vendorImportedAt === null ? null : (
                <AppText variant="caption" muted>
                  {t('calc.reference.imported', { date: importedText(vendorImportedAt, language) })}
                </AppText>
              )}
            </View>
            <Toggle value={showReference} onChange={setShowReference} label={t('calc.reference.toggle')} />
          </View>
        ) : null}
        {same ? null : <Nights metric={metric} points={points} names={{ inUse: t(active?.name ?? 'calc.current.name'), option: t(chosen?.name ?? 'calc.current.name') }} today={today} ctx={ctx} />}
      </>
    );
  };

  const body = previewBody();
  const header = (
    <>
      <TopBar title={t('calc.screen.title')} />
      <View style={{ gap: spacing.md }}>
        <AppText variant="label" soft>
          {metricName}
        </AppText>
        <AppText variant="title" accessibilityRole="header">
          {t('calc.screen.heading', { metric: metricName })}
        </AppText>
        <AppText variant="label" soft>
          {t('calc.screen.nowUsing', { name: t(active?.name ?? 'calc.current.name') })}
        </AppText>
      </View>
    </>
  );

  return (
    <Screen header={header} tint={TINT[metric]} testID="calc-screen">
      {failure === null ? null : (
        <View testID="calc-switch-failed" accessibilityLiveRegion="polite" style={{ gap: spacing.sm, padding: 14, borderRadius: radius.md, backgroundColor: colors.warningSoft }}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
            <Icon name="alert" size={22} color={colors.warning} strokeWidth={2.25} />
            <View style={{ flex: 1, gap: spacing.xs }}>
              <AppText variant="bodyStrong" color={colors.warning}>
                {t('calc.switchFailed.title')}
              </AppText>
              <AppText variant="label" soft>
                {t('calc.switchFailed.body', { metric: metricName, name: t(active?.name ?? 'calc.current.name') })}
              </AppText>
            </View>
          </View>
          <Button label={t('calc.retry')} variant="soft" compact onPress={() => void switchTo(failure.algo)} style={{ alignSelf: 'flex-start' }} testID="calc-switch-retry" />
        </View>
      )}
      {done && !busy ? (
        <View testID="calc-done" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 14, borderRadius: radius.md, backgroundColor: colors.positiveSoft }}>
          <Icon name="check" size={22} color={colors.positive} strokeWidth={2.25} />
          <View style={{ flex: 1, gap: spacing.xs }}>
            <AppText variant="bodyStrong" color={colors.positive}>
              {t('calc.done.title', { name: t(active?.name ?? 'calc.current.name') })}
            </AppText>
            <AppText variant="label" soft>
              {t('calc.done.body', { count: days.length })}
            </AppText>
          </View>
        </View>
      ) : null}
      <AppText variant="section">
        {t('calc.list.title')}
      </AppText>
      {options.map((option) => (
        <OptionCard key={option.algo} option={option} selected={option.algo === selected} onPress={() => pick(option.algo)} />
      ))}
      <View
        testID="calc-range"
        style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: spacing.sm }}>
        <AppText variant="section">
          {t('calc.range.title')}
        </AppText>
        <View accessibilityLabel={t('calc.range.label')} style={compact ? undefined : { width: 200 }}>
          <Segmented<WindowValue>
            options={PREVIEW_WINDOWS.map((w) => ({ value: `${w}` as const, label: t('calc.range.days', { count: w }) }))}
            value={windowDays}
            onChange={setWindowDays}
          />
        </View>
      </View>
      {body === null ? null : (
        <Card testID="calc-preview" style={{ gap: spacing.md }}>
          {body}
        </Card>
      )}
      {same && preview !== null ? (
        <AppText variant="label" muted>
          {options.length === 1 ? t('calc.noAlternative', { metric: metricName }) : t('calc.same', { metric: metricName })}
        </AppText>
      ) : null}
      {showStats && summary.state === 'no-difference' ? <Notice testID="calc-no-difference" tone="neutral" text={noDifferenceText(firstDiffers(SLOTS, metric, selected), preview === null ? 0 : nightsWithValue(preview), ctx)} /> : null}
      {showStats ? <Stats metric={metric} summary={summary} ctx={ctx} /> : null}
      {recalculating ? (
        <View testID="calc-recalc" accessibilityLiveRegion="polite" style={{ backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <ActivityIndicator color={colors.accent} />
            <AppText variant="bodyStrong" style={{ flex: 1 }}>
              {t('calc.recalc.title', { count: total })}
            </AppText>
          </View>
          <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: colors.surface3, overflow: 'hidden' }}>
            <View testID="calc-recalc-bar" style={{ width: `${percent}%`, height: 8, borderRadius: radius.pill, backgroundColor: colors.accent }} />
          </View>
          <AppText variant="caption" muted>
            {t('calc.recalc.body', { metric: metricName })}
          </AppText>
        </View>
      ) : (
        <>
          <Button label={t('calc.use')} disabled={same} onPress={() => setConfirming(true)} testID="calc-use" />
          <AppText variant="caption" muted style={{ textAlign: 'center' }}>
            {t('calc.use.note')}
          </AppText>
        </>
      )}
      {confirming ? (
        <Sheet
          visible
          onClose={() => setConfirming(false)}
          title={t('calc.confirm.title', { name: t(chosen?.name ?? 'calc.current.name'), metric: metricName })}
          testID="calc-confirm"
          footer={
            <View style={{ gap: spacing.md }}>
              <Button label={t('calc.use')} onPress={() => void switchTo(selected)} testID="calc-confirm-use" />
              <Button label={t('common.cancel')} variant="soft" onPress={() => setConfirming(false)} testID="calc-confirm-cancel" />
            </View>
          }>
          <AppText variant="body" soft>
            {t(FEEDS_THE_PLAN.includes(metric) ? 'calc.confirm.body' : 'calc.confirm.bodyPlain', { metric: metricName, count: days.length })}
          </AppText>
          <AppText variant="body" soft>
            {t('calc.confirm.back')}
          </AppText>
        </Sheet>
      ) : null}
    </Screen>
  );
}

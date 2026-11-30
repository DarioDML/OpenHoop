import type { DayRecord } from '@openhoop/core';
import { useState, type ReactElement } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect } from 'react-native-svg';

import { useAppData } from '@/data/context';
import { mainNightSpan } from '@/data/dailyDerived';
import { eveningAwakeHr, eveningMissingReason, nightHeartRate, sleepingAverage, type HeartRateScale } from '@/data/nightHeartRate';
import { termName, type TermId } from '@/data/terms';
import type { HeartRatePoint } from '@/data/types';
import { useT } from '@/i18n/useT';
import { formatClock, formatNumber, formatSigned } from '@/lib/format';
import { AppText, WordFitText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { StatRow, WhyValue } from '@/ui/daily/bits';
import { useExplain, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { stageRuns } from '@/ui/Hypnogram';
import { Icon } from '@/ui/Icon';
import { useLayout } from '@/ui/layout';
import { Num } from '@/ui/Num';
import { ParityBadge } from '@/ui/ParityBadge';
import { PARITY } from '@/ui/parity';
import { stageColor } from '@/ui/StageSplit';
import { spacing, useTheme } from '@/ui/theme';

import { useNightHeartRate } from './useNightHeartRate';
import { useNightStages, type NightStages } from './useNightStages';

const BUCKET_S = 600;
const CHART_H = 120;
const PAD_Y = 10;
const SCALE_W = 30;
const LABEL_H = 14;
const LABEL_GAP = 1;
const STRIP_H = 8;
const TICK_W = 40;
const TICK_GAP = 4;
const CLOCK_CHARS = 5;
const DIGIT_EM = 0.62;
const CAPTION_SIZE = 12;
const LINE_LABEL_SIZE = 10;
const LINE_LABEL_EM = 0.6;
const LINE_LABEL_PAD = 3;
const LOWEST_LABEL_W = 72;
const LABEL_STEP = 4;
const STAT_LABEL_H = 48;
const STAT_VALUE_H = 22;
const NAME_SLOP = { bottom: 4, left: 12, right: 12 } as const;
const SEGMENT_SAMPLES = 4;
const HIT_MARGIN = 2;
const HOUR_S = 3600;
const EDGE_GAP_S = 2700;
const LABEL_SCALE = 1.2;
const EVENING_LEFT = 0.35;
const ASLEEP_LEFT = 0.6;

export interface NightHeart {
  points: HeartRatePoint[];
  loaded: boolean;
}

interface Plot {
  width: number;
  x: (t: number) => number;
  y: (hr: number) => number;
}

export interface LabelLayoutInput {
  eveningY: number | null;
  averageY: number;
  lowestY: number;
  labelH: number;
  chartH: number;
}

export function lineLabelTops({ eveningY, averageY, lowestY, labelH, chartH }: LabelLayoutInput): { evening: number | null; asleep: number; asleepAlt: number } {
  const clamp = (top: number): number => Math.min(chartH - labelH, Math.max(0, top));
  const above = (y: number): number => clamp(y - labelH - LABEL_GAP);
  const below = (y: number): number => clamp(y + LABEL_GAP + 1);
  const eveningHigher = eveningY !== null && eveningY <= averageY;
  const lowestClose = lowestY >= averageY && lowestY - averageY < 2 * labelH;
  const asleepAbove = (eveningY !== null && !eveningHigher) || lowestClose;
  return {
    evening: eveningY === null ? null : eveningHigher ? above(eveningY) : below(eveningY),
    asleep: asleepAbove ? above(averageY) : below(averageY),
    asleepAlt: asleepAbove ? below(averageY) : above(averageY),
  };
}

export interface TimeTick {
  tick: number;
  left: number;
  align: 'left' | 'center' | 'right';
}

interface TimeAxisInput {
  ticks: readonly number[];
  x: (t: number) => number;
  width: number;
  labelW: number;
  gap: number;
}

export function timeAxisTicks({ ticks, x, width, labelW, gap }: TimeAxisInput): TimeTick[] {
  const first = ticks[0];
  if (first === undefined) return [];
  const last = ticks.length > 1 ? ticks[ticks.length - 1] : undefined;
  const start: TimeTick = { tick: first, left: 0, align: 'left' };
  const end: TimeTick | null = last === undefined || width - labelW < labelW + gap ? null : { tick: last, left: width - labelW, align: 'right' };
  const limit = end === null ? width : end.left - gap;
  const shown: TimeTick[] = [start];
  for (const tick of ticks.slice(1, -1)) {
    const left = x(tick) - labelW / 2;
    const prev = shown[shown.length - 1] ?? start;
    if (left >= prev.left + labelW + gap && left + labelW <= limit) shown.push({ tick, left, align: 'center' });
  }
  return end === null ? shown : [...shown, end];
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ClearLabelInput {
  points: ReadonlyArray<{ x: number; y: number }>;
  top: number;
  height: number;
  width: number;
  plotWidth: number;
  preferred: number;
  avoid: readonly Box[];
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
}

function traceSamples(points: ClearLabelInput['points']): Array<{ x: number; y: number }> {
  return points.flatMap((point, i) => {
    const next = points[i + 1];
    if (next === undefined) return [point];
    return Array.from({ length: SEGMENT_SAMPLES }, (_, k) => ({ x: point.x + ((next.x - point.x) * k) / SEGMENT_SAMPLES, y: point.y + ((next.y - point.y) * k) / SEGMENT_SAMPLES }));
  });
}

export function clearLabelLeft({ points, top, height, width, plotWidth, preferred, avoid }: ClearLabelInput): number {
  const maxLeft = Math.max(0, plotWidth - width);
  const samples = traceSamples(points);
  const cost = (left: number): number => {
    const right = left + width + HIT_MARGIN;
    const hits = samples.filter((p) => p.x >= left - HIT_MARGIN && p.x <= right && p.y >= top - HIT_MARGIN && p.y <= top + height + HIT_MARGIN).length;
    return hits + (avoid.some((other) => overlaps({ left, top, width, height }, other)) ? samples.length + 1 : 0);
  };
  const start = Math.min(maxLeft, Math.max(0, preferred));
  const candidates = [start, ...Array.from({ length: Math.floor(maxLeft / LABEL_STEP) + 1 }, (_, i) => i * LABEL_STEP), maxLeft];
  let best = start;
  let bestCost = cost(start);
  for (const left of candidates) {
    const next = cost(left);
    if (next < bestCost || (next === bestCost && Math.abs(left - start) < Math.abs(best - start))) {
      best = left;
      bestCost = next;
    }
  }
  return best;
}

function overlapArea(a: Box, b: Box | null): number {
  if (b === null) return 0;
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

interface AsleepPlacementInput {
  points: ClearLabelInput['points'];
  tops: { primary: number; alternate: number };
  height: number;
  width: number;
  plotWidth: number;
  preferred: number;
  evening: Box | null;
  lowest: Box | null;
}

export function placeAsleepLabel({ points, tops, height, width, plotWidth, preferred, evening, lowest }: AsleepPlacementInput): { left: number; top: number } {
  const avoid = [evening, lowest].filter((box): box is Box => box !== null);
  const at = (top: number): { left: number; top: number; overlap: number } => {
    const left = clearLabelLeft({ points, top, height, width, plotWidth, preferred, avoid });
    const box = { left, top, width, height };
    return { left, top, overlap: overlapArea(box, evening) + overlapArea(box, lowest) };
  };
  const primary = at(tops.primary);
  if (primary.overlap === 0 || tops.alternate === tops.primary) return { left: primary.left, top: primary.top };
  const alternate = at(tops.alternate);
  const pick = alternate.overlap < primary.overlap ? alternate : primary;
  return { left: pick.left, top: pick.top };
}

function plotOf(width: number, from: number, to: number, scale: HeartRateScale): Plot {
  const span = Math.max(1, to - from);
  const inner = CHART_H - PAD_Y * 2;
  return {
    width,
    x: (t) => Math.min(width, Math.max(0, ((t - from) / span) * width)),
    y: (hr) => PAD_Y + ((scale.high - hr) / Math.max(1, scale.high - scale.low)) * inner,
  };
}

function hourTicks(from: number, to: number, tzOffsetS: number): number[] {
  const ticks: number[] = [];
  for (let tick = Math.ceil((from + tzOffsetS) / HOUR_S) * HOUR_S - tzOffsetS; tick < to; tick += HOUR_S) {
    const hour = Math.round((tick + tzOffsetS) / HOUR_S) % 24;
    if (hour % 2 === 0 && tick - from >= EDGE_GAP_S && to - tick >= EDGE_GAP_S) ticks.push(tick);
  }
  return ticks;
}

interface ChartLabelProps {
  text: string;
  left: number;
  top: number;
  color: string;
  testID: string;
  onPress?: () => void;
  accessibilityLabel?: string;
  pill?: string;
}

function ChartLabel({ text, left, top, color, testID, onPress, accessibilityLabel, pill }: ChartLabelProps): ReactElement {
  return (
    <AppText
      variant="caption"
      numeric
      numberOfLines={1}
      maxFontSizeMultiplier={LABEL_SCALE}
      color={color}
      testID={testID}
      onPress={onPress}
      accessibilityRole={onPress === undefined ? undefined : 'button'}
      accessibilityLabel={accessibilityLabel}
      suppressHighlighting
      style={[
        { position: 'absolute', top, left, fontSize: LINE_LABEL_SIZE, lineHeight: LABEL_H },
        pill === undefined ? null : { backgroundColor: pill, paddingHorizontal: LINE_LABEL_PAD, borderRadius: LINE_LABEL_PAD, overflow: 'hidden' },
      ]}>
      {text}
    </AppText>
  );
}

interface StatCellProps {
  label: string;
  value: ReactElement | string;
  testID: string;
  explain?: ExplainTarget;
}

function StatCell({ label, value, testID, explain }: StatCellProps): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const { about } = useExplain();
  const text = (
    <WordFitText variant="capSmall" color={colors.textMuted} numberOfLines={2} maxFontSizeMultiplier={LABEL_SCALE} style={{ flexShrink: 1 }}>
      {label}
    </WordFitText>
  );
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
      <View testID={`${testID}-label`} style={{ minHeight: STAT_LABEL_H, justifyContent: 'flex-end' }}>
        {explain === undefined ? (
          text
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('explain.whatIs', { name: label })}
            onPress={() => about(explain)}
            hitSlop={NAME_SLOP}
            testID={`${testID}-name`}
            style={{ minHeight: STAT_LABEL_H, flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs }}>
            {text}
            <Icon name="info" size={14} color={colors.textMuted} />
          </Pressable>
        )}
      </View>
      <View testID={`${testID}-value`} style={{ minHeight: STAT_VALUE_H, justifyContent: 'flex-start', alignItems: 'flex-start' }}>
        {typeof value === 'string' ? (
          <Num size={20} testID={testID}>
            {value}
          </Num>
        ) : (
          value
        )}
      </View>
    </View>
  );
}

interface Props {
  day: DayRecord;
  heart?: NightHeart;
  stages?: NightStages;
}

export function NightHeartRateCard({ day, heart: sharedHeart, stages: sharedStages }: Props): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const explain = useExplain();
  const { days } = useAppData();
  const night = mainNightSpan(day);
  const ownHeart = useNightHeartRate(sharedHeart === undefined ? night : null, BUCKET_S);
  const ownStages = useNightStages(sharedStages === undefined ? day : undefined);
  const heart = sharedHeart ?? ownHeart;
  const stages = sharedStages ?? ownStages;
  const { fontScale } = useLayout();
  const [width, setWidth] = useState(0);
  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);

  const index = days.findIndex((d) => d.day === day.day);
  const evening = eveningAwakeHr(days, day);
  const summary = nightHeartRate(heart.points, evening);
  const bpm = (value: number): string => formatNumber(value, 0, language);
  const dip = day.sleep.hrDip?.value ?? null;
  const average = sleepingAverage(evening, dip, summary.average);
  const dipText = dip === null ? null : dip < 0 ? formatSigned(dip, 0, language) : formatNumber(dip, 0, language);
  const dipTarget = { term: 'hrDip' as const, index, shown: { value: dipText, unit: t('unit.percent'), reason: day.sleep.hrDip?.reason ?? 'no-data' } };
  const lineTarget = (term: TermId, value: number | null) => ({ term, index, shown: { value: value === null ? null : bpm(value), unit: t('unit.bpm'), reason: value === null ? eveningMissingReason(days, day) : null } });

  const from = night?.onset ?? 0;
  const to = (night?.offset ?? 0) + 1;
  const { lowest, highest, scale } = summary;
  const plotW = Math.max(0, width - SCALE_W);
  const plot = scale === null || plotW <= 0 ? null : plotOf(plotW, from, to, scale);
  const runs = stages.epochs.length > 0 ? stageRuns(stages.epochs) : [];

  const header = (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 }}>
        <AppText variant="cap" muted accessibilityRole="header">
          {termName('heartRate', t)}
        </AppText>
        <ParityBadge level={PARITY.heartRate} />
      </View>
      {lowest !== null ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }} testID="hr-min" accessible accessibilityLabel={t('sleepx.hrMin', { value: bpm(lowest.hr) })}>
          <AppText variant="label" muted>
            {t('lastNight.hrMin')}
          </AppText>
          <Num size={18}>{bpm(lowest.hr)}</Num>
          <AppText variant="label" muted>
            {t('unit.bpm')}
          </AppText>
        </View>
      ) : null}
    </View>
  );

  const dipCell = (
    <StatCell
      label={termName('hrDip', t, true)}
      explain={dipTarget}
      value={dipText === null ? <WhyValue target={dipTarget} testID="hr-stat-dip" inline /> : t('nightHr.dipValue', { value: dipText })}
      testID="hr-stat-dip"
    />
  );
  const statRow = (cells: ReactElement): ReactElement => (
    <View style={{ flexDirection: 'row', gap: spacing.sm, paddingTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border }}>{cells}</View>
  );
  const eveningNone =
    night !== null && evening === null ? (
      <StatRow label={termName('eveningHr', t)} caption={t('nightHr.eveningNone')} value="" explain={lineTarget('eveningHr', null)} testID="hr-evening-none" />
    ) : null;

  if (night === null || (heart.loaded && lowest === null)) {
    return (
      <Card style={{ gap: spacing.md }} testID="card-hr">
        {header}
        <AppText variant="body" muted testID="hr-none">
          {t('sleepx.noHr')}
        </AppText>
        {eveningNone}
        {night === null ? null : statRow(dipCell)}
      </Card>
    );
  }

  if (lowest === null || average === null || highest === null || scale === null) {
    return (
      <Card style={{ gap: spacing.md }} testID="card-hr">
        {header}
        <View style={{ height: CHART_H }} />
      </Card>
    );
  }

  const a11y = t('nightHr.a11y', { low: bpm(lowest.hr), time: formatClock(lowest.t, day.tzOffsetS), avg: bpm(average), high: bpm(highest) });
  const tops = plot === null ? null : lineLabelTops({ eveningY: evening === null ? null : plot.y(evening), averageY: plot.y(average), lowestY: plot.y(lowest.hr), labelH: LABEL_H, chartH: CHART_H });
  const eveningLabel = evening === null ? null : `${termName('eveningHr', t, true)} ${bpm(evening)}`;
  const asleepLabel = `${termName('sleepingHr', t, true)} ${bpm(average)}`;
  const textScale = Math.min(fontScale, LABEL_SCALE);
  const tickW = Math.max(TICK_W, Math.ceil(CAPTION_SIZE * DIGIT_EM * CLOCK_CHARS * textScale));
  const lineLabelW = (text: string): number => Math.ceil(text.length * LINE_LABEL_SIZE * LINE_LABEL_EM * textScale) + LINE_LABEL_PAD * 2;
  const lowestBox: Box | null =
    plot === null
      ? null
      : { left: Math.min(plot.x(lowest.t) + 8, Math.max(0, plot.width - LOWEST_LABEL_W)), top: Math.min(CHART_H - LABEL_H, plot.y(lowest.hr) + 2), width: LOWEST_LABEL_W, height: LABEL_H };
  const eveningBox: Box | null =
    plot === null || tops === null || tops.evening === null || eveningLabel === null
      ? null
      : { left: plot.width * EVENING_LEFT, top: tops.evening, width: lineLabelW(eveningLabel), height: LABEL_H };
  const asleepSpot =
    plot === null || tops === null
      ? { left: 0, top: 0 }
      : placeAsleepLabel({
          points: heart.points.map((p) => ({ x: plot.x(p.t), y: plot.y(p.hr) })),
          tops: { primary: tops.asleep, alternate: tops.asleepAlt },
          height: LABEL_H,
          width: lineLabelW(asleepLabel),
          plotWidth: plot.width,
          preferred: plot.width * ASLEEP_LEFT,
          evening: eveningBox,
          lowest: lowestBox,
        });
  const timeTicks = plot === null ? [] : timeAxisTicks({ ticks: [from, ...hourTicks(from, to, day.tzOffsetS), to - 1], x: plot.x, width: plot.width, labelW: tickW, gap: TICK_GAP });

  return (
    <Card style={{ gap: spacing.md }} testID="card-hr">
      {header}
      <View testID="chart-sleep-hr" onLayout={onLayout} accessible={false} style={{ height: CHART_H }}>
        {plot !== null && tops !== null ? (
          <>
            <Svg width={width} height={CHART_H} accessible accessibilityRole="image" accessibilityLabel={a11y}>
              {scale.ticks.map((tick) => (
                <Line key={tick} x1={0} x2={plot.width} y1={plot.y(tick)} y2={plot.y(tick)} stroke={colors.border} strokeWidth={1} />
              ))}
              {evening !== null ? <Line x1={0} x2={plot.width} y1={plot.y(evening)} y2={plot.y(evening)} stroke={colors.warning} strokeOpacity={0.7} strokeDasharray="3 4" /> : null}
              <Line x1={0} x2={plot.width} y1={plot.y(average)} y2={plot.y(average)} stroke={colors.textMuted} strokeDasharray="3 4" />
              <Polyline fill="none" stroke={colors.negative} strokeWidth={1.5} strokeLinejoin="round" points={heart.points.map((p) => `${plot.x(p.t)},${plot.y(p.hr)}`).join(' ')} />
              <Circle cx={plot.x(lowest.t)} cy={plot.y(lowest.hr)} r={4} fill={colors.surface} stroke={colors.negative} strokeWidth={2} />
            </Svg>
            {scale.ticks.map((tick) => (
              <ChartLabel key={tick} text={bpm(tick)} left={plot.width + 6} top={plot.y(tick) - LABEL_H / 2} color={colors.textMuted} testID={`hr-scale-${tick}`} />
            ))}
            {eveningLabel !== null && tops.evening !== null ? (
              <ChartLabel
                text={eveningLabel}
                left={plot.width * EVENING_LEFT}
                top={tops.evening}
                color={colors.warning}
                testID="hr-line-evening"
                onPress={() => explain.about(lineTarget('eveningHr', evening))}
                accessibilityLabel={`${termName('eveningHr', t)} ${bpm(evening ?? 0)} ${t('unit.bpm')}`}
              />
            ) : null}
            <ChartLabel
              text={asleepLabel}
              left={asleepSpot.left}
              pill={colors.surface}
              top={asleepSpot.top}
              color={colors.textMuted}
              testID="hr-line-asleep"
              onPress={() => explain.about(lineTarget('sleepingHr', average))}
              accessibilityLabel={`${termName('sleepingHr', t)} ${bpm(average)} ${t('unit.bpm')}`}
            />
            <ChartLabel
              text={t('nightHr.lowest', { value: bpm(lowest.hr), time: formatClock(lowest.t, day.tzOffsetS) })}
              left={lowestBox?.left ?? 0}
              top={lowestBox?.top ?? 0}
              color={colors.text}
              testID="hr-lowest"
            />
          </>
        ) : null}
      </View>
      {runs.length > 0 ? (
        <View testID="hr-stage-strip" style={{ height: STRIP_H, width: plotW > 0 ? plotW : '100%' }}>
          {plotW > 0 ? (
            <Svg width={plotW} height={STRIP_H}>
              {runs.map((run) => {
                const x = ((run.start - from) / Math.max(1, to - from)) * plotW;
                const w = ((run.end - run.start) / Math.max(1, to - from)) * plotW;
                return <Rect key={run.start} x={x} y={0} width={Math.max(0.5, w)} height={STRIP_H} fill={stageColor(colors, run.stage)} />;
              })}
            </Svg>
          ) : null}
        </View>
      ) : stages.loaded || !stages.staged ? (
        <AppText variant="caption" muted testID="hr-stages-none">
          {t('lastNight.noStages')}
        </AppText>
      ) : null}
      <View style={{ height: LABEL_H + 4, width: plotW > 0 ? plotW : '100%' }}>
        {timeTicks.map(({ tick, left, align }) => (
          <AppText
            key={tick}
            variant="caption"
            muted
            numeric
            numberOfLines={1}
            maxFontSizeMultiplier={LABEL_SCALE}
            testID={`hr-tick-${tick}`}
            style={{ position: 'absolute', left, width: tickW, textAlign: align }}>
            {formatClock(tick, day.tzOffsetS)}
          </AppText>
        ))}
      </View>
      {eveningNone}
      {statRow(
        <>
          <StatCell label={t('nightHr.statLowest')} value={bpm(lowest.hr)} testID="hr-stat-lowest" />
          <StatCell label={t('nightHr.statAverage')} value={bpm(average)} testID="hr-stat-average" />
          <StatCell label={t('nightHr.statHighest')} value={bpm(highest)} testID="hr-stat-highest" />
          {dipCell}
        </>,
      )}
      <AppText variant="caption" muted testID="hr-note">
        {t('nightHr.note')}
      </AppText>
    </Card>
  );
}

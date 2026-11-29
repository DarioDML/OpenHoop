import type { DayRecord } from '@openhoop/core';
import { useState, type ReactElement } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect } from 'react-native-svg';

import { useAppData } from '@/data/context';
import { mainNightSpan } from '@/data/dailyDerived';
import { eveningAwakeHr, nightHeartRate, type HeartRateScale } from '@/data/nightHeartRate';
import { useT } from '@/i18n/useT';
import { formatClock, formatNumber, formatSigned } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { WhyValue } from '@/ui/daily/bits';
import { MetricName } from '@/ui/explain/MetricName';
import { stageRuns } from '@/ui/Hypnogram';
import { Num } from '@/ui/Num';
import { ParityBadge } from '@/ui/ParityBadge';
import { PARITY } from '@/ui/parity';
import { stageColor } from '@/ui/StageSplit';
import { spacing, useTheme } from '@/ui/theme';

import { useNightHeartRate } from './useNightHeartRate';
import { useNightStages } from './useNightStages';

const BUCKET_S = 600;
const CHART_H = 120;
const PAD_Y = 10;
const SCALE_W = 30;
const LABEL_H = 14;
const STRIP_H = 8;
const TICK_W = 40;
const HOUR_S = 3600;
const EDGE_GAP_S = 2700;
const LABEL_SCALE = 1.2;

interface Plot {
  width: number;
  x: (t: number) => number;
  y: (hr: number) => number;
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

function ChartLabel({ text, left, top, color, align = 'left', testID }: { text: string; left: number; top: number; color: string; align?: 'left' | 'right'; testID?: string }): ReactElement {
  return (
    <AppText
      variant="caption"
      numeric
      numberOfLines={1}
      maxFontSizeMultiplier={LABEL_SCALE}
      color={color}
      testID={testID}
      style={{ position: 'absolute', top, left, textAlign: align, fontSize: 10, lineHeight: LABEL_H }}>
      {text}
    </AppText>
  );
}

function StatCell({ label, value, testID }: { label: ReactElement | string; value: ReactElement | string; testID: string }): ReactElement {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
      {typeof label === 'string' ? (
        <AppText variant="capSmall" color={colors.textMuted} numberOfLines={1} maxFontSizeMultiplier={LABEL_SCALE}>
          {label}
        </AppText>
      ) : (
        label
      )}
      {typeof value === 'string' ? (
        <Num size={20} testID={testID}>
          {value}
        </Num>
      ) : (
        value
      )}
    </View>
  );
}

export function NightHeartRateCard({ day }: { day: DayRecord }): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { days } = useAppData();
  const night = mainNightSpan(day);
  const heart = useNightHeartRate(night, BUCKET_S);
  const stages = useNightStages(day);
  const [width, setWidth] = useState(0);
  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);

  const index = days.findIndex((d) => d.day === day.day);
  const evening = eveningAwakeHr(days, day);
  const summary = nightHeartRate(heart.points, evening);
  const bpm = (value: number): string => formatNumber(value, 0, language);
  const dip = day.sleep.hrDip?.value ?? null;
  const dipText = dip === null ? null : dip < 0 ? formatSigned(dip, 0, language) : formatNumber(dip, 0, language);
  const dipTarget = { term: 'hrDip' as const, index, shown: { value: dipText, unit: t('unit.percent'), reason: day.sleep.hrDip?.reason ?? 'no-data' } };

  const from = night?.onset ?? 0;
  const to = (night?.offset ?? 0) + 1;
  const { lowest, average, highest, scale } = summary;
  const plotW = Math.max(0, width - SCALE_W);
  const plot = scale === null || plotW <= 0 ? null : plotOf(plotW, from, to, scale);
  const runs = stages.epochs.length > 0 ? stageRuns(stages.epochs) : [];

  const header = (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 }}>
        <AppText variant="cap" muted accessibilityRole="header">
          {t('metric.heartRate')}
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
      label={<MetricName target={dipTarget} label={t('nightHr.statDip')} variant="capSmall" numberOfLines={1} testID="hr-stat-dip-name" />}
      value={dipText === null ? <WhyValue target={dipTarget} testID="hr-stat-dip" /> : t('nightHr.dipValue', { value: dipText })}
      testID="hr-stat-dip"
    />
  );
  const statRow = (cells: ReactElement): ReactElement => (
    <View style={{ flexDirection: 'row', gap: spacing.sm, paddingTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border }}>{cells}</View>
  );

  if (night === null || (heart.loaded && lowest === null)) {
    return (
      <Card style={{ gap: spacing.md }} testID="card-hr">
        {header}
        <AppText variant="body" muted testID="hr-none">
          {t('sleepx.noHr')}
        </AppText>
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

  return (
    <Card style={{ gap: spacing.md }} testID="card-hr">
      {header}
      <View testID="chart-sleep-hr" onLayout={onLayout} accessible accessibilityRole="image" accessibilityLabel={a11y} style={{ height: CHART_H }}>
        {plot !== null ? (
          <>
            <Svg width={width} height={CHART_H}>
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
            {evening !== null ? (
              <ChartLabel text={t('nightHr.evening', { value: bpm(evening) })} left={plot.width * 0.35} top={plot.y(evening) - LABEL_H - 1} color={colors.warning} testID="hr-line-evening" />
            ) : null}
            <ChartLabel text={t('nightHr.asleep', { value: bpm(average) })} left={Math.max(0, plot.width * 0.6)} top={plot.y(average) + 2} color={colors.textMuted} testID="hr-line-asleep" />
            <ChartLabel
              text={t('nightHr.lowest', { value: bpm(lowest.hr), time: formatClock(lowest.t, day.tzOffsetS) })}
              left={Math.min(plot.x(lowest.t) + 8, Math.max(0, plot.width - 72))}
              top={Math.min(CHART_H - LABEL_H, plot.y(lowest.hr) + 2)}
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
        {plot !== null
          ? [from, ...hourTicks(from, to, day.tzOffsetS), to - 1].map((tick, i, all) => {
              const left = i === 0 ? 0 : i === all.length - 1 ? plot.width - TICK_W : plot.x(tick) - TICK_W / 2;
              return (
                <AppText
                  key={tick}
                  variant="caption"
                  muted
                  numeric
                  numberOfLines={1}
                  maxFontSizeMultiplier={LABEL_SCALE}
                  style={{ position: 'absolute', left, width: TICK_W, textAlign: i === 0 ? 'left' : i === all.length - 1 ? 'right' : 'center' }}>
                  {formatClock(tick, day.tzOffsetS)}
                </AppText>
              );
            })
          : null}
      </View>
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

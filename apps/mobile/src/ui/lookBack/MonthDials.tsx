import { memo, useMemo, type ReactElement } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { monthStart } from '@/data/lookBack/periods';
import type { MonthDial } from '@/data/lookBack/types';
import type { Language } from '@/data/types';
import { useT, type TFunction } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { LINE_RATIO } from './imageLayout';
import { DIAL_LABEL_GAP, DIAL_LEGEND_GAP, DIAL_ROW_GAP } from './storyFit';
import { monthShortLabel } from './storyText';
import { Num } from '@/ui/Num';
import { monthName } from '@/ui/load/trendText';
import { darkColors } from '@/ui/theme';
import { COUNTS_MS, DIAL_MS, DIAL_RINGS_MS, DIAL_STAGGER_MS, RUN_ARC_MS, span, useStoryDraw } from './useStoryMotion';

export interface DialPalette {
  ring: string;
  track: string;
  run: string;
  text: string;
}

export const DIAL_PALETTE: DialPalette = { ring: darkColors.accent, track: darkColors.ringTrack, run: darkColors.metric.streak, text: darkColors.text };
export const RUN_DIAL_PALETTE: DialPalette = { ring: darkColors.info, track: darkColors.ringTrack, run: darkColors.metric.streak, text: darkColors.textSoft };

export interface FixedDialText {
  count: number;
  month: number;
  legend: number;
  legendGap: number;
  rowGap: number;
  labelGap: number;
}

interface Props {
  dials: readonly MonthDial[];
  palette: DialPalette;
  variant: 'plain' | 'run';
  size: number;
  testID: string;
  perRow?: number;
  legend?: string;
  fixed?: FixedDialText;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

const STROKE_RATIO = 0.11;
const NUMBER_RATIO = 0.38;
const GAP_DEG = 2;
const DIM = 0.55;
const MUTED = 0.6;
const PER_ROW = 6;

function point(centre: number, radius: number, degrees: number): string {
  const rad = (degrees * Math.PI) / 180;
  return `${(centre + radius * Math.sin(rad)).toFixed(2)} ${(centre - radius * Math.cos(rad)).toFixed(2)}`;
}

function arcPath(centre: number, radius: number, from: number, to: number): string {
  return `M${point(centre, radius, from)}A${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${point(centre, radius, to)}`;
}

export interface Segment {
  kind: 'day' | 'run';
  from: number;
  to: number;
}

const MAX_ARC = 180;

function stretchesOf(days: readonly number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const day of days) {
    const last = out[out.length - 1];
    if (last !== undefined && last[1] === day - 1) last[1] = day;
    else out.push([day, day]);
  }
  return out;
}

function segmentsOfDays(kind: Segment['kind'], days: readonly number[], gaps: ReadonlySet<number>, step: number): Segment[] {
  return stretchesOf(days).flatMap(([first, last]) => {
    const from = (first - 1) * step + (gaps.has(first - 1) ? GAP_DEG : 0);
    const to = last * step - (gaps.has(last + 1) ? GAP_DEG : 0);
    const pieces = Math.max(1, Math.ceil((to - from) / MAX_ARC - 1e-9));
    const size = (to - from) / pieces;
    return Array.from({ length: pieces }, (_, index): Segment => ({ kind, from: from + index * size, to: from + (index + 1) * size }));
  });
}

export function dialSegments(dial: MonthDial, variant: 'plain' | 'run'): Segment[] {
  if (dial.counted === 0) return [];
  const gaps = new Set(dial.gaps);
  const step = 360 / dial.days;
  const measured = Array.from({ length: dial.counted }, (_, index) => dial.from + index).filter((day) => !gaps.has(day));
  const counted = new Set(measured);
  const run = variant === 'run' ? dial.run.filter((day) => counted.has(day)) : [];
  return [...segmentsOfDays('day', measured, gaps, step), ...segmentsOfDays('run', run, gaps, step)];
}

interface DialProps {
  dial: MonthDial;
  palette: DialPalette;
  variant: 'plain' | 'run';
  size: number;
  testID: string;
  label: string;
  order: number;
  fixed?: FixedDialText;
}

function Dial({ dial, palette, variant, size, testID, label, order, fixed }: DialProps): ReactElement {
  const draw = useStoryDraw();
  const stroke = Math.max(2, Math.round(size * STROKE_RATIO));
  const radius = (size - stroke) / 2;
  const centre = size / 2;
  const dimmed = variant === 'run';
  const outsideRun = dimmed && dial.run.length === 0;
  const countsAt = DIAL_RINGS_MS + (dimmed ? RUN_ARC_MS : 0);
  const counts = useMemo(() => (draw === null ? 1 : span(draw, countsAt, COUNTS_MS)), [draw, countsAt]);
  const paths = useMemo(
    () =>
      dialSegments(dial, variant).map((segment, index) => {
        const common = {
          d: arcPath(centre, radius, segment.from, segment.to),
          stroke: segment.kind === 'run' ? palette.run : palette.ring,
          strokeWidth: stroke,
          strokeLinecap: 'butt' as const,
          fill: 'none',
          opacity: segment.kind === 'day' && dimmed ? DIM : 1,
          testID: `${testID}-${dial.month}-${segment.kind}`,
        };
        if (draw === null) return <Path key={index} {...common} />;
        const length = (radius * Math.PI * (segment.to - segment.from)) / 180;
        const progress = segment.kind === 'run' ? span(draw, DIAL_RINGS_MS, RUN_ARC_MS) : span(draw, order * DIAL_STAGGER_MS, DIAL_MS);
        return (
          <AnimatedPath
            key={index}
            {...common}
            strokeDasharray={[length, length]}
            strokeDashoffset={progress.interpolate({ inputRange: [segment.from / 360, segment.to / 360], outputRange: [length, 0], extrapolate: 'clamp' })}
          />
        );
      }),
    [dial, variant, centre, radius, stroke, palette, dimmed, testID, draw, order],
  );
  return (
    <View style={styles.cell}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <Circle cx={centre} cy={centre} r={radius} stroke={palette.track} strokeWidth={stroke} fill="none" />
          {paths}
        </Svg>
        {dial.measured > 0 ? (
          <Animated.View style={[styles.centre, { opacity: counts }]} pointerEvents="none">
            <Num size={fixed?.count ?? Math.round(size * NUMBER_RATIO)} color={palette.text} maxFontSizeMultiplier={1} testID={`${testID}-${dial.month}-number`} style={outsideRun ? { opacity: MUTED } : undefined}>
              {dial.measured}
            </Num>
          </Animated.View>
        ) : null}
      </View>
      <AppText
        variant="label"
        color={palette.text}
        numberOfLines={1}
        adjustsFontSizeToFit
        style={fixed === undefined ? styles.month : [styles.month, { fontSize: fixed.month, lineHeight: fixed.month * LINE_RATIO, marginTop: fixed.labelGap }]}
        allowFontScaling={fixed === undefined}
        testID={`${testID}-${dial.month}-month`}
        maxFontSizeMultiplier={1.3}>
        {label}
      </AppText>
    </View>
  );
}

export function dialsSpoken(t: TFunction, language: Language, dials: readonly MonthDial[], variant: 'plain' | 'run'): string {
  const runDays = dials.reduce((sum, dial) => sum + dial.run.length, 0);
  const counted = dials.filter((dial) => dial.counted > 0).map((dial) => t('lookBack.dials.month', { month: monthName(monthStart(2000, dial.month), language), count: dial.measured }));
  const list = counted.length === 0 ? t('lookBack.dials.none') : counted.join(', ');
  return variant === 'run' && runDays > 0 ? t('lookBack.dials.labelRun', { days: runDays, list }) : t('lookBack.dials.label', { list });
}

function MonthDialsBody({ dials, palette, variant, size, testID, perRow = PER_ROW, legend: legendText, fixed }: Props): ReactElement {
  const { t, language } = useT();
  const runDays = dials.reduce((sum, dial) => sum + dial.run.length, 0);
  const label = dialsSpoken(t, language, dials, variant);
  const legend = legendText ?? (variant === 'run' && runDays > 0 ? t('lookBack.run.legend', { days: runDays }) : t('lookBack.dials.legend'));
  const rows = [dials.slice(0, perRow), dials.slice(perRow)].filter((row) => row.length > 0);
  return (
    <View accessible accessibilityLabel={label} testID={testID}>
      <AppText
        variant="label"
        color={palette.text}
        style={fixed === undefined ? styles.legend : [styles.legend, { fontSize: fixed.legend, lineHeight: fixed.legend * LINE_RATIO, marginBottom: fixed.legendGap }]}
        allowFontScaling={fixed === undefined}
        testID={`${testID}-legend`}>
        {legend}
      </AppText>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={[styles.row, rowIndex > 0 ? { marginTop: fixed?.rowGap ?? DIAL_ROW_GAP } : null]}>
          {row.map((dial) => (
            <Dial
              key={dial.month}
              dial={dial}
              palette={palette}
              variant={variant}
              size={size}
              testID={testID}
              label={monthShortLabel(dial.month, language)}
              order={dial.month - 1}
              fixed={fixed}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

export const MonthDials = memo(MonthDialsBody);

const styles = StyleSheet.create({
  legend: { marginBottom: DIAL_LEGEND_GAP },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  cell: { alignItems: 'center' },
  centre: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  month: { marginTop: DIAL_LABEL_GAP, textAlign: 'center' },
});

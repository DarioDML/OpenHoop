import type { ReactElement } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import type { MonthDial } from '@/data/lookBack/types';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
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

interface Props {
  dials: readonly MonthDial[];
  palette: DialPalette;
  variant: 'plain' | 'run';
  size: number;
  testID: string;
}

type MarkKind = 'day' | 'run' | 'gap';

interface Mark {
  day: number;
  kind: MarkKind;
  trimStart: boolean;
  trimEnd: boolean;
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

function marksOf(dial: MonthDial, showRun: boolean): Mark[] {
  if (dial.counted === 0) return [];
  const gaps = new Set(dial.gaps);
  const run = new Set(showRun ? dial.run : []);
  return Array.from({ length: dial.counted }, (_, index) => {
    const day = dial.from + index;
    const kind: MarkKind = gaps.has(day) ? 'gap' : run.has(day) ? 'run' : 'day';
    return { day, kind, trimStart: gaps.has(day - 1), trimEnd: gaps.has(day + 1) };
  });
}

interface DialProps {
  dial: MonthDial;
  palette: DialPalette;
  variant: 'plain' | 'run';
  size: number;
  testID: string;
  label: string;
  order: number;
}

function Dial({ dial, palette, variant, size, testID, label, order }: DialProps): ReactElement {
  const draw = useStoryDraw();
  const stroke = Math.max(2, Math.round(size * STROKE_RATIO));
  const radius = (size - stroke) / 2;
  const centre = size / 2;
  const step = 360 / dial.days;
  const dimmed = variant === 'run';
  const outsideRun = dimmed && dial.run.length === 0;
  const ring = span(draw, order * DIAL_STAGGER_MS, DIAL_MS);
  const runArc = span(draw, DIAL_RINGS_MS, RUN_ARC_MS);
  const countsAt = DIAL_RINGS_MS + (dimmed ? RUN_ARC_MS : 0);
  const counts = span(draw, countsAt, COUNTS_MS);
  const arc = (mark: Mark, progress: Animated.AnimatedInterpolation<number>, kind: string, colour: string, opacity: number, key: string): ReactElement => {
    const from = (mark.day - 1) * step + (mark.trimStart ? GAP_DEG : 0);
    const to = mark.day * step - (mark.trimEnd ? GAP_DEG : 0);
    const length = (radius * Math.PI * (to - from)) / 180;
    return (
      <AnimatedPath
        key={key}
        d={arcPath(centre, radius, from, to)}
        stroke={colour}
        strokeWidth={stroke}
        strokeLinecap="butt"
        fill="none"
        opacity={opacity}
        strokeDasharray={[length, length]}
        strokeDashoffset={progress.interpolate({ inputRange: [from / 360, to / 360], outputRange: [length, 0], extrapolate: 'clamp' })}
        testID={`${testID}-${dial.month}-${kind}`}
      />
    );
  };
  return (
    <View style={styles.cell}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <Circle cx={centre} cy={centre} r={radius} stroke={palette.track} strokeWidth={stroke} fill="none" />
          {marksOf(dial, dimmed).map((mark) => {
            if (mark.kind === 'gap') return arc(mark, ring, 'gap', palette.track, 1, `${mark.day}`);
            if (mark.kind === 'day') return arc(mark, ring, 'day', palette.ring, dimmed ? DIM : 1, `${mark.day}`);
            return [arc(mark, ring, 'base', palette.ring, DIM, `${mark.day}-base`), arc(mark, runArc, 'run', palette.run, 1, `${mark.day}`)];
          })}
        </Svg>
        {dial.measured > 0 ? (
          <Animated.View style={[styles.centre, { opacity: counts }]} pointerEvents="none">
            <Num size={Math.round(size * NUMBER_RATIO)} color={palette.text} maxFontSizeMultiplier={1} testID={`${testID}-${dial.month}-number`} style={outsideRun ? { opacity: MUTED } : undefined}>
              {dial.measured}
            </Num>
          </Animated.View>
        ) : null}
      </View>
      <AppText variant="label" color={palette.text} numberOfLines={1} adjustsFontSizeToFit style={styles.month} maxFontSizeMultiplier={1.3}>
        {label}
      </AppText>
    </View>
  );
}

export function MonthDials({ dials, palette, variant, size, testID }: Props): ReactElement {
  const { t, language } = useT();
  const runDays = dials.reduce((sum, dial) => sum + dial.run.length, 0);
  const counted = dials.filter((dial) => dial.counted > 0).map((dial) => t('lookBack.dials.month', { month: monthName(`2000-${dial.month.toString().padStart(2, '0')}-01`, language), count: dial.measured }));
  const list = counted.length === 0 ? t('lookBack.dials.none') : counted.join(', ');
  const label = variant === 'run' && runDays > 0 ? t('lookBack.dials.labelRun', { days: runDays, list }) : t('lookBack.dials.label', { list });
  const legend = variant === 'run' && runDays > 0 ? t('lookBack.run.legend', { days: runDays }) : t('lookBack.dials.legend');
  const rows = [dials.slice(0, PER_ROW), dials.slice(PER_ROW)];
  return (
    <View accessible accessibilityLabel={label} testID={testID}>
      <AppText variant="label" color={palette.text} style={styles.legend}>
        {legend}
      </AppText>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={[styles.row, rowIndex > 0 ? { marginTop: DIAL_ROW_GAP } : null]}>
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
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { marginBottom: DIAL_LEGEND_GAP },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  cell: { alignItems: 'center' },
  centre: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  month: { marginTop: DIAL_LABEL_GAP, textAlign: 'center' },
});

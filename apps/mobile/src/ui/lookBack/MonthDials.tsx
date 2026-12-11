import type { ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import type { MonthDial } from '@/data/lookBack/types';
import type { Language } from '@/data/types';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { monthShort } from '@/ui/readiness/format';
import { Num } from '@/ui/Num';
import { monthName } from '@/ui/load/trendText';
import { darkColors } from '@/ui/theme';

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

const STROKE_RATIO = 0.11;
const NUMBER_RATIO = 0.38;
const GAP_DEG = 2;
const DIM = 0.55;
const MUTED = 0.6;
const PER_ROW = 6;
const ROW_GAP = 8;

function point(centre: number, radius: number, degrees: number): string {
  const rad = (degrees * Math.PI) / 180;
  return `${(centre + radius * Math.sin(rad)).toFixed(2)} ${(centre - radius * Math.cos(rad)).toFixed(2)}`;
}

function arcPath(centre: number, radius: number, from: number, to: number): string {
  return `M${point(centre, radius, from)}A${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${point(centre, radius, to)}`;
}

function startsAtEnd(dial: MonthDial, first: boolean): boolean {
  if (!first || dial.counted >= dial.days) return false;
  const firstCounted = dial.days - dial.counted + 1;
  return dial.gaps.every((day) => day >= firstCounted);
}

function marksOf(dial: MonthDial, alignEnd: boolean, showRun: boolean): Mark[] {
  if (dial.counted === 0) return [];
  const from = alignEnd ? dial.days - dial.counted + 1 : 1;
  const gaps = new Set(dial.gaps);
  const run = new Set(showRun ? dial.run : []);
  return Array.from({ length: dial.counted }, (_, index) => {
    const day = from + index;
    const kind: MarkKind = gaps.has(day) ? 'gap' : run.has(day) ? 'run' : 'day';
    return { day, kind, trimStart: gaps.has(day - 1), trimEnd: gaps.has(day + 1) };
  });
}

function monthLabel(month: number, language: Language): string {
  const text = monthShort(`2000-${month.toString().padStart(2, '0')}-01`, language);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

interface DialProps {
  dial: MonthDial;
  alignEnd: boolean;
  palette: DialPalette;
  variant: 'plain' | 'run';
  size: number;
  testID: string;
  label: string;
}

function Dial({ dial, alignEnd, palette, variant, size, testID, label }: DialProps): ReactElement {
  const stroke = Math.max(2, Math.round(size * STROKE_RATIO));
  const radius = (size - stroke) / 2;
  const centre = size / 2;
  const step = 360 / dial.days;
  const dimmed = variant === 'run';
  const outsideRun = dimmed && dial.run.length === 0;
  return (
    <View style={styles.cell}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <Circle cx={centre} cy={centre} r={radius} stroke={palette.track} strokeWidth={stroke} fill="none" />
          {marksOf(dial, alignEnd, dimmed).map((mark) => {
            const from = (mark.day - 1) * step + (mark.trimStart ? GAP_DEG : 0);
            const to = mark.day * step - (mark.trimEnd ? GAP_DEG : 0);
            const colour = mark.kind === 'run' ? palette.run : mark.kind === 'gap' ? palette.track : palette.ring;
            return (
              <Path
                key={mark.day}
                d={arcPath(centre, radius, from, to)}
                stroke={colour}
                strokeWidth={stroke}
                strokeLinecap="butt"
                fill="none"
                opacity={mark.kind === 'day' && dimmed ? DIM : 1}
                testID={`${testID}-${dial.month}-${mark.kind}`}
              />
            );
          })}
        </Svg>
        {dial.measured > 0 ? (
          <View style={styles.centre} pointerEvents="none">
            <Num size={Math.round(size * NUMBER_RATIO)} color={palette.text} maxFontSizeMultiplier={1} testID={`${testID}-${dial.month}-number`} style={outsideRun ? { opacity: MUTED } : undefined}>
              {dial.measured}
            </Num>
          </View>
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
  const first = dials.findIndex((dial) => dial.counted > 0);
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
        <View key={rowIndex} style={[styles.row, rowIndex > 0 ? { marginTop: ROW_GAP } : null]}>
          {row.map((dial, index) => (
            <Dial
              key={dial.month}
              dial={dial}
              alignEnd={startsAtEnd(dial, rowIndex * PER_ROW + index === first)}
              palette={palette}
              variant={variant}
              size={size}
              testID={testID}
              label={monthLabel(dial.month, language)}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { marginBottom: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  cell: { alignItems: 'center' },
  centre: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  month: { marginTop: 2, textAlign: 'center' },
});

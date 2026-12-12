import { useState, type ReactElement } from 'react';
import { Animated, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, G, Line, Path } from 'react-native-svg';

import { formatMinutes } from '@/data/dailyDerived';
import { dayOfYear, daysInYear } from '@/data/lookBack/periods';
import type { KindTime } from '@/data/lookBack/types';
import { clockFromNoon } from '@/data/periodReport';
import { AppText } from '@/ui/AppText';
import { Num } from '@/ui/Num';
import { sparkPath } from '@/ui/Sparkline';
import { darkColors } from '@/ui/theme';

import { KIND_BAR } from './storyFit';
import { BAR_MS, BAR_STAGGER_MS, LINE_MS, span, useStoryDrawValue } from './useStoryMotion';

export interface ChartPalette {
  bar: string;
  highlight: string;
  line: string;
  text: string;
  muted: string;
  grid: string;
  hollow: string;
  series: readonly string[];
}

export function chartPalette(accent: string): ChartPalette {
  return {
    bar: accent,
    highlight: accent,
    line: accent,
    text: darkColors.text,
    muted: darkColors.textMuted,
    grid: darkColors.grid,
    hollow: darkColors.background,
    series: [darkColors.metric.load, darkColors.accent, darkColors.textFaint, darkColors.surface3],
  };
}

export function seriesColour(palette: ChartPalette, index: number): string {
  return palette.series[index % palette.series.length] ?? palette.bar;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const DIM = 0.45;
const LABEL_ROOM = 28;
const LABEL_SIZE = 18;
const LABEL_WIDTH = 56;
const LABEL_BOX = 40;
const MIN_BAR_PCT = 3;
const DOT_RADIUS = 5;
const Y_GUTTER = 48;
const PLOT_PAD = 8;
const TICK_STEP = 30;
const KIND_GAP = 4;

interface Box {
  width: number;
  height: number;
  onLayout: (event: LayoutChangeEvent) => void;
}

const SLOT_ALIGN = StyleSheet.create({
  first: { alignItems: 'flex-start' },
  middle: { alignItems: 'center' },
  last: { alignItems: 'flex-end' },
});

const TEXT_ALIGN = StyleSheet.create({
  first: { textAlign: 'left' },
  middle: { textAlign: 'center' },
  last: { textAlign: 'right' },
});

function useBox(width: number | undefined, height: number | undefined): Box {
  const [measured, setMeasured] = useState({ width: 0, height: 0 });
  return {
    width: width ?? measured.width,
    height: height ?? measured.height,
    onLayout: (event) => setMeasured({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height }),
  };
}

interface BarsProps {
  values: readonly (number | null)[];
  labels: readonly string[];
  highlight: number | null;
  highlightLabel: string;
  palette: ChartPalette;
  label: string;
}

export function StoryBars({ values, labels, highlight, highlightLabel, palette, label }: BarsProps): ReactElement {
  const top = Math.max(0, ...values.map((value) => value ?? 0));
  const draw = useStoryDrawValue();
  return (
    <View style={styles.fill} accessible accessibilityLabel={label}>
      <View style={[styles.barsRow, { paddingTop: LABEL_ROOM }]}>
        {values.map((value, index) => (
          <View key={index} style={styles.barSlot}>
            {index === highlight && value !== null ? (
              <View style={styles.pin}>
                <Num size={LABEL_SIZE} color={palette.text} maxFontSizeMultiplier={1} style={styles.pinText}>
                  {highlightLabel}
                </Num>
              </View>
            ) : null}
            {value === null || top === 0 ? null : (
              <Animated.View
                testID={`story-bar-${index}`}
                style={[
                  styles.bar,
                  { height: `${Math.max(MIN_BAR_PCT, (value / top) * 100)}%`, backgroundColor: index === highlight ? palette.highlight : palette.bar, opacity: index === highlight ? 1 : DIM },
                  { transform: [{ scaleY: span(draw, index * BAR_STAGGER_MS, BAR_MS) }], transformOrigin: 'bottom' },
                ]}
              />
            )}
          </View>
        ))}
      </View>
      <View style={styles.labelRow}>
        {values.map((_, index) => {
          const text = labels[index] ?? '';
          const edge = index === 0 ? 'first' : index === values.length - 1 ? 'last' : 'middle';
          return (
            <View key={index} style={[styles.labelSlot, SLOT_ALIGN[edge]]}>
              <AppText
                variant="caption"
                color={palette.muted}
                maxFontSizeMultiplier={1.3}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={1}
                style={text === '' ? styles.centred : [styles.fixedLabel, TEXT_ALIGN[edge]]}>
                {text}
              </AppText>
            </View>
          );
        })}
      </View>
    </View>
  );
}

interface Pin {
  index: number;
  label: string;
}

interface LineProps {
  values: readonly (number | null)[];
  endLabels: { first: string; last: string } | null;
  peak: Pin | null;
  palette: ChartPalette;
  label: string;
  axis?: readonly string[];
  width?: number;
  height?: number;
}

interface XY {
  x: number;
  y: number;
}

function pathPoints(segments: readonly string[]): XY[] {
  return segments.flatMap((segment) => [...segment.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((match) => ({ x: Number(match[1]), y: Number(match[2]) })));
}

function polylineLength(points: readonly XY[]): number {
  return points.reduce((sum, point, index) => {
    const before = points[index - 1];
    return before === undefined ? sum : sum + Math.hypot(point.x - before.x, point.y - before.y);
  }, 0);
}

function pinStyle(at: XY, width: number): { left: number; top: number } {
  return { left: Math.min(Math.max(0, at.x - LABEL_WIDTH / 2), Math.max(0, width - LABEL_WIDTH)), top: at.y + LABEL_ROOM - DOT_RADIUS - LABEL_SIZE - 12 };
}

export function StoryLine({ values, endLabels, peak, palette, label, axis, width, height }: LineProps): ReactElement {
  const box = useBox(width, height);
  const draw = useStoryDrawValue();
  const ready = box.width > 0 && box.height > LABEL_ROOM;
  const segments = ready ? sparkPath(values, box.width, box.height - LABEL_ROOM) : [];
  const points = pathPoints(segments);
  const present = values.flatMap((value, index) => (value === null ? [] : [index]));
  const at = (index: number): XY | undefined => points[present.indexOf(index)];
  const first = points[0];
  const last = points[points.length - 1];
  const peakAt = peak === null ? undefined : at(peak.index);
  const arrival = span(draw, LINE_MS * 0.75, LINE_MS * 0.25);
  return (
    <View style={width === undefined ? styles.fill : undefined} accessible accessibilityLabel={label}>
      <View style={height === undefined ? styles.fill : { height }} onLayout={width === undefined || height === undefined ? box.onLayout : undefined}>
        {ready ? (
          <>
            <Svg width={box.width} height={box.height}>
              <G y={LABEL_ROOM}>
                <Line x1={0} x2={box.width} y1={box.height - LABEL_ROOM - 1} y2={box.height - LABEL_ROOM - 1} stroke={palette.grid} strokeWidth={1} />
                {segments.map((d) => {
                  const length = Math.max(1, polylineLength(pathPoints([d])));
                  return (
                    <AnimatedPath
                      key={d}
                      d={d}
                      testID="story-line-path"
                      stroke={palette.line}
                      strokeWidth={2.5}
                      fill="none"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      strokeDasharray={[length, length]}
                      strokeDashoffset={span(draw, 0, LINE_MS, length, 0)}
                    />
                  );
                })}
                {endLabels !== null && first !== undefined ? <AnimatedCircle testID="story-line-first" cx={first.x} cy={first.y} r={DOT_RADIUS} fill={palette.hollow} stroke={palette.line} strokeWidth={2} opacity={arrival} /> : null}
                {endLabels !== null && last !== undefined ? <AnimatedCircle testID="story-line-last" cx={last.x} cy={last.y} r={DOT_RADIUS} fill={palette.line} opacity={arrival} /> : null}
                {peakAt === undefined ? null : <AnimatedCircle testID="story-line-peak" cx={peakAt.x} cy={peakAt.y} r={DOT_RADIUS} fill={palette.line} opacity={arrival} />}
              </G>
            </Svg>
            {endLabels !== null && first !== undefined ? <PinLabel text={endLabels.first} at={pinStyle(first, box.width)} palette={palette} /> : null}
            {endLabels !== null && last !== undefined ? <PinLabel text={endLabels.last} at={pinStyle(last, box.width)} palette={palette} /> : null}
            {peak !== null && peakAt !== undefined ? <PinLabel text={peak.label} at={pinStyle(peakAt, box.width)} palette={palette} /> : null}
          </>
        ) : null}
      </View>
      {axis === undefined ? null : <AxisRow labels={axis} palette={palette} />}
    </View>
  );
}

function PinLabel({ text, at, palette }: { text: string; at: { left: number; top: number }; palette: ChartPalette }): ReactElement {
  return (
    <View pointerEvents="none" style={[styles.floating, at]}>
      <Num size={LABEL_SIZE} color={palette.text} maxFontSizeMultiplier={1} style={styles.pinText}>
        {text}
      </Num>
    </View>
  );
}

function AxisRow({ labels, palette }: { labels: readonly string[]; palette: ChartPalette }): ReactElement {
  return (
    <View style={styles.axis}>
      {labels.map((text, index) => (
        <AppText key={index} variant="caption" color={palette.muted} maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={1} style={styles.noShrink}>
          {text}
        </AppText>
      ))}
    </View>
  );
}

interface DotsProps {
  points: readonly { day: string; fromNoonMin: number }[];
  palette: ChartPalette;
  label: string;
  axis?: readonly string[];
  width?: number;
  height?: number;
}

export function StoryDots({ points, palette, label, axis, width, height }: DotsProps): ReactElement {
  const box = useBox(width, height);
  const ready = box.width > Y_GUTTER && box.height > 0 && points.length > 0;
  const values = points.map((p) => p.fromNoonMin);
  const low = Math.floor(Math.min(...values) / TICK_STEP) * TICK_STEP;
  const spread = Math.max(TICK_STEP, Math.ceil(Math.max(...values) / TICK_STEP) * TICK_STEP - low);
  const ticks = [low, low + spread / 2, low + spread];
  const plotWidth = box.width - Y_GUTTER - PLOT_PAD;
  const plotHeight = box.height - 2 * PLOT_PAD;
  const yAt = (value: number): number => PLOT_PAD + ((value - low) / spread) * plotHeight;
  const firstDay = points[0]?.day ?? '';
  return (
    <View style={width === undefined ? styles.fill : undefined} accessible accessibilityLabel={label}>
      <View style={height === undefined ? styles.fill : { height }} onLayout={width === undefined || height === undefined ? box.onLayout : undefined}>
        {ready ? (
          <>
            <Svg width={box.width} height={box.height}>
              {ticks.map((tick) => (
                <Line key={tick} x1={Y_GUTTER} x2={box.width} y1={yAt(tick)} y2={yAt(tick)} stroke={palette.grid} strokeWidth={1} />
              ))}
              {points.map((p) => (
                <Circle key={p.day} testID="story-dot" cx={Y_GUTTER + (dayOfYear(p.day) / daysInYear(Number(firstDay.slice(0, 4)))) * plotWidth} cy={yAt(p.fromNoonMin)} r={3} fill={palette.highlight} />
              ))}
            </Svg>
            {ticks.map((tick) => (
              <View key={tick} pointerEvents="none" style={[styles.floating, { left: 0, top: yAt(tick) - 9, width: Y_GUTTER - 6 }]}>
                <AppText variant="caption" color={palette.muted} maxFontSizeMultiplier={1.3}>
                  {formatMinutes(clockFromNoon(tick))}
                </AppText>
              </View>
            ))}
          </>
        ) : null}
      </View>
      {axis === undefined ? null : (
        <View style={styles.dotsAxis}>
          <AxisRow labels={axis} palette={palette} />
        </View>
      )}
    </View>
  );
}

interface KindProps {
  kinds: readonly KindTime[];
  palette: ChartPalette;
  label: string;
}

export function KindBar({ kinds, palette, label }: KindProps): ReactElement {
  const total = kinds.reduce((sum, kind) => sum + kind.seconds, 0);
  return (
    <View accessible accessibilityLabel={label} style={styles.kinds}>
      {total === 0
        ? null
        : kinds.map((kind, index) => <View key={kind.kind} testID={`story-kind-${index}`} style={[styles.kind, { flexGrow: kind.seconds, backgroundColor: seriesColour(palette, index) }]} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  barsRow: { flex: 1, flexDirection: 'row', alignItems: 'flex-end' },
  barSlot: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 2 },
  bar: { width: '100%', borderRadius: 4, minHeight: 3 },
  pin: { width: 0, alignItems: 'center', marginBottom: 4 },
  pinText: { width: LABEL_WIDTH, textAlign: 'center' },
  labelSlot: { flex: 1, alignItems: 'center' },
  labelRow: { flexDirection: 'row', marginTop: 6 },
  centred: { textAlign: 'center' },
  noShrink: { flexShrink: 0 },
  fixedLabel: { flexShrink: 0, width: LABEL_BOX },
  floating: { position: 'absolute' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  dotsAxis: { paddingLeft: Y_GUTTER },
  kinds: { flexDirection: 'row', height: KIND_BAR, gap: KIND_GAP },
  kind: { flexBasis: 0, borderRadius: 6 },
});

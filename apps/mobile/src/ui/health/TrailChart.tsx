import { useState, type ReactElement } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { AppText } from '@/ui/AppText';
import { Num } from '@/ui/Num';
import { useTheme } from '@/ui/theme';

export interface TrailTick {
  slot: number;
  text: string;
  strong: boolean;
  end: boolean;
}

interface Props {
  slots: number;
  values: ReadonlyArray<number | null>;
  ghostTo: number | null;
  example?: boolean;
  faded?: boolean;
  ticks: readonly TrailTick[];
  format: (value: number) => string;
  label: string;
  title: string;
  titleBelowZero: string;
  zeroLabel: string;
  testID?: string;
}

const HEIGHT = 210;
const TOP = 24;
const BOTTOM = 14;
const GRID_X = 36;
const LEFT = 50;
const RIGHT = 22;
const STEP = 0.5;
const LABEL_BOX = 100;
const CLEAR = 4;
const NEAR = 10;
const ABOVE = 8;

export const TRAIL_VALUE_BOX = { width: 44, height: 26 } as const;

export interface ValueSpot {
  left: number;
  top: number;
  side: 'left' | 'right';
}

export function valueSpot(x: number, y: number, width: number): ValueSpot {
  const { width: w, height: h } = TRAIL_VALUE_BOX;
  const minLeft = GRID_X + CLEAR;
  const maxLeft = Math.max(minLeft, width - w);
  if (y - ABOVE - h >= 0) return { left: Math.min(maxLeft, Math.max(minLeft, x + 13 - w)), top: y - ABOVE - h, side: 'left' };
  const top = Math.max(0, y - h + 2);
  if (x - NEAR - w >= minLeft) return { left: x - NEAR - w, top, side: 'left' };
  return { left: Math.min(maxLeft, x + NEAR), top, side: 'right' };
}

function gridValues(lo: number, hi: number): number[] {
  const all: number[] = [];
  for (let g = Math.ceil(lo / STEP) * STEP; g <= hi + 1e-9; g += STEP) all.push(Number(g.toFixed(1)));
  if (all.length <= 3) return all;
  const middle = all[Math.floor(all.length / 2)];
  const first = all[0];
  const last = all[all.length - 1];
  return [first, middle, last].filter((g): g is number => g !== undefined);
}

interface Point {
  slot: number;
  value: number;
}

function runsOf(values: ReadonlyArray<number | null>): Point[][] {
  const runs: Point[][] = [];
  let current: Point[] = [];
  values.forEach((value, slot) => {
    if (value === null) {
      if (current.length > 0) runs.push(current);
      current = [];
    } else current.push({ slot, value });
  });
  if (current.length > 0) runs.push(current);
  return runs;
}

export function TrailChart({ slots, values, ghostTo, example = false, faded = false, ticks, format, label, title, titleBelowZero, zeroLabel, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);
  const id = (suffix: string): string | undefined => (testID === undefined ? undefined : `${testID}-${suffix}`);

  const runs = runsOf(values);
  const points = runs.flat();
  const numbers = points.map((p) => p.value);
  const empty = numbers.length === 0;
  const showNumbers = !example && !empty;
  const lo = empty ? 0 : Math.min(...numbers) - 0.25;
  const top = empty ? 1 : Math.max(lo + 0.9, Math.max(...numbers) + 0.3);
  const hi = showNumbers && lo <= 0 ? Math.max(top, 0.1) : top;
  const zero = showNumbers && lo <= 0 && hi >= 0;
  const plot = HEIGHT - TOP - BOTTOM;
  const x = (slot: number): number => (slots <= 1 ? width / 2 : LEFT + (slot / (slots - 1)) * (width - LEFT - RIGHT));
  const y = (value: number): number => TOP + plot - ((value - lo) / (hi - lo)) * plot;
  const at = (p: Point): string => `${x(p.slot).toFixed(1)} ${y(p.value).toFixed(1)}`;
  const grid = gridValues(lo, hi);
  const ink = example ? colors.textFaint : colors.positive;
  const last = points[points.length - 1];
  const lines = runs.map((run) => run.map((p, i) => `${i === 0 ? 'M' : 'L'}${at(p)}`).join(' '));
  const gaps = runs.slice(1).flatMap((run, i) => {
    const previous = runs[i] ?? [];
    const before = previous[previous.length - 1];
    const after = run[0];
    return before === undefined || after === undefined ? [] : [`M${at(before)} L${at(after)}`];
  });
  const ghostFrom = last === undefined ? `${x(0).toFixed(1)} ${y((lo + hi) / 2).toFixed(1)}` : at(last);
  const ghost = ghostTo === null || (last !== undefined && ghostTo <= last.slot) ? null : `M${ghostFrom} H${x(ghostTo).toFixed(1)}`;
  const opacity = faded ? 0.5 : example ? 0.6 : 1;
  const spot = last === undefined ? null : valueSpot(x(last.slot), y(last.value), width);
  const dashed = { fill: 'none', stroke: colors.textFaint, strokeWidth: 2, strokeDasharray: '4 5', strokeLinecap: 'round' } as const;

  return (
    <View style={{ gap: 4 }} testID={testID}>
      <AppText variant="caption" muted style={{ fontWeight: '600' }} testID={id('title')}>
        {zero ? titleBelowZero : title}
      </AppText>
      <View onLayout={onLayout} style={{ height: HEIGHT }} accessible accessibilityRole="image" accessibilityLabel={label} testID={id('plot')}>
        {width === 0 ? null : (
          <>
            <Svg width={width} height={HEIGHT}>
              {grid.map((g) => (
                <Line key={g} x1={GRID_X} x2={width} y1={y(g)} y2={y(g)} stroke={colors.grid} strokeWidth={1} />
              ))}
              {zero ? <Line x1={GRID_X} x2={width} y1={y(0)} y2={y(0)} stroke={colors.borderStrong} strokeWidth={1} testID={id('zero')} /> : null}
              {gaps.map((d) => (
                <Path key={`gap-${d}`} d={d} {...dashed} opacity={opacity} testID={id('gap')} />
              ))}
              {ghost === null ? null : <Path d={ghost} {...dashed} testID={id('ghost')} />}
              {lines.map((d) => (
                <Path key={d} d={d} fill="none" stroke={ink} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" opacity={opacity} testID={id('line')} />
              ))}
              {showNumbers && last !== undefined ? <Circle cx={x(last.slot)} cy={y(last.value)} r={6} fill={ink} opacity={opacity} testID={id('now')} /> : null}
            </Svg>
            {showNumbers
              ? grid.map((g) => (
                  <View key={g} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ position: 'absolute', left: 0, top: y(g) - 12, height: 24, justifyContent: 'center' }}>
                    <AppText variant="caption" muted numeric>
                      {format(g)}
                    </AppText>
                  </View>
                ))
              : null}
            {zero ? (
              <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ position: 'absolute', left: GRID_X + CLEAR, top: y(0) + 2 }}>
                <AppText variant="caption" muted>
                  {zeroLabel}
                </AppText>
              </View>
            ) : null}
            {showNumbers && spot !== null ? (
              <View
                importantForAccessibility="no-hide-descendants"
                accessibilityElementsHidden
                style={{ position: 'absolute', left: spot.left, top: spot.top, width: TRAIL_VALUE_BOX.width, alignItems: spot.side === 'left' ? 'flex-end' : 'flex-start', opacity: faded ? 0.5 : 1 }}>
                <Num size={20} testID={id('value')}>
                  {last === undefined ? '' : format(last.value)}
                </Num>
              </View>
            ) : null}
          </>
        )}
      </View>
      {ticks.length === 0 ? null : (
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <AppText variant="caption" style={{ opacity: 0 }}>
            {' '}
          </AppText>
          {width === 0
            ? null
            : ticks.map((tick) => (
                <View
                  key={`${tick.slot}-${tick.text}`}
                  style={tick.end ? { position: 'absolute', right: 0, top: 0 } : { position: 'absolute', top: 0, left: x(tick.slot) - LABEL_BOX / 2, width: LABEL_BOX, alignItems: 'center' }}>
                  <AppText variant="caption" muted={!tick.strong}>
                    {tick.text}
                  </AppText>
                </View>
              ))}
        </View>
      )}
    </View>
  );
}

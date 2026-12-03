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

function gridValues(lo: number, hi: number): number[] {
  const all: number[] = [];
  for (let g = Math.ceil(lo / STEP) * STEP; g <= hi + 1e-9; g += STEP) all.push(Number(g.toFixed(1)));
  if (all.length <= 3) return all;
  const middle = all[Math.floor(all.length / 2)];
  const first = all[0];
  const last = all[all.length - 1];
  return [first, middle, last].filter((g): g is number => g !== undefined);
}

export function TrailChart({ slots, values, ghostTo, example = false, faded = false, ticks, format, label, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);

  const points = values.flatMap((v, i) => (v === null ? [] : [{ slot: i, value: v }]));
  const numbers = points.map((p) => p.value);
  const empty = numbers.length === 0;
  const lo = empty ? 0 : Math.min(...numbers) - 0.25;
  const hi = empty ? 1 : Math.max(lo + 0.9, Math.max(...numbers) + 0.3);
  const plot = HEIGHT - TOP - BOTTOM;
  const x = (slot: number): number => (slots <= 1 ? width / 2 : LEFT + (slot / (slots - 1)) * (width - LEFT - RIGHT));
  const y = (value: number): number => TOP + plot - ((value - lo) / (hi - lo)) * plot;
  const grid = gridValues(lo, hi);
  const ink = example ? colors.textFaint : colors.positive;
  const last = points[points.length - 1];
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.slot).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  const ghostFrom = last === undefined ? { x: x(0), y: y((lo + hi) / 2) } : { x: x(last.slot), y: y(last.value) };
  const ghost = ghostTo === null || (last !== undefined && ghostTo <= last.slot) ? null : `M${ghostFrom.x.toFixed(1)} ${ghostFrom.y.toFixed(1)} H${x(ghostTo).toFixed(1)}`;
  const opacity = faded ? 0.5 : example ? 0.6 : 1;
  const showNumbers = !example && !empty;
  const valueTop = last === undefined ? 0 : y(last.value) - 34 < 0 ? y(last.value) + 10 : y(last.value) - 34;

  return (
    <View style={{ gap: 4 }} testID={testID}>
      <View onLayout={onLayout} style={{ height: HEIGHT }} accessible accessibilityRole="image" accessibilityLabel={label} testID={testID === undefined ? undefined : `${testID}-plot`}>
        {width === 0 ? null : (
          <>
            <Svg width={width} height={HEIGHT}>
              {grid.map((g) => (
                <Line key={g} x1={GRID_X} x2={width} y1={y(g)} y2={y(g)} stroke={colors.grid} strokeWidth={1} />
              ))}
              {ghost === null ? null : <Path d={ghost} fill="none" stroke={colors.textFaint} strokeWidth={2} strokeDasharray="4 5" strokeLinecap="round" testID={testID === undefined ? undefined : `${testID}-ghost`} />}
              <Path d={line} fill="none" stroke={ink} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" opacity={opacity} />
              {showNumbers && last !== undefined ? <Circle cx={x(last.slot)} cy={y(last.value)} r={6} fill={ink} opacity={opacity} testID={testID === undefined ? undefined : `${testID}-now`} /> : null}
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
            {showNumbers && last !== undefined ? (
              <View
                importantForAccessibility="no-hide-descendants"
                accessibilityElementsHidden
                style={{ position: 'absolute', right: Math.max(0, width - x(last.slot) - 13), top: valueTop, opacity: faded ? 0.5 : 1 }}>
                <Num size={20} testID={testID === undefined ? undefined : `${testID}-value`}>
                  {format(last.value)}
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

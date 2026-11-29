import { useState, type ReactElement } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import type { HrvTrendPoint } from '@/data/recoveryFlags';
import { useTheme } from '@/ui/theme';

interface Props {
  points: readonly HrvTrendPoint[];
  showBand: boolean;
  label: string;
  height?: number;
  testID?: string;
}

const PAD_Y = 8;
const PAD_X = 6;
const BAND_ALPHA = '2E';

function runs<T>(items: readonly T[], keep: (item: T) => boolean): number[][] {
  const out: number[][] = [];
  let current: number[] = [];
  items.forEach((item, i) => {
    if (keep(item)) current.push(i);
    else if (current.length > 0) {
      out.push(current);
      current = [];
    }
  });
  if (current.length > 0) out.push(current);
  return out;
}

export function TrendBandChart({ points, showBand, label, height = 132, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);

  const values = points.flatMap((p) => [p.meanMs, ...(showBand ? [p.lowMs, p.highMs] : [])]).filter((v): v is number => v !== null);
  const lo = values.length === 0 ? 0 : Math.min(...values);
  const hi = values.length === 0 ? 1 : Math.max(...values);
  const pad = Math.max((hi - lo) * 0.15, 1);
  const min = lo - pad;
  const span = hi + pad - min;
  const plotH = height - PAD_Y * 2;
  const x = (i: number): number => (points.length <= 1 ? width / 2 : PAD_X + (i / (points.length - 1)) * (width - PAD_X * 2));
  const y = (v: number): number => PAD_Y + plotH - ((v - min) / span) * plotH;

  const bandPaths = showBand
    ? runs(points, (p) => p.lowMs !== null && p.highMs !== null).map((run) => {
        const top = run.map((i) => `${x(i).toFixed(1)},${y(points[i]?.highMs ?? 0).toFixed(1)}`);
        const bottom = [...run].reverse().map((i) => `${x(i).toFixed(1)},${y(points[i]?.lowMs ?? 0).toFixed(1)}`);
        return `M${[...top, ...bottom].join(' L')} Z`;
      })
    : [];
  const linePaths = runs(points, (p) => p.meanMs !== null).map((run) => `M${run.map((i) => `${x(i).toFixed(1)},${y(points[i]?.meanMs ?? 0).toFixed(1)}`).join(' L')}`);
  let lastIndex = -1;
  points.forEach((p, i) => {
    if (p.meanMs !== null) lastIndex = i;
  });
  const lastValue = lastIndex < 0 ? null : (points[lastIndex]?.meanMs ?? null);

  return (
    <View onLayout={onLayout} style={{ height }} accessible accessibilityRole="image" accessibilityLabel={label} testID={testID}>
      {width === 0 ? null : (
        <Svg width={width} height={height}>
          <Line x1={0} y1={0.5} x2={width} y2={0.5} stroke={colors.grid} />
          <Line x1={0} y1={height - 0.5} x2={width} y2={height - 0.5} stroke={colors.grid} />
          {bandPaths.map((d) => (
            <Path key={d} d={d} fill={`${colors.info}${BAND_ALPHA}`} />
          ))}
          {linePaths.map((d) => (
            <Path key={d} d={d} fill="none" stroke={colors.text} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {lastValue === null ? null : <Circle cx={x(lastIndex)} cy={y(lastValue)} r={5} fill={colors.text} stroke={colors.surface} strokeWidth={2} />}
        </Svg>
      )}
    </View>
  );
}

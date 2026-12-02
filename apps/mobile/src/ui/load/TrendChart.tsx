import { useState, type ReactElement } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { AppText } from '@/ui/AppText';
import { useTheme } from '@/ui/theme';

export interface TrendSeries {
  data: readonly (number | null)[];
  color: string;
  dashed?: boolean;
  strokeWidth?: number;
}

interface Props {
  series: readonly TrendSeries[];
  labels: readonly string[];
  height: number;
  accessibilityLabel: string;
  dots?: 'end' | 'all';
  marks?: readonly number[];
  grid?: boolean;
  testID?: string;
}

const PAD = 6;

function finite(series: readonly TrendSeries[]): number[] {
  const out: number[] = [];
  for (const s of series) for (const v of s.data) if (v !== null && Number.isFinite(v)) out.push(v);
  return out;
}

function pathOf(data: readonly (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = '';
  let open = false;
  data.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      open = false;
      return;
    }
    d += `${open ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    open = true;
  });
  return d;
}

export function TrendChart({ series, labels, height, accessibilityLabel, dots, marks = [], grid = true, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const values = finite(series);
  const lo = values.length === 0 ? 0 : Math.min(...values);
  const hi = values.length === 0 ? 1 : Math.max(...values);
  const span = hi - lo || Math.max(1, Math.abs(hi) * 0.1);
  const min = lo - span * 0.15;
  const max = hi + span * 0.15;
  const count = Math.max(1, ...series.map((s) => s.data.length));
  const x = (i: number): number => (count <= 1 ? width / 2 : PAD + (i / (count - 1)) * (width - PAD * 2));
  const y = (v: number): number => PAD + (height - PAD * 2) * (1 - (v - min) / (max - min));
  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);
  const primary = series[series.length - 1];
  const lastIndex = primary === undefined ? -1 : primary.data.reduce<number>((at, v, i) => (v === null ? at : i), -1);
  const lastValue = primary === undefined || lastIndex < 0 ? null : (primary.data[lastIndex] ?? null);

  return (
    <View style={{ gap: 8 }} testID={testID}>
      <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} onLayout={onLayout} style={{ height }}>
        {width > 0 ? (
          <Svg width={width} height={height}>
            {grid ? [0.5, height / 2, height - 0.5].map((gy) => <Line key={gy} x1={0} y1={gy} x2={width} y2={gy} stroke={colors.border} strokeWidth={1} />) : null}
            {marks.map((i) => (
              <Line key={`mark-${i}`} x1={x(i)} y1={0} x2={x(i)} y2={height} stroke={colors.border} strokeWidth={1} strokeDasharray="3 5" />
            ))}
            {series.map((s, k) => (
              <Path
                key={k}
                d={pathOf(s.data, x, y)}
                fill="none"
                stroke={s.color}
                strokeWidth={s.strokeWidth ?? 2.5}
                strokeDasharray={s.dashed === true ? '6 4' : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {dots === 'all' && primary !== undefined
              ? primary.data.map((v, i) =>
                  v === null ? null : (
                    <Circle
                      key={`dot-${i}`}
                      cx={x(i)}
                      cy={y(v)}
                      r={i === lastIndex ? 6 : 4}
                      fill={i === lastIndex ? primary.color : colors.surface}
                      stroke={i === lastIndex ? colors.surface : primary.color}
                      strokeWidth={2}
                    />
                  ),
                )
              : null}
            {dots === 'end' && primary !== undefined && lastValue !== null ? (
              <Circle cx={x(lastIndex)} cy={y(lastValue)} r={5} fill={primary.color} stroke={colors.surface} strokeWidth={2} />
            ) : null}
            {marks.length > 0 && primary !== undefined
              ? [0, ...marks].map((i) => {
                  const v = primary.data[i] ?? null;
                  if (v === null) return null;
                  const start = i === 0;
                  return (
                    <Circle
                      key={`m-${i}`}
                      cx={x(i)}
                      cy={y(v)}
                      r={start ? 4 : 5}
                      fill={start ? colors.surface : primary.color}
                      stroke={start ? primary.color : colors.surface}
                      strokeWidth={2}
                    />
                  );
                })
              : null}
          </Svg>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }} testID={testID === undefined ? undefined : `${testID}-axis`}>
        {labels.map((label, i) => (
          <AppText key={`${label}-${i}`} variant="caption" muted numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ flexShrink: 1 }}>
            {label}
          </AppText>
        ))}
      </View>
    </View>
  );
}

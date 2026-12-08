import { useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { G, Line, Rect } from 'react-native-svg';

import { AppText } from './AppText';
import { SCRUB_DIM_OPACITY, useChartScrub } from './chartScrub';
import { radius, spacing, useTheme } from './theme';

export interface PairBar {
  a: number | null;
  b: number | null;
}

export interface PairTooltip {
  title: string;
  a: string;
  b: string;
}

interface Props {
  bars: readonly PairBar[];
  mode: 'stack' | 'group';
  colors: { a: string; b: string };
  names: { a: string; b: string };
  max?: number;
  height?: number;
  formatTick: (value: number) => string;
  labels: readonly string[];
  tooltip: (index: number) => PairTooltip;
  accessibilityLabel: string;
  testID?: string;
}

const AXIS_WIDTH = 36;
const GAP = 6;
const TIP_WIDTH = 150;
const ALL_LABELS_UP_TO = 7;

function Swatch({ color }: { color: string }) {
  return <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: color }} />;
}

export function PairBarChart({ bars, mode, colors: series, names, max, height = 150, formatTick, labels, tooltip, accessibilityLabel, testID }: Props) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const count = bars.length;
  const scrub = useChartScrub(count > 0, (px) => (width <= 0 ? null : Math.min(count - 1, Math.max(0, Math.floor((px / width) * count)))));
  const active = scrub.active;
  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);

  const peak = Math.max(
    max ?? 0,
    1,
    ...bars.map((bar) => (mode === 'stack' ? (bar.a ?? 0) + (bar.b ?? 0) : Math.max(bar.a ?? 0, bar.b ?? 0))),
  );
  const slot = count > 0 ? width / count : 0;
  const barW = Math.max(2, Math.min(28, slot - GAP));
  const halfW = Math.max(2, Math.min(14, (slot - GAP) / 2 - 1));
  const y = (value: number): number => (value / peak) * height;
  const opacity = (i: number): number => (active === null || active === i ? 1 : SCRUB_DIM_OPACITY);
  const tip = active === null ? null : tooltip(active);
  const tipLeft = active === null ? 0 : Math.min(Math.max(0, (active + 0.5) * slot - TIP_WIDTH / 2), Math.max(0, width - TIP_WIDTH));

  return (
    <View testID={testID} accessible accessibilityLabel={accessibilityLabel} style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', height }}>
        <View style={{ flex: 1 }} onLayout={onLayout} testID={testID ? `${testID}-plot` : undefined} {...scrub.handlers}>
          {width > 0 ? (
            <Svg width={width} height={height} pointerEvents="none">
              <Line x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} stroke={colors.grid} strokeWidth={1} />
              <Line x1={0} x2={width} y1={height / 2} y2={height / 2} stroke={colors.grid} strokeWidth={1} />
              {bars.map((bar, i) => {
                const center = (i + 0.5) * slot;
                if (mode === 'stack') {
                  const ha = y(bar.a ?? 0);
                  const hb = y(bar.b ?? 0);
                  return (
                    <G key={i}>
                      {ha > 0 ? <Rect x={center - barW / 2} y={height - ha} width={barW} height={ha} rx={3} fill={series.a} opacity={opacity(i)} /> : null}
                      {hb > 0 ? <Rect x={center - barW / 2} y={height - ha - hb} width={barW} height={hb} rx={3} fill={series.b} opacity={opacity(i)} /> : null}
                    </G>
                  );
                }
                const ha = y(bar.a ?? 0);
                const hb = y(bar.b ?? 0);
                return (
                  <G key={i}>
                    {ha > 0 ? <Rect x={center - halfW - 1} y={height - ha} width={halfW} height={ha} rx={3} fill={series.a} opacity={opacity(i)} /> : null}
                    {hb > 0 ? <Rect x={center + 1} y={height - hb} width={halfW} height={hb} rx={3} fill={series.b} opacity={opacity(i)} /> : null}
                  </G>
                );
              })}
              {active === null ? null : (
                <Line
                  testID={testID ? `${testID}-indicator` : undefined}
                  x1={(active + 0.5) * slot}
                  x2={(active + 0.5) * slot}
                  y1={0}
                  y2={height}
                  stroke={colors.text}
                  strokeWidth={2}
                />
              )}
            </Svg>
          ) : null}
          {tip === null ? null : (
            <View
              pointerEvents="none"
              testID={testID ? `${testID}-tip` : undefined}
              accessibilityLiveRegion="polite"
              style={{ position: 'absolute', top: 0, left: tipLeft, width: TIP_WIDTH, backgroundColor: colors.text, borderRadius: radius.sm, padding: spacing.sm, gap: 2 }}>
              <AppText variant="bodyStrong" color={colors.background}>
                {tip.title}
              </AppText>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Swatch color={series.a} />
                <AppText variant="label" color={colors.background} style={{ flex: 1 }}>
                  {names.a}
                </AppText>
                <AppText variant="label" numeric color={colors.background}>
                  {tip.a}
                </AppText>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Swatch color={series.b} />
                <AppText variant="label" color={colors.background} style={{ flex: 1 }}>
                  {names.b}
                </AppText>
                <AppText variant="label" numeric color={colors.background}>
                  {tip.b}
                </AppText>
              </View>
            </View>
          )}
        </View>
        <View style={{ width: AXIS_WIDTH, justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <AppText variant="caption" muted numeric>
            {formatTick(peak)}
          </AppText>
          <AppText variant="caption" muted numeric>
            {formatTick(peak / 2)}
          </AppText>
          <AppText variant="caption" muted numeric>
            {' '}
          </AppText>
        </View>
      </View>
      {count <= ALL_LABELS_UP_TO ? (
        <View style={{ flexDirection: 'row', paddingRight: AXIS_WIDTH }}>
          {labels.map((label, i) => (
            <AppText key={i} variant="caption" muted={active !== i} numeric style={{ flex: 1, textAlign: 'center' }}>
              {label}
            </AppText>
          ))}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingRight: AXIS_WIDTH }}>
          <AppText variant="caption" muted numeric>
            {labels[0] ?? ''}
          </AppText>
          <AppText variant="caption" muted numeric>
            {labels[count - 1] ?? ''}
          </AppText>
        </View>
      )}
    </View>
  );
}

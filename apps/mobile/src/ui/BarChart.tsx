import { memo, useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';

import { AppText } from './AppText';
import { SCRUB_DASH, SCRUB_DIM_OPACITY, useChartScrub } from './chartScrub';
import { useTheme } from './theme';

interface Props {
  data: ReadonlyArray<number | null>;
  height?: number;
  max?: number;
  formatTick: (value: number) => string;
  startLabel?: string;
  endLabel?: string;
  scrubLabel?: (index: number) => string;
  testID?: string;
}

const AXIS_WIDTH = 40;
const GAP = 3;

export const BarChart = memo(function BarChart({ data, height = 110, max, formatTick, startLabel, endLabel, scrubLabel, testID }: Props) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const scrub = useChartScrub(scrubLabel !== undefined && data.length > 0, (px) => (width <= 0 ? null : Math.min(data.length - 1, Math.max(0, Math.floor((px / width) * data.length)))));
  const active = scrub.active;
  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);

  const { top, bottom, span, barW, zeroY } = useMemo(() => {
    let hi = Math.max(max ?? 0, 1);
    let lo = 0;
    for (let i = 0; i < data.length; i++) {
      const v = data[i];
      if (v === null || v === undefined) continue;
      if (v > hi) hi = v;
      if (v < lo) lo = v;
    }
    const s = hi - lo;
    const bw = data.length > 0 ? Math.max(2, (width - GAP * (data.length - 1)) / data.length) : 0;
    return { top: hi, bottom: lo, span: s, barW: bw, zeroY: (hi / s) * height };
  }, [data, max, width, height]);

  return (
    <View testID={testID} style={{ gap: 4 }}>
      {scrubLabel !== undefined ? (
        <AppText variant="label" numeric muted={active === null} testID={testID ? `${testID}-scrub` : undefined} accessibilityLiveRegion="polite" style={{ minHeight: 18, paddingLeft: AXIS_WIDTH }}>
          {active === null ? ' ' : scrubLabel(active)}
        </AppText>
      ) : null}
      <View style={{ flexDirection: 'row', height }}>
        <View style={{ width: AXIS_WIDTH, justifyContent: 'space-between' }}>
          <AppText variant="caption" muted numeric>
            {formatTick(top)}
          </AppText>
          <AppText variant="caption" muted numeric>
            {formatTick(bottom)}
          </AppText>
        </View>
        <View style={{ flex: 1 }} onLayout={onLayout} testID={testID ? `${testID}-plot` : undefined} {...scrub.handlers}>
          {width > 0 ? (
            <Svg width={width} height={height} pointerEvents="none">
              <Line x1={0} x2={width} y1={zeroY} y2={zeroY} stroke={colors.grid} strokeWidth={1} />
              {data.map((v, i) => {
                if (v === null) return null;
                const h = Math.max(1, (Math.abs(v) / span) * height);
                const barY = v >= 0 ? zeroY - h : zeroY;
                const isLast = i === data.length - 1;
                return (
                  <Rect
                    key={i}
                    x={i * (barW + GAP)}
                    y={barY}
                    width={barW}
                    height={h}
                    rx={Math.min(3, barW / 2)}
                    fill={v >= 0 ? colors.accent : colors.negative}
                    opacity={active === null ? (isLast ? 1 : 0.6) : i === active ? 1 : SCRUB_DIM_OPACITY}
                  />
                );
              })}
              {active === null ? null : (
                <Line
                  testID={testID ? `${testID}-indicator` : undefined}
                  x1={active * (barW + GAP) + barW / 2}
                  x2={active * (barW + GAP) + barW / 2}
                  y1={0}
                  y2={height}
                  stroke={colors.textMuted}
                  strokeWidth={1}
                  strokeDasharray={SCRUB_DASH}
                />
              )}
            </Svg>
          ) : null}
        </View>
      </View>
      {(startLabel || endLabel) && (data.length <= 1 || startLabel === endLabel) ? (
        <View style={{ alignItems: 'center', paddingLeft: AXIS_WIDTH }} testID={testID ? `${testID}-x-single` : undefined}>
          <AppText variant="caption" muted>
            {endLabel ?? startLabel}
          </AppText>
        </View>
      ) : startLabel || endLabel ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: AXIS_WIDTH }}>
          <AppText variant="caption" muted>
            {startLabel}
          </AppText>
          <AppText variant="caption" muted>
            {endLabel}
          </AppText>
        </View>
      ) : null}
    </View>
  );
});

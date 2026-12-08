import { useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import { AppText } from './AppText';
import { flatDomain, type Clamp } from './chartScale';
import { SCRUB_DASH, scrubIndex, useChartScrub } from './chartScrub';
import { useTheme } from './theme';

interface Props {
  data: ReadonlyArray<number | null>;
  height?: number;
  formatTick: (value: number) => string;
  emptyLabel: string;
  startLabel?: string;
  endLabel?: string;
  minSpan?: number;
  color?: string;
  band?: { low: number | null; high: number | null } | null;
  domain?: { min: number; max: number } | null;
  guide?: number | null;
  clamp?: Clamp;
  scrubLabel?: (index: number) => string;
  testID?: string;
}

const AXIS_WIDTH = 40;
const PAD_Y = 8;
const PAD_X = 6;

export function LineChart({ data, height = 120, formatTick, emptyLabel, startLabel, endLabel, minSpan = 1, color, band = null, domain = null, guide = null, clamp = {}, scrubLabel, testID }: Props) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const values = data.filter((v): v is number => v !== null);
  const scrub = useChartScrub(scrubLabel !== undefined && values.length > 0, (px) => scrubIndex(px, width, data.length, PAD_X));

  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);

  if (values.length === 0) {
    return (
      <View style={{ height, alignItems: 'center', justifyContent: 'center' }} testID={testID}>
        <AppText variant="label" muted>
          {emptyLabel}
        </AppText>
      </View>
    );
  }

  const lineColor = color ?? colors.accent;
  const bandLow = band?.low ?? null;
  const bandHigh = band?.high ?? null;
  const lo = Math.min(...values, ...(bandLow === null ? [] : [bandLow]));
  const hi = Math.max(...values, ...(bandHigh === null ? [] : [bandHigh]));
  const pad = Math.max((hi - lo) * 0.15, (minSpan - (hi - lo)) / 2, 0);
  const flat = domain === null && hi === lo ? flatDomain(lo, minSpan, clamp) : null;
  const padMin = clamp.min !== undefined && lo >= clamp.min ? Math.max(clamp.min, lo - pad) : lo - pad;
  const padMax = clamp.max !== undefined && hi <= clamp.max ? Math.min(clamp.max, hi + pad) : hi + pad;
  const min = domain ? Math.min(domain.min, lo) : (flat?.min ?? padMin);
  const max = domain ? Math.max(domain.max, hi) : (flat?.max ?? padMax);
  const span = max - min || 1;
  const plotH = height - PAD_Y * 2;
  const x = (i: number): number => (data.length <= 1 ? width / 2 : PAD_X + (i / (data.length - 1)) * (width - PAD_X * 2));
  const y = (v: number): number => PAD_Y + plotH - ((v - min) / span) * plotH;

  const segments: string[] = [];
  let current = '';
  data.forEach((v, i) => {
    if (v === null) {
      if (current) segments.push(current);
      current = '';
    } else {
      current += `${current ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    }
  });
  if (current) segments.push(current);

  const lone = data.length > 40 ? data.map((v, i) => (v !== null && (data[i - 1] ?? null) === null && (data[i + 1] ?? null) === null ? i : -1)).filter((i) => i >= 0) : [];
  const lastIndex = data.length - 1 - [...data].reverse().findIndex((v) => v !== null);
  const lastValue = data[lastIndex] ?? null;
  const singleX = data.length <= 1 || (startLabel !== undefined && startLabel === endLabel);

  const active = scrub.active;
  const activeValue = active === null ? null : (data[active] ?? null);

  return (
    <View testID={testID} style={{ gap: 4 }}>
      {scrubLabel !== undefined ? (
        <AppText variant="label" numeric muted={active === null} testID={testID ? `${testID}-scrub` : undefined} accessibilityLiveRegion="polite" style={{ minHeight: 18, paddingLeft: AXIS_WIDTH }}>
          {active === null ? ' ' : scrubLabel(active)}
        </AppText>
      ) : null}
      <View style={{ flexDirection: 'row', height }}>
        <View style={{ width: AXIS_WIDTH, justifyContent: 'space-between', paddingVertical: 2 }}>
          <AppText variant="caption" muted numeric>
            {formatTick(max)}
          </AppText>
          <AppText variant="caption" muted numeric>
            {formatTick(min)}
          </AppText>
        </View>
        <View style={{ flex: 1 }} onLayout={onLayout} testID={testID ? `${testID}-plot` : undefined} {...scrub.handlers}>
          {width > 0 ? (
            <Svg width={width} height={height} pointerEvents="none">
              {[0, 0.5, 1].map((f) => (
                <Line key={f} x1={0} x2={width} y1={PAD_Y + plotH * f} y2={PAD_Y + plotH * f} stroke={colors.grid} strokeWidth={1} />
              ))}
              {band && (bandLow !== null || bandHigh !== null) ? (
                <Rect
                  testID={testID ? `${testID}-band` : undefined}
                  x={0}
                  y={y(bandHigh ?? max)}
                  width={width}
                  height={Math.max(2, y(bandLow ?? min) - y(bandHigh ?? max))}
                  fill={lineColor}
                  opacity={0.14}
                />
              ) : null}
              {guide !== null ? (
                <Line testID={testID ? `${testID}-guide` : undefined} x1={0} x2={width} y1={y(guide)} y2={y(guide)} stroke={colors.textMuted} strokeWidth={1} strokeDasharray="3 4" />
              ) : null}
              {segments.map((d) => (
                <Path key={d} d={d} stroke={lineColor} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
              ))}
              {data.length <= 40
                ? data.map((v, i) =>
                    v === null ? null : <Circle key={i} cx={x(i)} cy={y(v)} r={i === lastIndex ? 4.5 : 2} fill={lineColor} />,
                  )
                : lastValue !== null && <Circle cx={x(lastIndex)} cy={y(lastValue)} r={4.5} fill={lineColor} />}
              {lone.map((i) => {
                const v = data[i];
                return v === null || v === undefined ? null : <Circle key={`lone-${i}`} testID={testID ? `${testID}-point` : undefined} cx={x(i)} cy={y(v)} r={2.5} fill={lineColor} />;
              })}
              {active === null ? null : (
                <>
                  <Line testID={testID ? `${testID}-indicator` : undefined} x1={x(active)} x2={x(active)} y1={0} y2={height} stroke={colors.textMuted} strokeWidth={1} strokeDasharray={SCRUB_DASH} />
                  {activeValue === null ? null : <Circle cx={x(active)} cy={y(activeValue)} r={5} fill={lineColor} stroke={colors.background} strokeWidth={2} />}
                </>
              )}
            </Svg>
          ) : null}
        </View>
      </View>
      {singleX && (endLabel ?? startLabel) ? (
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
}

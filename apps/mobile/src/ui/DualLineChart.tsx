import { useState, type ReactElement } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { AppText } from './AppText';
import { SCRUB_DASH, nearestSeries, scrubIndex, seriesOpacity, useChartScrub } from './chartScrub';
import { radius, spacing, useTheme } from './theme';

export interface DualSeries {
  data: ReadonlyArray<number | null>;
  max: number;
  color: string;
  dots?: boolean;
}

interface Props {
  primary: DualSeries;
  secondary: DualSeries;
  labels: readonly string[];
  height?: number;
  accessibilityLabel: string;
  scrubLabel?: (index: number, series: DualSeriesKey) => string;
  testID?: string;
}

export type DualSeriesKey = 'primary' | 'secondary';

interface DualActive {
  index: number;
  series: DualSeriesKey;
}

const PAD = 5;
const MAX_DOTS = 14;

function isolated(data: ReadonlyArray<number | null>, i: number): boolean {
  return (data[i - 1] ?? null) === null && (data[i + 1] ?? null) === null;
}

function paths(data: ReadonlyArray<number | null>, x: (i: number) => number, y: (v: number) => number): string[] {
  const out: string[] = [];
  let current = '';
  data.forEach((v, i) => {
    if (v === null) {
      if (current) out.push(current);
      current = '';
      return;
    }
    current += `${current ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
  });
  if (current) out.push(current);
  return out;
}

export function DualLineChart({ primary, secondary, labels, height = 120, accessibilityLabel, scrubLabel, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const count = Math.max(primary.data.length, secondary.data.length);
  const x = (i: number): number => (count <= 1 ? width / 2 : PAD + (i / (count - 1)) * (width - PAD * 2));
  const yFor =
    (max: number) =>
    (v: number): number =>
      PAD + (height - PAD * 2) * (1 - Math.min(1, Math.max(0, v / (max || 1))));
  const series = [secondary, primary];
  const keys: readonly DualSeriesKey[] = ['secondary', 'primary'];
  const scrub = useChartScrub<DualActive>(scrubLabel !== undefined && count > 0, (px, py) => {
    const index = scrubIndex(px, width, count, PAD);
    if (index === null) return null;
    const ys = series.map((s) => {
      const v = s.data[index] ?? null;
      return v === null ? null : yFor(s.max)(v);
    });
    const nearest = nearestSeries(py, ys);
    return { index, series: nearest === null ? 'primary' : (keys[nearest] ?? 'primary') };
  });
  const active = scrub.active;
  const activeSeries = active === null ? null : keys.indexOf(active.series);
  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);
  const showAll = labels.length <= 7;

  return (
    <View testID={testID} style={{ gap: spacing.sm }}>
      {scrubLabel !== undefined ? (
        <AppText variant="label" numeric muted={active === null} testID={testID ? `${testID}-scrub` : undefined} accessibilityLiveRegion="polite" style={{ minHeight: 18 }}>
          {active === null ? ' ' : scrubLabel(active.index, active.series)}
        </AppText>
      ) : null}
      <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} style={{ height }} onLayout={onLayout} testID={testID ? `${testID}-plot` : undefined} {...scrub.handlers}>
        {width > 0 ? (
          <Svg width={width} height={height} pointerEvents="none">
            {[0.5, height / 2, height - 0.5].map((gy) => (
              <Line key={gy} x1={0} y1={gy} x2={width} y2={gy} stroke={colors.grid} strokeWidth={1} />
            ))}
            {series.map((s, si) => {
              const y = yFor(s.max);
              return paths(s.data, x, y).map((d, pi) => (
                <Path
                  key={`${si}-${pi}`}
                  testID={testID === undefined ? undefined : `${testID}.line.${si === 1 ? 'primary' : 'secondary'}.${pi}`}
                  d={d}
                  stroke={s.color}
                  strokeWidth={2}
                  fill="none"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  opacity={seriesOpacity(activeSeries, si)}
                />
              ));
            })}
            {series.map((s, si) => {
              const y = yFor(s.max);
              if (s.dots !== true || count > MAX_DOTS) {
                return s.data.map((v, i) =>
                  v === null || !isolated(s.data, i) ? null : (
                    <Circle
                      key={`${si}-point-${i}`}
                      testID={testID === undefined ? undefined : `${testID}.point.${si === 1 ? 'primary' : 'secondary'}.${i}`}
                      cx={x(i)}
                      cy={y(v)}
                      r={3}
                      fill={s.color}
                    />
                  ),
                );
              }
              return s.data.map((v, i) =>
                v === null ? null : (
                  <Circle
                    key={`${si}-dot-${i}`}
                    testID={testID === undefined ? undefined : `${testID}.dot.${si === 1 ? 'primary' : 'secondary'}.${i}`}
                    cx={x(i)}
                    cy={y(v)}
                    r={4}
                    fill={colors.surface}
                    stroke={s.color}
                    strokeWidth={2}
                    opacity={seriesOpacity(activeSeries, si)}
                  />
                ),
              );
            })}
            {active === null ? null : (
              <Line testID={testID ? `${testID}-indicator` : undefined} x1={x(active.index)} x2={x(active.index)} y1={0} y2={height} stroke={colors.textMuted} strokeWidth={1} strokeDasharray={SCRUB_DASH} />
            )}
            {active === null
              ? null
              : series.map((s, si) => {
                  const v = s.data[active.index] ?? null;
                  return v === null ? null : (
                    <Circle key={`active-${si}`} cx={x(active.index)} cy={yFor(s.max)(v)} r={5} fill={s.color} stroke={colors.background} strokeWidth={2} opacity={seriesOpacity(activeSeries, si)} />
                  );
                })}
          </Svg>
        ) : null}
      </View>
      {showAll ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {labels.map((label, i) => (
            <AppText key={`${label}-${i}`} variant="caption" muted>
              {label}
            </AppText>
          ))}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <AppText variant="caption" muted>
            {labels[0] ?? ''}
          </AppText>
          <AppText variant="caption" muted>
            {labels[labels.length - 1] ?? ''}
          </AppText>
        </View>
      )}
    </View>
  );
}

interface LegendItem {
  label: string;
  color: string;
  series?: ReadonlyArray<number | null>;
}

export function drawnLegend<T extends LegendItem>(items: readonly T[]): T[] {
  return items.filter((item) => item.series === undefined || item.series.some((v) => v !== null));
}

export function ChartLegend({ items, testID }: { items: readonly LegendItem[]; testID?: string }): ReactElement {
  return (
    <View testID={testID} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.sm }}>
      {drawnLegend(items).map((item) => (
        <View key={item.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: radius.sm / 3, backgroundColor: item.color }} />
          <AppText variant="caption" muted>
            {item.label}
          </AppText>
        </View>
      ))}
    </View>
  );
}

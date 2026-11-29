import { dayNumber, type CandidateMetric, type PreviewPoint } from '@openhoop/core/calculations';
import { useState, type ReactElement } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';

import { AppText } from '@/ui/AppText';
import { fonts, spacing, useTheme } from '@/ui/theme';

export const CHART_HEIGHT = 168;
const DOT_MAX_POINTS = 7;
const PAD = 6;
const READINESS_EDGES = [34, 67] as const;

interface Props {
  metric: CandidateMetric;
  points: readonly PreviewPoint[];
  windowDays: number;
  showReference: boolean;
  dimmed: boolean;
  bandLabels: { high: string; medium: string; low: string };
  axis: readonly [string, string, string];
  legend: { now: string; option: string; reference: string };
  accessibilityLabel: string;
}

type Field = 'inUse' | 'option' | 'reference';

interface Scale {
  y(value: number): number;
}

function readinessScale(): Scale {
  return { y: (v) => 164.8 - 1.6 * Math.min(100, Math.max(0, v)) };
}

function ownScale(points: readonly PreviewPoint[], fields: readonly Field[]): Scale {
  const values = points.flatMap((p) => fields.map((f) => p[f])).filter((v): v is number => v !== null);
  const lo = values.length === 0 ? 0 : Math.min(...values);
  const hi = values.length === 0 ? 1 : Math.max(...values);
  const span = hi - lo;
  const pad = span === 0 ? Math.max(Math.abs(lo) * 0.05, 1) : span * 0.1;
  const min = lo - pad;
  const max = hi + pad;
  return { y: (v) => PAD + (CHART_HEIGHT - PAD * 2) * (1 - (v - min) / (max - min)) };
}

function paths(points: readonly PreviewPoint[], field: Field, x: (day: string) => number, y: (v: number) => number): string[] {
  const out: string[] = [];
  let current = '';
  let previous: number | null = null;
  for (const point of points) {
    const value = point[field];
    const index = dayNumber(point.day);
    if (value === null || (previous !== null && index - previous > 1)) {
      if (current) out.push(current);
      current = '';
    }
    previous = index;
    if (value === null) continue;
    current += `${current ? 'L' : 'M'}${x(point.day).toFixed(1)} ${y(value).toFixed(1)}`;
  }
  if (current) out.push(current);
  return out;
}

function Swatch({ color, dashed }: { color: string; dashed: boolean }): ReactElement {
  if (!dashed) return <View style={{ width: 18, height: 3, borderRadius: 2, backgroundColor: color }} />;
  return (
    <Svg width={18} height={3}>
      <Line x1={0} y1={1.5} x2={18} y2={1.5} stroke={color} strokeWidth={2} strokeDasharray="4 3" />
    </Svg>
  );
}

export function PreviewChart({ metric, points, windowDays, showReference, dimmed, bandLabels, axis, legend, accessibilityLabel }: Props): ReactElement {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const last = points[points.length - 1];
  const start = last === undefined ? 0 : dayNumber(last.day) - windowDays + 1;
  const x = (day: string): number => (windowDays <= 1 ? width / 2 : ((dayNumber(day) - start) / (windowDays - 1)) * width);
  const fields: Field[] = showReference ? ['inUse', 'option', 'reference'] : ['inUse', 'option'];
  const scale = metric === 'readiness' ? readinessScale() : ownScale(points, fields);
  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);
  const line = (field: Field, color: string, strokeWidth: number, dash?: string): ReactElement[] =>
    paths(points, field, x, scale.y).map((d, i) => (
      <Path key={`${field}-${i}`} testID={`calc-chart-${field}-${i}`} d={d} stroke={color} strokeWidth={strokeWidth} strokeDasharray={dash} fill="none" strokeLinejoin="round" strokeLinecap="round" />
    ));
  const dots = (field: Field, color: string, r: number): ReactElement[] => {
    const shown = points.filter((p) => p[field] !== null);
    if (shown.length > DOT_MAX_POINTS) return [];
    return shown.map((p, i) => <Circle key={`${field}-${p.day}`} testID={`calc-chart-dot-${field}-${i}`} cx={x(p.day)} cy={scale.y(p[field] ?? 0)} r={r} fill={color} />);
  };
  const legendItems = [
    { label: legend.now, color: colors.textMuted, dashed: false },
    { label: legend.option, color: colors.accent, dashed: false },
    ...(showReference ? [{ label: legend.reference, color: colors.gold, dashed: true }] : []),
  ];

  return (
    <View style={{ gap: spacing.md }}>
      <View
        testID="calc-chart"
        accessible
        accessibilityRole="image"
        accessibilityLabel={accessibilityLabel}
        onLayout={onLayout}
        style={{ height: CHART_HEIGHT, opacity: dimmed ? 0.35 : 1 }}>
        {width > 0 ? (
          <Svg width={width} height={CHART_HEIGHT}>
            {metric === 'readiness' ? (
              <>
                {READINESS_EDGES.map((edge) => (
                  <Line key={edge} x1={0} y1={scale.y(edge)} x2={width} y2={scale.y(edge)} stroke={colors.borderStrong} strokeDasharray="3 5" />
                ))}
                {(
                  [
                    ['high', 88.5, bandLabels.high],
                    ['medium', 52.5, bandLabels.medium],
                    ['low', 16.5, bandLabels.low],
                  ] as const
                ).map(([band, at, label]) => (
                  <SvgText key={band} testID={`calc-chart-band-${band}`} x={width - 2} y={scale.y(at)} textAnchor="end" fill={colors.textMuted} fontSize={12} fontFamily={fonts.regular}>
                    {label}
                  </SvgText>
                ))}
              </>
            ) : null}
            {line('inUse', colors.textMuted, 2)}
            {showReference ? line('reference', colors.gold, 1.6, '2 4') : null}
            {line('option', colors.accent, 2.5)}
            {dots('inUse', colors.textMuted, 3)}
            {showReference ? dots('reference', colors.gold, 2.5) : null}
            {dots('option', colors.accent, 3.5)}
          </Svg>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}>
        {axis.map((label, i) => (
          <AppText key={`${label}-${i}`} variant="caption" muted>
            {label}
          </AppText>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.sm }}>
        {legendItems.map((item) => (
          <View key={item.label} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Swatch color={item.color} dashed={item.dashed} />
            <AppText variant="caption" soft>
              {item.label}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

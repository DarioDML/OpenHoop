import { useId, useState, type ReactElement } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Defs, Line, Pattern, Rect } from 'react-native-svg';

import type { SleepLine } from '@/data/sleepEditForm';
import { useT } from '@/i18n/useT';
import { formatClock } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { useTheme } from '@/ui/theme';

const TRACK_H = 40;
const BAR_INSET = 6;
const LABEL_STEP_S = 6 * 3_600;
const LABELS = 5;

interface Props {
  line: SleepLine;
  tzOffsetS: number;
  label: string;
  testID?: string;
}

export function NapSwatch({ width = 18, height = 12 }: { width?: number; height?: number }): ReactElement {
  const { colors } = useTheme();
  const id = `nap-swatch-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <Pattern id={id} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <Line x1={0} y1={0} x2={0} y2={6} stroke={colors.metric.sleep} strokeOpacity={0.45} strokeWidth={2} />
        </Pattern>
      </Defs>
      <Rect x={0.75} y={0.75} width={width - 1.5} height={height - 1.5} rx={3} fill={`url(#${id})`} stroke={colors.metric.sleep} strokeWidth={1.5} />
    </Svg>
  );
}

export function DaySleepLine({ line, tzOffsetS, label, testID }: Props): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const hatch = `nap-hatch-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const onLayout = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);
  const ticks = Array.from({ length: LABELS }, (_, i) => formatClock(line.start + i * LABEL_STEP_S, tzOffsetS));
  return (
    <View style={{ gap: 6 }} testID={testID}>
      <View accessible accessibilityRole="image" accessibilityLabel={label} onLayout={onLayout} style={{ height: TRACK_H, borderRadius: 8, backgroundColor: colors.surfaceAlt, overflow: 'hidden' }}>
        {width > 0 ? (
          <Svg width={width} height={TRACK_H}>
            <Defs>
              <Pattern id={hatch} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <Line x1={0} y1={0} x2={0} y2={6} stroke={colors.metric.sleep} strokeOpacity={0.45} strokeWidth={2} />
              </Pattern>
            </Defs>
            {line.segments.map((s) => {
              const x = s.from * width;
              const w = Math.max(3, (s.to - s.from) * width);
              return s.main ? (
                <Rect key={s.key} testID={`${testID ?? 'line'}-${s.key}`} x={x} y={BAR_INSET} width={w} height={TRACK_H - 2 * BAR_INSET} rx={6} fill={colors.metric.sleep} />
              ) : (
                <Rect
                  key={s.key}
                  testID={`${testID ?? 'line'}-${s.key}`}
                  x={x + 0.75}
                  y={BAR_INSET + 0.75}
                  width={Math.max(1.5, w - 1.5)}
                  height={TRACK_H - 2 * BAR_INSET - 1.5}
                  rx={6}
                  fill={`url(#${hatch})`}
                  stroke={colors.metric.sleep}
                  strokeWidth={1.5}
                />
              );
            })}
          </Svg>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {ticks.map((tick, i) => (
          <AppText key={`${tick}-${i}`} variant="caption" muted>
            {tick}
          </AppText>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 18, height: 12, borderRadius: 3, backgroundColor: colors.metric.sleep }} />
          <AppText variant="caption" soft>
            {t('editSleep.roleMainChip')}
          </AppText>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <NapSwatch />
          <AppText variant="caption" soft>
            {t('editSleep.roleNapChip')}
          </AppText>
        </View>
      </View>
    </View>
  );
}

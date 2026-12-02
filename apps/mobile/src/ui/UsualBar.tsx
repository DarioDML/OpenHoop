import type { ReactElement } from 'react';
import { View } from 'react-native';

import { USUAL_LEFT, USUAL_WIDTH, usualPosition, usualStatus, type UsualRange } from '@/data/usual';

import { AppText } from './AppText';
import { radius, useTheme } from './theme';

const TRACK = 8;
const DOT = 16;
const LIMIT_WIDTH = 64;

interface TrackProps {
  left: number;
  width: number;
  dot: number;
  outside: boolean;
  accessibilityLabel: string;
  surface?: string;
  testID?: string;
}

export function UsualTrack({ left, width, dot, outside, accessibilityLabel, surface, testID }: TrackProps): ReactElement {
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={{ height: TRACK, borderRadius: radius.pill, backgroundColor: colors.surface3, marginVertical: 5, marginHorizontal: DOT / 2 }}>
      <View style={{ position: 'absolute', top: 0, bottom: 0, left: `${left * 100}%`, width: `${width * 100}%`, borderRadius: radius.pill, backgroundColor: colors.textFaint }} />
      <View
        testID={testID === undefined ? undefined : `${testID}-dot`}
        style={{
          position: 'absolute',
          top: (TRACK - DOT) / 2,
          left: `${dot * 100}%`,
          width: DOT,
          height: DOT,
          marginLeft: -DOT / 2,
          borderRadius: radius.pill,
          backgroundColor: outside ? colors.text : colors.textSoft,
          borderWidth: 2,
          borderColor: surface ?? colors.surface,
        }}
      />
    </View>
  );
}

interface BarProps {
  value: number;
  usual: UsualRange;
  accessibilityLabel: string;
  limits?: { low: string; high: string };
  surface?: string;
  testID?: string;
}

/** Grey part: the wearer's usual range. Dot: this value. No colour for inside or outside. */
export function UsualBar({ value, usual, accessibilityLabel, limits, surface, testID }: BarProps): ReactElement {
  const status = usualStatus(value, usual);
  const bar = (
    <UsualTrack
      left={USUAL_LEFT}
      width={USUAL_WIDTH}
      dot={usualPosition(value, usual)}
      outside={status !== 'within'}
      accessibilityLabel={accessibilityLabel}
      surface={surface}
      testID={testID}
    />
  );
  if (limits === undefined) return bar;
  return (
    <View>
      {bar}
      <View style={{ height: 24, marginHorizontal: DOT / 2 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {([['low', USUAL_LEFT], ['high', USUAL_LEFT + USUAL_WIDTH]] as const).map(([end, at]) => (
          <AppText
            key={end}
            variant="label"
            soft
            numeric
            maxFontSizeMultiplier={1.4}
            testID={testID === undefined ? undefined : `${testID}-${end}`}
            style={{ position: 'absolute', left: `${at * 100}%`, width: LIMIT_WIDTH, marginLeft: -LIMIT_WIDTH / 2, textAlign: 'center', fontWeight: '600' }}>
            {limits[end]}
          </AppText>
        ))}
      </View>
    </View>
  );
}

import type { ReactElement } from 'react';
import { View } from 'react-native';

import { AppText } from '@/ui/AppText';
import { Num } from '@/ui/Num';
import { fonts, radius, useTheme } from '@/ui/theme';

import { HERO_TEXT, OWN_WEIGHT } from './fit';

const SIDE = 14;
const GAP = 8;
const LABEL_LETTER = 0.56;
const VALUE_LETTER = 0.46;
const MIN_SCALE = 0.75;

export interface Pill {
  label: string;
  value: string;
}

export function pillScale(pills: readonly Pill[], room: number, textScale: number): number {
  const fixed = pills.length * (2 * SIDE + GAP) + (pills.length - 1) * GAP;
  const text = pills.reduce((sum, { label, value }) => sum + label.length * HERO_TEXT.pillLabel.size * LABEL_LETTER + value.length * HERO_TEXT.pillValue.size * VALUE_LETTER, 0);
  return Math.max(MIN_SCALE, Math.min(textScale, (room - fixed) / text));
}

interface Props {
  pills: readonly Pill[];
  height: number;
  scale: number;
  testID?: string;
}

export function ExamplePills({ pills, height, scale, testID }: Props): ReactElement {
  const { colors, dark } = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', justifyContent: 'center', gap: GAP }}>
      {pills.map(({ label, value }) => (
        <View key={label} style={{ height, paddingHorizontal: SIDE, borderRadius: radius.pill, backgroundColor: dark ? colors.surfaceAlt : colors.surface, flexDirection: 'row', alignItems: 'center', gap: GAP }}>
          <AppText variant="label" muted allowFontScaling={false} style={{ fontFamily: fonts.regular, fontWeight: '400', fontSize: HERO_TEXT.pillLabel.size * scale, lineHeight: HERO_TEXT.pillLabel.line * scale }}>
            {label}
          </AppText>
          <Num size={HERO_TEXT.pillValue.size * scale} maxFontSizeMultiplier={1} style={OWN_WEIGHT}>
            {value}
          </Num>
        </View>
      ))}
    </View>
  );
}

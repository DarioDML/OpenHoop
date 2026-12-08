import type { ReactElement } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { isHidden, type StealthMetric } from '@/data/stealth';
import { useT } from '@/i18n/useT';

import { AppText } from './AppText';
import { Icon } from './Icon';
import { useRevealed } from './stealth/StealthReveal';
import { useTheme, type TypeVariant } from './theme';

export function useHidden(): (metric: StealthMetric) => boolean {
  const { userData } = useAppData();
  const revealed = useRevealed();
  const mode = userData.stealthMode;
  return (metric) => isHidden(mode, metric) && !revealed.includes(metric);
}

interface Props {
  size?: 'ring' | 'large' | 'inline';
  testID?: string;
}

const ICON: Readonly<Record<NonNullable<Props['size']>, number>> = { ring: 24, large: 36, inline: 24 };
const TEXT: Readonly<Record<NonNullable<Props['size']>, TypeVariant>> = { ring: 'ringCaption', large: 'ringLabel', inline: 'cardTitle' };

export function HiddenMark({ size = 'ring', testID }: Props): ReactElement {
  const { colors } = useTheme();
  const { t } = useT();
  const inline = size === 'inline';
  return (
    <View testID={testID} style={{ flexDirection: inline ? 'row' : 'column', alignItems: 'center', gap: inline ? 8 : 4 }}>
      <Icon name="eyeOff" color={colors.textMuted} size={ICON[size]} />
      <AppText variant={TEXT[size]} muted numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
        {t('stealth.hiddenShort')}
      </AppText>
    </View>
  );
}

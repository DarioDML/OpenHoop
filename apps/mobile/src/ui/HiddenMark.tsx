import type { ReactElement } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { isHidden, type StealthMetric } from '@/data/stealth';
import { useT } from '@/i18n/useT';

import { AppText } from './AppText';
import { Icon } from './Icon';
import { useTheme } from './theme';

export function useHidden(): (metric: StealthMetric) => boolean {
  const { userData } = useAppData();
  const mode = userData.stealthMode;
  return (metric) => isHidden(mode, metric);
}

interface Props {
  size?: 'ring' | 'large' | 'inline';
  testID?: string;
}

export function HiddenMark({ size = 'ring', testID }: Props): ReactElement {
  const { colors } = useTheme();
  const { t } = useT();
  const inline = size === 'inline';
  return (
    <View testID={testID} style={{ flexDirection: inline ? 'row' : 'column', alignItems: 'center', gap: inline ? 6 : 4 }}>
      <Icon name="eye" color={colors.textMuted} size={size === 'large' ? 28 : inline ? 16 : 20} />
      <AppText variant={size === 'large' ? 'bodyStrong' : 'label'} muted numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
        {t('stealth.hiddenShort')}
      </AppText>
    </View>
  );
}

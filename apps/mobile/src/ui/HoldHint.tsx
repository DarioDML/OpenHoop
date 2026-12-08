import { View } from 'react-native';

import { useT } from '@/i18n/useT';

import { AppText } from './AppText';
import { Icon } from './Icon';
import { spacing, useTheme } from './theme';

export function HoldHint({ testID }: { testID?: string }) {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }} testID={testID}>
      <Icon name="info" color={colors.textMuted} size={16} />
      <AppText variant="label" muted style={{ flex: 1 }}>
        {t('trends.holdHint')}
      </AppText>
    </View>
  );
}

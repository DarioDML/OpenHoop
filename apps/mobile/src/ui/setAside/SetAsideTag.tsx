import type { ReactElement } from 'react';
import { View } from 'react-native';

import { AppText } from '@/ui/AppText';
import { radius, useTheme } from '@/ui/theme';

export function SetAsideTag({ label, testID }: { label: string; testID?: string }): ReactElement {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.textMuted }}>
      <AppText variant="caption" soft style={{ fontWeight: '600' }}>
        {label}
      </AppText>
    </View>
  );
}

import { router, type Href } from 'expo-router';
import { Pressable } from 'react-native';

import { AppText } from './AppText';
import { Icon } from './Icon';
import { radius, spacing, useTheme } from './theme';

interface Props {
  label: string;
  href?: Href;
  testID?: string;
}

export function SearchButton({ label, href = '/find', testID }: Props) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="search"
      accessibilityLabel={label}
      onPress={() => router.push(href)}
      testID={testID}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        minHeight: 52,
        paddingHorizontal: spacing.lg,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: colors.borderStrong,
        backgroundColor: colors.surfaceAlt,
        opacity: pressed ? 0.7 : 1,
      })}>
      <Icon name="search" color={colors.textMuted} size={20} />
      <AppText variant="body" muted style={{ flex: 1 }}>
        {label}
      </AppText>
    </Pressable>
  );
}

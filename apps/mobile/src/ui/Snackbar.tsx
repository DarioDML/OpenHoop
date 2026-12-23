import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { isIos } from '@/lib/platform';

import { AppText } from './AppText';
import { Icon } from './Icon';
import { darkColors, lightColors, radius, spacing, useTheme } from './theme';
import { useAnnouncement } from './useAnnouncement';

interface Props {
  message: string;
  actionLabel: string;
  onAction: () => void;
  disabled?: boolean;
  /** Off when the message is already said elsewhere. */
  announce?: boolean;
  testID?: string;
}

/** A short confirmation with one way back, drawn in the other theme's colours so it stands apart from the page. */
export function Snackbar({ message, actionLabel, onAction, disabled = false, announce = true, testID }: Props): ReactElement {
  const { dark } = useTheme();
  const inverse = dark ? lightColors : darkColors;
  useAnnouncement(announce ? message : null);
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingVertical: spacing.sm,
        paddingLeft: 18,
        paddingRight: spacing.sm,
        borderRadius: radius.md,
        backgroundColor: inverse.surfaceAlt,
        shadowColor: darkColors.background,
        shadowOpacity: 0.5,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 12 },
        elevation: 8,
      }}>
      <AppText variant="label" color={inverse.text} accessibilityLiveRegion={isIos() ? undefined : 'polite'} style={{ flex: 1, minWidth: 0, fontWeight: '500' }}>
        {message}
      </AppText>
      <Pressable
        testID={testID === undefined ? undefined : `${testID}-action`}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onAction}
        style={{ minHeight: 44, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6, opacity: disabled ? 0.5 : 1 }}>
        <Icon name="undo" color={inverse.accent} size={18} strokeWidth={2} />
        <AppText variant="bodyStrong" color={inverse.accent} style={{ fontWeight: '700' }}>
          {actionLabel}
        </AppText>
      </Pressable>
    </View>
  );
}

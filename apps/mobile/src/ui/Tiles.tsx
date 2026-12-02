import type { Href } from 'expo-router';
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';
import { openTab } from '@/lib/openTab';

import { AppText, WordFitText } from './AppText';
import { Icon, type IconName } from './Icon';
import { radius, spacing, useTheme } from './theme';
import { useGuideTarget } from './guide/GuideProvider';
import type { TargetId } from './guide/targets';

interface BadgeProps {
  label: string;
  color: string;
  background: string;
}

function TileBadge({ label, color, background }: BadgeProps): ReactElement {
  return (
    <View style={{ position: 'absolute', top: 12, right: 10, paddingHorizontal: 7, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: background }}>
      <AppText variant="micro" color={color}>
        {label}
      </AppText>
    </View>
  );
}

export const ACTION_LABEL_LINES = 3;

interface ActionTileProps {
  icon: IconName;
  iconColor: string;
  label: string;
  href?: Href;
  onPress?: () => void;
  background?: string;
  size?: 'large' | 'small';
  badge?: BadgeProps;
  disabled?: boolean;
  accessibilityHint?: string;
  /** The name a live guide points at this tile by. */
  guide?: TargetId | null;
  testID?: string;
}

export function ActionTile({ icon, iconColor, label, href, onPress, background, size = 'small', badge, disabled = false, accessibilityHint, guide = null, testID }: ActionTileProps): ReactElement {
  const { colors } = useTheme();
  const guideRef = useGuideTarget(guide);
  const large = size === 'large';
  const press = onPress ?? (href === undefined ? undefined : () => openTab(href));
  return (
    <Pressable
      ref={guideRef}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled || press === undefined}
      onPress={press}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 0,
        minHeight: large ? 96 : 84,
        borderRadius: radius.md,
        backgroundColor: background ?? colors.surfaceAlt,
        paddingVertical: large ? 14 : spacing.md,
        paddingHorizontal: large ? 14 : 10,
        justifyContent: 'space-between',
        gap: spacing.sm,
        opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
      })}>
      <Icon name={icon} color={iconColor} size={large ? 24 : 22} />
      <WordFitText variant={large ? 'bodyStrong' : 'label'} numberOfLines={ACTION_LABEL_LINES} style={{ fontWeight: '600' }} testID={testID === undefined ? undefined : `${testID}-label`}>
        {label}
      </WordFitText>
      {badge === undefined ? null : <TileBadge {...badge} />}
    </Pressable>
  );
}

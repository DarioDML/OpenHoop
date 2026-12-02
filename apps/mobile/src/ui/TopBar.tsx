import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { useT } from '@/i18n/useT';
import { openTab } from '@/lib/openTab';

import { WordFitText } from './AppText';
import { Icon, type IconName } from './Icon';
import { useTheme } from './theme';

interface Props {
  title?: string;
  back?: boolean;
  onBack?: () => void;
  close?: boolean;
  right?: ReactNode;
  center?: ReactNode;
}


export function goBack(): void {
  if (router.canGoBack()) router.back();
  else openTab('/');
}

export function TopBar({ title, back = true, onBack, close = false, right, center }: Props) {
  const { colors } = useTheme();
  const { t } = useT();
  const leading = back || close;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, gap: 4 }}>
      {leading ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={close ? t('common.close') : t('common.back')}
          hitSlop={8}
          onPress={onBack ?? goBack}
          style={{ width: 44, height: 44, justifyContent: 'center' }}>
          <Icon name={close ? 'close' : 'back'} color={colors.text} strokeWidth={2} />
        </Pressable>
      ) : (
        <View style={{ width: 44 }} />
      )}
      <View style={{ flex: 1, alignItems: center === undefined ? 'flex-start' : 'center', minWidth: 0 }}>
        {center ?? (title ? (
          <WordFitText variant="screenTitle" accessibilityRole="header" numberOfLines={2} style={{ flexShrink: 1 }}>
            {title}
          </WordFitText>
        ) : null)}
      </View>
      <View style={{ minWidth: 44, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

interface IconButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  size?: number;
  disabled?: boolean;
  testID?: string;
}

export function IconButton({ icon, label, onPress, color, size = 22, disabled = false, testID }: IconButtonProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={disabled ? { disabled } : undefined}
      disabled={disabled}
      hitSlop={6}
      onPress={onPress}
      testID={testID}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
      <Icon name={icon} color={color ?? colors.textMuted} size={size} />
    </Pressable>
  );
}

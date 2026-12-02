import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { initialOf } from '@/data/userData';
import { useT } from '@/i18n/useT';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';
import { useLayout } from './layout';
import { radius, useTheme } from './theme';
import { goBack } from './TopBar';

function BatteryGlyph({ percent }: { percent: number }) {
  const { colors } = useTheme();
  const fill = Math.max(0, Math.min(100, percent)) / 100;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ width: 19, height: 11, borderRadius: 3, borderWidth: 1.5, borderColor: colors.textMuted, padding: 1.5 }}>
        <View style={{ width: `${fill * 100}%`, height: '100%', borderRadius: 1, backgroundColor: percent <= 15 ? colors.negative : colors.text }} />
      </View>
      <View style={{ width: 2, height: 4, marginLeft: 1, borderRadius: 1, backgroundColor: colors.textMuted }} />
    </View>
  );
}

export function BatteryChip() {
  const { colors } = useTheme();
  const { t } = useT();
  const { device } = useAppData();
  const { narrow } = useLayout();
  const percent = device.batteryPercent;
  const connectionColor =
    device.connection === 'connected' || device.connection === 'syncing' ? colors.positive : device.connection === 'connecting' ? colors.warning : colors.textFaint;
  const label = percent === null ? t('home.openBand') : `${t('home.battery', { percent })}. ${t('home.openBand')}`;
  return (
    <Pressable
      testID="battery-chip"
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push('/band')}
      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
      style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0, gap: narrow ? 4 : 6, minHeight: 44 }}>
      {percent === null ? (
        <Icon name="band" color={colors.textMuted} size={18} />
      ) : (
        <>
          <AppText variant="label" numeric muted numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} testID="battery-percent" style={{ fontWeight: '600' }}>
            {percent}%
          </AppText>
          <BatteryGlyph percent={percent} />
        </>
      )}
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: connectionColor }} />
    </Pressable>
  );
}

export function HeaderAvatar() {
  const { colors } = useTheme();
  const { t } = useT();
  const { userData } = useAppData();
  const initial = initialOf(userData.name);
  return (
    <Pressable
      testID="avatar"
      accessibilityRole="button"
      accessibilityLabel={t('home.openYou')}
      onPress={() => router.push('/you')}
      hitSlop={4}
      style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: colors.surface3, alignItems: 'center', justifyContent: 'center' }}>
      {initial !== null ? (
        <AppText variant="bodyStrong" testID="avatar-initial">
          {initial}
        </AppText>
      ) : (
        <Icon name="user" color={colors.textMuted} size={20} />
      )}
    </Pressable>
  );
}

interface HeaderButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  testID?: string;
}

export function HeaderButton({ icon, label, onPress, testID }: HeaderButtonProps) {
  const { colors } = useTheme();
  const { compact } = useLayout();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6, left: compact ? 6 : 0, right: compact ? 6 : 0 }}
      style={{ width: compact ? 32 : 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} color={colors.textMuted} size={20} />
    </Pressable>
  );
}

interface Props {
  title: string;
  back?: boolean;
  search?: boolean;
  right?: ReactNode;
}

export function AppHeader({ title, back = false, search = false, right }: Props) {
  const { colors } = useTheme();
  const { t } = useT();
  const { compact } = useLayout();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: compact ? 4 : 8 }}>
      {back ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.back')} hitSlop={8} onPress={goBack} style={{ width: 40, height: 44, justifyContent: 'center' }}>
          <Icon name="back" color={colors.text} strokeWidth={2} />
        </Pressable>
      ) : (
        <HeaderAvatar />
      )}
      <View style={{ flex: 1, flexShrink: 1, minWidth: 0, paddingHorizontal: 4, alignItems: 'flex-start' }}>
        <AppText
          variant="screenTitle"
          accessibilityRole="header"
          testID="app-header-title"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          style={{ flexShrink: 1, minWidth: 0 }}>
          {title}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0, gap: compact ? 2 : 4 }}>
        {right}
        {search ? <HeaderButton icon="search" label={t('home.find')} onPress={() => router.push('/find')} testID="header-search" /> : null}
        <BatteryChip />
      </View>
    </View>
  );
}

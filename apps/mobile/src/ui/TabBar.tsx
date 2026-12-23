import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { useGuideTarget } from '@/ui/guide/GuideProvider';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';
import { useLayout } from './layout';
import { PressScale } from './PressScale';
import { GradientFill } from './Screen';
import { radius, useBarColors } from './theme';

export const TABS = [
  { name: 'index', title: 'tabs.today', icon: 'home' },
  { name: 'sleep', title: 'tabs.sleep', icon: 'moon' },
  { name: 'training', title: 'tabs.training', icon: 'bolt' },
  { name: 'health', title: 'tabs.health', icon: 'heart' },
] as const satisfies readonly { name: string; title: TranslationKey; icon: IconName }[];

const TAB_ICONS: Readonly<Record<string, IconName>> = Object.fromEntries(TABS.map((tab) => [tab.name, tab.icon]));

export interface TabItem {
  key: string;
  name: string;
  label: string;
  focused: boolean;
}

const BAR_SIZES = {
  compact: { side: 12, coach: 56, plus: 46, bar: 60, lift: 12, gap: 8 },
  roomy: { side: 20, coach: 64, plus: 52, bar: 64, lift: 16, gap: 12 },
} as const;

export function tabBarFootprint(compact: boolean): number {
  const size = BAR_SIZES[compact ? 'compact' : 'roomy'];
  return size.lift + Math.max(size.bar, size.coach);
}

const SHADOW = { shadowOpacity: 0.45, shadowRadius: 16, shadowOffset: { width: 0, height: 12 }, elevation: 12 } as const;

export function TabBar({ state, descriptors, navigateToTab }: BottomTabBarProps) {
  const items: TabItem[] = state.routes.map((route, index) => {
    const title = descriptors[route.key]?.options.title;
    return { key: route.key, name: route.name, label: typeof title === 'string' ? title : route.name, focused: state.index === index };
  });
  return <TabBarView items={items} onSelect={navigateToTab} />;
}

export function TabBarView({ items, onSelect }: { items: readonly TabItem[]; onSelect: (key: string) => void }) {
  const bar = useBarColors();
  const { t } = useT();
  const insets = useSafeAreaInsets();
  const { compact } = useLayout();
  const size = BAR_SIZES[compact ? 'compact' : 'roomy'];
  const side = size.side;
  const coachSize = size.coach;
  const plusSize = size.plus;
  const barHeight = size.bar;
  const plusRef = useGuideTarget(['today.plus', 'tabBar.add']);

  const tab = (index: number) => {
    const item = items[index];
    if (!item) return null;
    const { focused, label } = item;
    const color = focused ? bar.active : bar.inactive;
    const onPress = (): void => {
      if (!focused) onSelect(item.key);
    };
    return (
      <PressScale
        key={item.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={label}
        testID={`tab-${item.name}`}
        onPress={onPress}
        style={{ flex: 1, minWidth: 44, alignItems: 'center', justifyContent: 'center', gap: 2, height: 56, paddingHorizontal: 2 }}>
        <Icon name={TAB_ICONS[item.name] ?? 'home'} color={color} fill={focused && item.name === 'index' ? color : 'none'} />
        <AppText
          variant="caption"
          color={color}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          maxFontSizeMultiplier={1.3}
          style={{ fontSize: 11, lineHeight: 14, fontWeight: focused ? '600' : '500', textAlign: 'center' }}>
          {label}
        </AppText>
      </PressScale>
    );
  };

  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', left: side, right: side, bottom: insets.bottom + size.lift, flexDirection: 'row', alignItems: 'center', gap: size.gap }}>
      <View
        accessibilityRole="tablist"
        style={{
          flex: 1,
          height: barHeight,
          borderRadius: radius.pill,
          backgroundColor: bar.surface,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-around',
          paddingHorizontal: 4,
          ...SHADOW,
          shadowColor: bar.shadow,
        }}>
        {tab(0)}
        {tab(1)}
        <PressScale
          ref={plusRef}
          accessibilityRole="button"
          accessibilityLabel={t('a11y.actionCenter')}
          testID="tab-action-center"
          onPress={() => router.push('/action-center')}
          style={{ width: plusSize, height: plusSize, marginHorizontal: 2, borderRadius: radius.pill, backgroundColor: bar.plus, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="plus" color={bar.plusIcon} strokeWidth={2.5} />
        </PressScale>
        {tab(2)}
        {tab(3)}
      </View>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={t('a11y.coach')}
        testID="tab-coach"
        onPress={() => router.push('/coach')}
        style={{ width: coachSize, height: coachSize, borderRadius: radius.pill, padding: 3, overflow: 'hidden', ...SHADOW, shadowColor: bar.shadow }}>
        <GradientFill id="coach-ring" from={bar.coachFrom} to={bar.coachTo} angle="diagonal" />
        <View style={{ flex: 1, borderRadius: radius.pill, backgroundColor: bar.coachSurface, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="coach" color={bar.coachIcon} size={compact ? 22 : 26} />
        </View>
      </PressScale>
    </View>
  );
}

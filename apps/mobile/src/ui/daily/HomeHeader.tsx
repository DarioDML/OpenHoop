import type { DayRecord } from '@openhoop/core';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { addDays, wearStreak } from '@/data/derived';
import { formatLongDay, indexOfDay } from '@/data/dailyDerived';
import { useT } from '@/i18n/useT';
import { todayIso } from '@/lib/format';
import { unreadCount } from '@/lib/notificationPlan';
import { AppText } from '@/ui/AppText';
import { BatteryChip, HeaderAvatar } from '@/ui/AppHeader';
import { Icon } from '@/ui/Icon';
import { useLayout } from '@/ui/layout';
import { radius, useTheme } from '@/ui/theme';

interface Props {
  days: readonly DayRecord[];
  index: number;
}

export function ChevronButton({ direction, enabled, onPress, label }: { direction: 'prev' | 'next'; enabled: boolean; onPress: () => void; label: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={`day-${direction}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      hitSlop={{ left: 6, right: 6 }}
      style={{ width: 32, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={direction === 'prev' ? 'back' : 'chevronRight'} color={enabled ? colors.textMuted : colors.textFaint} size={18} strokeWidth={2} />
    </Pressable>
  );
}

export function HomeHeader({ days, index }: Props) {
  const { colors } = useTheme();
  const { t, language } = useT();
  const { inbox } = useAppData();
  const { compact } = useLayout();
  const unread = unreadCount(inbox);
  const day = days[index];
  if (!day) return null;
  const isToday = index === days.length - 1;
  const streak = wearStreak(days);
  const prevDay = addDays(day.day, -1);
  const nextDay = addDays(day.day, 1);
  const hasPrev = indexOfDay(days, prevDay) >= 0;
  const hasNext = indexOfDay(days, nextDay) >= 0;
  const goDay = (target: string, targetIsToday: boolean): void => {
    if (targetIsToday) router.replace('/');
    else router.replace(`/day/${target}`);
  };
  const dayLabel = day.day === todayIso(new Date()) ? t('common.today') : formatLongDay(day.day, language);
  const side = compact ? { flexGrow: 1, flexShrink: 0 } : { flex: 1 };

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: compact ? 4 : 6 }}>
      <View style={{ ...side, flexDirection: 'row', alignItems: 'center', gap: compact ? 6 : 8 }}>
        <HeaderAvatar />
        {streak > 0 ? (
          <View
            testID="streak-chip"
            accessible
            accessibilityLabel={t('home.streak', { count: streak })}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 28, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt }}>
            <Icon name="flame" color={colors.metric.streak} size={14} strokeWidth={2} />
            <AppText variant="label" numeric style={{ fontWeight: '600' }}>
              {streak}
            </AppText>
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0, gap: 2 }}>
        <ChevronButton direction="prev" enabled={hasPrev} label={t('home.previousDay')} onPress={() => (isToday ? router.push(`/day/${prevDay}`) : goDay(prevDay, false))} />
        <Pressable
          testID="day-label"
          accessibilityRole="button"
          accessibilityLabel={`${dayLabel}. ${t('home.pickDay')}`}
          onPress={() => router.push('/home/date-picker')}
          style={{ minHeight: 44, maxWidth: 140, flexShrink: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center' }}>
          <AppText variant="screenTitle" testID="day-label-text" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ flexShrink: 1, letterSpacing: 2.7 }}>
            {dayLabel}
          </AppText>
        </Pressable>
        <ChevronButton direction="next" enabled={hasNext} label={t('home.nextDay')} onPress={() => goDay(nextDay, indexOfDay(days, nextDay) === days.length - 1)} />
      </View>
      <View style={{ ...side, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: compact ? 4 : 6 }}>
        <Pressable
          testID="bell"
          accessibilityRole="button"
          accessibilityLabel={unread > 0 ? t('home.notif.bellUnread', { count: unread }) : t('home.notifications')}
          onPress={() => router.push('/home/notifications')}
          hitSlop={{ left: 6, right: 6 }}
          style={{ width: 32, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="bell" color={colors.textMuted} size={20} />
          {unread > 0 ? (
            <View
              testID="bell-badge"
              style={{
                position: 'absolute',
                top: 6,
                right: -4,
                minWidth: 16,
                height: 16,
                paddingHorizontal: 3,
                borderRadius: radius.pill,
                backgroundColor: colors.accent,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              <AppText variant="caption" numeric color={colors.accentOn} style={{ fontWeight: '700', fontSize: 10, lineHeight: 12 }}>
                {unread > 9 ? '9+' : unread}
              </AppText>
            </View>
          ) : null}
        </Pressable>
        <BatteryChip />
      </View>
    </View>
  );
}

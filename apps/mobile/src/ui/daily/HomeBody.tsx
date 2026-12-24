import type { DayRecord } from '@openhoop/core';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData, useLive, useSyncProgress } from '@/data/context';
import type { HomeSection } from '@/data/userData';
import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { FlagNotice } from '@/ui/FlagNotice';
import { DeviceStateCard } from '@/ui/manage/DeviceStateCard';
import { pickDeviceState } from '@/ui/manage/deviceState';
import { Icon } from '@/ui/Icon';
import { NoticeCard } from '@/ui/NoticeCard';
import { Num } from '@/ui/Num';
import { SyncBanner } from '@/ui/SyncBanner';
import { spacing, useTheme } from '@/ui/theme';

import { StandOutCard } from '@/ui/standOut/StandOutCard';

import { SectionTitle } from './bits';
import { FirstWeekCard } from './FirstWeekCard';
import { CoachPill, DashboardGrid, MorningBriefCard, MyDayCard, StressCard, TonightCard, VitalsCard, WeekCard } from './cards';
import { GuideTarget } from '@/ui/guide/GuideProvider';
import { UpdateBanner } from '@/ui/update/UpdateBanner';
import { UpdateOfferCard } from '@/ui/update/UpdateOfferCard';
import { WhatsNewSheet } from '@/ui/update/WhatsNewSheet';

interface Props {
  days: readonly DayRecord[];
  index: number;
}

export function Notices({ day }: { day: DayRecord }) {
  const { device, days } = useAppData();
  const syncProgress = useSyncProgress();
  const state = pickDeviceState({ device, days, syncProgress, nowS: Math.floor(Date.now() / 1000) });
  return (
    <>
      <SyncBanner />
      <NoticeCard />
      {state !== null && state !== 'syncing' ? <DeviceStateCard /> : null}
      <FlagNotice flags={day.flags} />
    </>
  );
}

export function LiveHeartRateCard() {
  const { startLive, stopLive } = useAppData();
  const live = useLive();
  const { t, language } = useT();
  const { colors } = useTheme();
  const waiting = !live.active && live.waiting === true;
  const on = live.active || waiting;
  return (
    <Card testID="card-live" style={{ gap: spacing.md }}>
      <Pressable
        testID="live-open"
        accessibilityRole="link"
        accessibilityLabel={t('today.live')}
        onPress={() => router.push('/health/heart-rate')}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginVertical: -10 }}>
        <AppText variant="cardTitle" style={{ flexShrink: 1 }}>
          {t('today.live')}
        </AppText>
        <Icon name="chevronRight" size={16} color={colors.textMuted} />
      </Pressable>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.md }}>
        <Num size={44} unit={t('unit.bpm')} unitSize={20} unitColor={colors.textMuted} testID="live-value">
          {live.active && live.heartRate !== null ? formatNumber(live.heartRate, 0, language) : '–'}
        </Num>
        <Button
          label={on ? t('today.liveStop') : t('today.liveStart')}
          variant={on ? 'secondary' : 'primary'}
          compact
          onPress={() => void (on ? stopLive() : startLive())}
          testID="live-toggle"
        />
      </View>
      <AppText variant="label" muted>
        {waiting ? t('activity.live.waiting') : !live.active ? t('today.liveIdle') : live.lastRrMs !== null ? t('today.liveRr', { value: live.lastRrMs }) : t('today.liveWaiting')}
      </AppText>
    </Card>
  );
}

export function HomeBody({ days, index }: Props) {
  const { t } = useT();
  const { userData } = useAppData();
  const day = days[index];
  if (!day) return null;
  const sections: Record<HomeSection, ReactNode> = {
    summary: (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
        <GuideTarget id="today.vitals">
          <VitalsCard days={days} index={index} />
        </GuideTarget>
        <StressCard days={days} index={index} />
      </View>
    ),
    brief: <MorningBriefCard days={days} index={index} />,
    stoodOut: <StandOutCard days={days} index={index} />,
    coach: <CoachPill />,
    live: <LiveHeartRateCard />,
    myDay: <MyDayCard days={days} index={index} />,
    week: <WeekCard days={days} index={index} />,
    tonight: <TonightCard days={days} index={index} />,
    dashboard: (
      <>
        <SectionTitle
          title={t('home.dashboard')}
          links={[
            { label: t('home.allMetrics'), onPress: () => router.push('/find'), testID: 'link-all-metrics' },
            { label: t('common.edit'), onPress: () => router.push('/home/customize'), testID: 'link-edit-dashboard' },
          ]}
        />
        <DashboardGrid days={days} index={index} />
      </>
    ),
  };
  return (
    <>
      <Notices day={day} />
      <UpdateBanner />
      <UpdateOfferCard />
      <WhatsNewSheet />
      <FirstWeekCard days={days} index={index} />
      {userData.homeSections.map((section) => (
        <View key={section} style={{ gap: spacing.md }}>
          {sections[section]}
        </View>
      ))}
      <Button variant="tertiary" icon="edit" label={t('home.customizeHome')} onPress={() => router.push('/home/customize')} testID="link-customize-home" />
    </>
  );
}

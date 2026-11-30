import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler } from 'react-native';

import { useAppData } from '@/data/context';
import { indexOfDay } from '@/data/dailyDerived';
import { useViewBounds, useViewRange } from '@/data/ViewRangeProvider';
import { useT } from '@/i18n/useT';
import { formatAgo } from '@/lib/format';
import { Hero } from '@/ui/daily/Hero';
import { HomeBody } from '@/ui/daily/HomeBody';
import { HomeHeader, TODAY_RANGES } from '@/ui/daily/HomeHeader';
import { PastDayBanner, PastDayBody } from '@/ui/daily/PastDay';
import { EmptyState } from '@/ui/EmptyState';
import { Screen } from '@/ui/Screen';
import { SyncBanner } from '@/ui/SyncBanner';
import { NoticeCard } from '@/ui/NoticeCard';
import { DeviceStateCard } from '@/ui/manage/DeviceStateCard';

function useBackToLatest(past: boolean, toLatest: () => void): void {
  useEffect(() => {
    if (!past) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack()) return false;
      toLatest();
      return true;
    });
    return () => subscription.remove();
  }, [past, toLatest]);
}

export default function HomeScreen() {
  const { days, device, userData, sync } = useAppData();
  const { t } = useT();
  const [refreshing, setRefreshing] = useState(false);
  const view = useViewRange(TODAY_RANGES);
  const { latest } = useViewBounds();
  const { setDay } = view;
  const toLatest = useCallback((): void => setDay(latest), [setDay, latest]);
  useBackToLatest(days.length > 0 && !view.isLatest, toLatest);

  const onRefresh = async (): Promise<void> => {
    setRefreshing(true);
    try {
      await sync();
    } catch {
      // the controller reports sync failures through the notice card
    } finally {
      setRefreshing(false);
    }
  };

  if (days.length === 0) {
    return (
      <Screen withTabBar tint="home" onRefresh={() => void onRefresh()} refreshing={refreshing} testID="home-empty">
        <SyncBanner />
        <NoticeCard />
        <DeviceStateCard />
        <EmptyState />
      </Screen>
    );
  }

  if (!view.isLatest) {
    const index = indexOfDay(days, view.day);
    return (
      <Screen
        withTabBar
        tint="home"
        testID="past-day"
        refreshing={refreshing}
        onRefresh={() => void onRefresh()}
        header={
          <>
            <HomeHeader day={view.day} />
            <PastDayBanner day={view.day} onToday={toLatest} />
            <Hero days={days} index={index} variant={userData.homeHero} />
          </>
        }>
        <PastDayBody days={days} index={index} day={view.day} />
      </Screen>
    );
  }

  const index = days.length - 1;
  const nowS = Math.floor(Date.now() / 1000);
  const syncedText = device.lastSyncAt === null ? t('home.neverSynced') : t('home.synced', { ago: formatAgo(t, nowS, device.lastSyncAt) });

  return (
    <Screen
      withTabBar
      tint="home"
      testID="home"
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
      header={
        <>
          <HomeHeader day={view.day} />
          <Hero days={days} index={index} variant={userData.homeHero} footnote={syncedText} />
        </>
      }>
      <HomeBody days={days} index={index} />
    </Screen>
  );
}

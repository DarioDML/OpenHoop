import { Redirect, router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Tabs } from 'expo-router/js-tabs';

import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { StorageProblemScreen } from '@/ui/StorageProblemScreen';
import { TABS, TabBar } from '@/ui/TabBar';
import { useTheme } from '@/ui/theme';

export default function TabsLayout() {
  const { colors } = useTheme();
  const { t } = useT();
  const { userData, storageProblem, backup } = useAppData();
  const shown = useRef({ restored: false, undone: false });
  const settled = storageProblem === null && userData.onboardingDone;

  useEffect(() => {
    if (!settled) return;
    if (backup.restored !== null && !shown.current.restored) {
      shown.current.restored = true;
      router.push('/you/copy/restore');
    } else if (backup.restoreUndone && !shown.current.undone) {
      shown.current.undone = true;
      router.push('/you/backup');
    }
  }, [settled, backup.restored, backup.restoreUndone]);

  if (storageProblem !== null) return <StorageProblemScreen problem={storageProblem} />;
  if (!userData.onboardingDone) return <Redirect href="/onboarding" />;

  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} options={{ title: t(tab.title) }} />
      ))}
    </Tabs>
  );
}

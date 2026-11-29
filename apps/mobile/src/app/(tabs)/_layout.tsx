import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';

import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { StorageProblemScreen } from '@/ui/StorageProblemScreen';
import { TABS, TabBar } from '@/ui/TabBar';
import { useTheme } from '@/ui/theme';

export default function TabsLayout() {
  const { colors } = useTheme();
  const { t } = useT();
  const { userData, storageProblem } = useAppData();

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

import { useEffect } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { isIos } from '@/lib/platform';
import { AppText } from '@/ui/AppText';
import { HealthConnectPanel } from '@/ui/manage/HealthConnectPanel';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { spacing } from '@/ui/theme';

export default function HealthStoreScreen() {
  const { t } = useT();
  const { refreshHealthConnect } = useAppData();
  const ios = isIos();
  useEffect(() => {
    void refreshHealthConnect();
  }, [refreshHealthConnect]);
  return (
    <SettingsPage title={t(ios ? 'set.appleHealth' : 'set.healthConnect')} testID="you-health-store">
      <View style={{ gap: spacing.sm }} testID={`setting-row-${ios ? 'appleHealth' : 'healthConnect'}-group`}>
        <AppText variant="label" muted>
          {t(ios ? 'appSettings.integrations.appleHealthBody' : 'appSettings.integrations.healthConnectBody')}
        </AppText>
        <HealthConnectPanel />
      </View>
    </SettingsPage>
  );
}

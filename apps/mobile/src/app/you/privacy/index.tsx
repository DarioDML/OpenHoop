import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { NETWORK_FEATURES, featureEnabled } from '@/net/features';
import { AppText } from '@/ui/AppText';
import { Toggle } from '@/ui/controls';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { privacyHref } from '@/ui/privacy/AllowOnlineCard';
import { FEATURE_TEXT, localOnlyPrefs } from '@/ui/privacy/allowOnline';
import { usePrivacySettings } from '@/ui/settings/sections/PrivacySettings';
import { SettingsGroup } from '@/ui/settings/SettingRowView';
import { spacing } from '@/ui/theme';

const FEATURE_ROW = { coach: 'networkCoach', maps: 'networkMaps', labs: 'networkLabs', strava: 'networkStrava', updates: 'networkUpdates' } as const;

export default function PrivacyScreen() {
  const { t } = useT();
  const { userData, updateUserData } = useAppData();
  const kit = usePrivacySettings();
  const network = userData.network;
  const localOnly = !network.enabled;
  const title = t('youPrivacy.keepLocal');

  return (
    <SettingsPage title={t('set.section.privacy')} testID="you-privacy">
      <View style={{ gap: spacing.sm }} testID="settings-section-privacy">
        <ListGroup>
          <ListRow
            title={title}
            subtitle={localOnly ? t('youPrivacy.keepLocal.on') : t('youPrivacy.keepLocal.off')}
            chevron={false}
            right={<Toggle label={title} value={localOnly} onChange={(on) => void updateUserData({ network: localOnlyPrefs(on) })} testID="local-only-toggle" />}
            testID="setting-row-localOnly"
          />
        </ListGroup>
        <AppText variant="caption" muted testID="network-global-body">
          {t('network.globalBody')}
        </AppText>
      </View>

      <View style={{ gap: spacing.sm }}>
        <CapHeader title={t('youPrivacy.online.title')} />
        <AppText variant="label" muted>
          {t('youPrivacy.online.body')}
        </AppText>
        <ListGroup>
          {NETWORK_FEATURES.map((feature) => (
            <ListRow
              key={feature}
              title={t(FEATURE_TEXT[feature].title)}
              subtitle={t(FEATURE_TEXT[feature].row)}
              value={featureEnabled(network, feature) ? t('appSettings.integrations.on') : t('appSettings.integrations.off')}
              href={privacyHref(feature)}
              testID={`setting-row-${FEATURE_ROW[feature]}`}
            />
          ))}
        </ListGroup>
      </View>

      <SettingsGroup ids={['locationPermission', 'history', 'setAside', 'deleteAll']} title={t('youPrivacy.data.title')} bindings={kit.bindings} />
      {kit.sheets}
    </SettingsPage>
  );
}

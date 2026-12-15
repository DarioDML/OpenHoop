import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import type { NetworkFeature } from '@/net/features';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { Fact, useAllowOnline } from '@/ui/privacy/AllowOnlineCard';
import { FEATURE_TEXT, featureFromParam } from '@/ui/privacy/allowOnline';
import { StateCard } from '@/ui/StateCard';
import { spacing } from '@/ui/theme';

function FeaturePage({ feature }: { feature: NetworkFeature }) {
  const { t } = useT();
  const online = useAllowOnline(feature);
  const text = FEATURE_TEXT[feature];
  const facts = [
    { label: t('youPrivacy.out'), body: t(text.out), testID: 'privacy-feature-out' },
    { label: t('youPrivacy.where'), body: t(text.where), testID: 'privacy-feature-where' },
    { label: t('youPrivacy.changes'), body: t(online.changes), testID: 'privacy-feature-changes' },
  ];
  return (
    <SettingsPage title={t(text.title)} testID={`privacy-feature-${feature}`}>
      <AppText variant="body" soft testID="privacy-feature-status">
        {online.allowed ? t('youPrivacy.statusOn') : t('youPrivacy.statusOff')}
      </AppText>
      {facts.map((fact) => (
        <Card key={fact.testID} testID={fact.testID}>
          <Fact label={fact.label} body={fact.body} />
        </Card>
      ))}
      <View style={{ marginTop: spacing.md }}>
        {online.allowed ? (
          <Button label={t(text.stop)} variant="secondary" onPress={() => void online.stop()} testID={`network-feature-${feature}`} />
        ) : (
          <Button label={t(text.allow)} onPress={() => void online.allow()} testID={`network-feature-${feature}`} />
        )}
      </View>
    </SettingsPage>
  );
}

export default function PrivacyFeatureScreen() {
  const { t } = useT();
  const params = useLocalSearchParams<{ feature?: string }>();
  const feature = featureFromParam(params.feature);
  if (feature !== null) return <FeaturePage feature={feature} />;
  return (
    <SettingsPage title={t('set.section.privacy')} testID="privacy-feature-unknown">
      <StateCard
        icon="lock"
        tone="neutral"
        title={t('youPrivacy.notFound.title')}
        body={t('youPrivacy.notFound.body')}
        actionLabel={t('youPrivacy.notFound.action')}
        onAction={() => router.replace('/you/privacy')}
      />
    </SettingsPage>
  );
}

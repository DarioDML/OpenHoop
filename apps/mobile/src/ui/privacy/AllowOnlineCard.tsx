import { router } from 'expo-router';
import { Fragment } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { featureEnabled, type NetworkFeature } from '@/net/features';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { spacing, useTheme } from '@/ui/theme';

import { FEATURE_TEXT, allowOnline, othersStayOff, stopOnline } from './allowOnline';

export interface AllowOnline {
  allowed: boolean;
  changes: TranslationKey;
  allow(): Promise<boolean>;
  stop(): Promise<boolean>;
}

export function useAllowOnline(feature: NetworkFeature): AllowOnline {
  const { userData, updateUserData } = useAppData();
  const network = userData.network;
  const allowed = featureEnabled(network, feature);
  return {
    allowed,
    changes: allowed ? 'youPrivacy.changes.stop' : othersStayOff(network, feature) ? FEATURE_TEXT[feature].only : 'youPrivacy.changes.add',
    allow: () => updateUserData({ network: allowOnline(network, feature) }),
    stop: () => updateUserData({ network: stopOnline(network, feature) }),
  };
}

export function privacyHref(feature: NetworkFeature) {
  return { pathname: '/you/privacy/[feature]', params: { feature } } as const;
}

export function Fact({ label, body, testID }: { label: string; body: string; testID?: string }) {
  return (
    <View style={{ gap: spacing.xs }} testID={testID}>
      <AppText variant="label" muted>
        {label}
      </AppText>
      <AppText variant="body">{body}</AppText>
    </View>
  );
}

interface CardProps {
  feature: NetworkFeature;
  testID: string;
  linkTestID?: string;
}

export function AllowOnlineCard({ feature, testID, linkTestID }: CardProps) {
  const { t } = useT();
  const { colors } = useTheme();
  const online = useAllowOnline(feature);
  const text = FEATURE_TEXT[feature];
  const facts = [
    { label: t('youPrivacy.out'), body: t(text.outShort) },
    { label: t('youPrivacy.where'), body: t(text.where) },
    { label: t('youPrivacy.changes'), body: `${t(online.changes)} ${t('youPrivacy.takeBack')}` },
  ];
  return (
    <Card style={{ gap: spacing.md }} testID={testID}>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="bodyStrong">{t(text.blocked)}</AppText>
        <AppText variant="body" muted>
          {t('youPrivacy.intro')}
        </AppText>
      </View>
      {facts.map((fact) => (
        <Fragment key={fact.label}>
          <View style={{ borderTopWidth: 1, borderTopColor: colors.border }} />
          <Fact label={fact.label} body={fact.body} />
        </Fragment>
      ))}
      <Button label={t(text.allow)} onPress={() => void online.allow()} testID={`${testID}-allow`} />
      <Button label={t('youPrivacy.fullList')} variant="tertiary" onPress={() => router.push(privacyHref(feature))} testID={linkTestID ?? `${testID}-details`} />
    </Card>
  );
}

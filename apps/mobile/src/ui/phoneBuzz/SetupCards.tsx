import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';

import type { InstallFailure } from '@/data/apkInstall';
import { nativeInstallDeps } from '@/data/apkInstallNative';
import { installAddOn, type AddOnState } from '@/data/phoneBuzzInstall';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { phoneBuzzNative } from '@/lib/phoneBuzzNative';
import { signedWithReleaseKey } from '@/lib/updates/buildKind';
import { netFetch } from '@/net';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { openInAppBrowser } from '@/ui/manage/inAppBrowser';
import { REPO_URL } from '@/ui/manage/links';
import { spacing, useTheme } from '@/ui/theme';

const FAILURE_TEXT: Record<InstallFailure, TranslationKey> = {
  'network-off': 'update.fail.network',
  'download-failed': 'update.fail.download',
  'hash-mismatch': 'update.fail.download',
  'install-failed': 'buzz.fail.installer',
};

interface InstallProps {
  state: Extract<AddOnState, 'missing' | 'outdated'>;
  onReturn: () => void;
}

export function InstallCard({ state, onReturn }: InstallProps) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const [releaseKey] = useState(signedWithReleaseKey);
  const [progress, setProgress] = useState<number | null>(null);
  const [failure, setFailure] = useState<InstallFailure | null>(null);
  const [tried, setTried] = useState(false);
  const missing = state === 'missing';
  const guide = `${REPO_URL}/blob/master/docs/${language === 'nl' ? 'phone-buzz.nl.md' : 'phone-buzz.md'}`;

  const install = async (): Promise<void> => {
    setFailure(null);
    setTried(false);
    setProgress(0);
    const result = await installAddOn(Constants.expoConfig?.version ?? '0', netFetch, nativeInstallDeps(), setProgress);
    setProgress(null);
    if (!result.ok) {
      setFailure(result.reason);
      return;
    }
    setTried(true);
    onReturn();
  };

  return (
    <Card style={{ gap: spacing.md }} testID={missing ? 'phone-buzz-missing' : 'phone-buzz-outdated'}>
      <AppText variant="cardTitle">{t(missing ? 'buzz.install.title' : 'buzz.outdated.title')}</AppText>
      <AppText variant="body" soft>
        {t(missing ? 'buzz.install.why' : 'buzz.outdated.body')}
      </AppText>
      {missing ? (
        <AppText variant="body" soft testID="phone-buzz-sees">
          {t('buzz.install.sees')}
        </AppText>
      ) : null}
      {releaseKey ? (
        <>
          <Button
            label={progress === null ? t(missing ? 'buzz.install.action' : 'buzz.outdated.action') : t('update.installing', { percent: Math.round(progress * 100) })}
            icon="download"
            disabled={progress !== null}
            onPress={() => void install()}
            testID="phone-buzz-install"
          />
          <AppText variant="caption" muted>
            {t('buzz.install.hint')}
          </AppText>
        </>
      ) : (
        <AppText variant="label" muted testID="phone-buzz-test-build">
          {t('buzz.install.testBuild')}
        </AppText>
      )}
      {failure === null ? null : (
        <AppText variant="label" color={colors.negative} accessibilityLiveRegion="polite" testID={`phone-buzz-failed-${failure}`}>
          {t(FAILURE_TEXT[failure])}
        </AppText>
      )}
      {failure === 'network-off' ? (
        <Button label={t('update.openPrivacy')} variant="secondary" onPress={() => router.push({ pathname: '/you', params: { section: 'privacy' } })} testID="phone-buzz-open-privacy" />
      ) : null}
      {tried ? (
        <AppText variant="label" accessibilityLiveRegion="polite" testID="phone-buzz-not-installed">
          {t('buzz.notInstalled')}
        </AppText>
      ) : null}
      {tried || failure === 'install-failed' ? (
        <Button label={t('buzz.guide')} variant="secondary" icon="link" onPress={() => void openInAppBrowser(guide, colors)} testID="phone-buzz-guide" />
      ) : null}
    </Card>
  );
}

export function AccessCard() {
  const { t } = useT();
  return (
    <>
      <Card style={{ gap: spacing.md }}>
        <AppText variant="cardTitle">{t('buzz.access.title')}</AppText>
        <AppText variant="body" soft>
          {t('buzz.access.body')}
        </AppText>
        <Button label={t('buzz.access.action')} onPress={() => void phoneBuzzNative.openAccessSettings()} testID="phone-buzz-access" />
      </Card>
      <Card style={{ gap: spacing.md }} testID="phone-buzz-restricted">
        <AppText variant="cardTitle">{t('buzz.restricted.title')}</AppText>
        <AppText variant="body" soft>
          {t('buzz.restricted.body')}
        </AppText>
        <Button label={t('buzz.restricted.action')} variant="secondary" onPress={() => void phoneBuzzNative.openAppInfo()} testID="phone-buzz-app-info" />
      </Card>
    </>
  );
}

export function OtherKeyCard() {
  const { t } = useT();
  return (
    <Card style={{ gap: spacing.md }} testID="phone-buzz-other-key">
      <AppText variant="cardTitle">{t('buzz.otherKey.title')}</AppText>
      <AppText variant="body" soft>
        {t('buzz.otherKey.body')}
      </AppText>
    </Card>
  );
}

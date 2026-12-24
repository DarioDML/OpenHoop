import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { installUpdate, updateRoute, type InstallFailure } from '@/data/apkInstall';
import { nativeInstallDeps } from '@/data/apkInstallNative';
import { useAppData } from '@/data/context';
import type { Language } from '@/data/types';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { isIos } from '@/lib/platform';
import { signedWithReleaseKey } from '@/lib/updates/buildKind';
import { parseNotes } from '@/lib/updates/notesBlocks';
import { pickUpdate } from '@/lib/updates/releases';
import { featureEnabled } from '@/net/features';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { openInAppBrowser } from '@/ui/manage/inAppBrowser';
import { REPO_URL } from '@/ui/manage/links';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { spacing, useTheme } from '@/ui/theme';
import { ReleaseNotes } from '@/ui/update/ReleaseNotes';

const FAILURE_TEXT: Record<InstallFailure, TranslationKey> = {
  'network-off': 'update.fail.network',
  'download-failed': 'update.fail.download',
  'hash-mismatch': 'update.fail.download',
  'not-ours': 'update.fail.signer',
  'install-failed': 'update.fail.install',
};

function publishedDate(iso: string, language: Language): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(language === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function UpdateScreen() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { update, userData, checkForUpdate } = useAppData();
  const [progress, setProgress] = useState<number | null>(null);
  const [failure, setFailure] = useState<InstallFailure | null>(null);
  const [check, setCheck] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [releaseKey] = useState(signedWithReleaseKey);
  const installed = Constants.expoConfig?.version ?? '0';
  const release = update.available === null ? null : pickUpdate([update.available], installed);
  const openPrivacy = () => router.push('/you/privacy/updates');

  const checkNow = async (): Promise<void> => {
    setCheck('busy');
    setCheck((await checkForUpdate({ now: true })) ? 'idle' : 'failed');
  };

  if (release === null) {
    return (
      <SettingsPage title={t('update.title')} testID="update-screen">
        <Card style={{ gap: spacing.sm }} testID="update-none">
          <AppText variant="bodyStrong">{t('update.none')}</AppText>
          <AppText variant="label" muted>
            {t('update.installed', { version: installed })}
          </AppText>
          {check === 'failed' ? (
            <AppText variant="label" color={colors.negative} testID="update-check-failed">
              {t('update.checkFailed')}
            </AppText>
          ) : null}
        </Card>
        {featureEnabled(userData.network, 'updates') ? (
          <Button
            label={check === 'busy' ? t('update.checking') : t('update.check')}
            variant="secondary"
            busy={check === 'busy'}
            onPress={() => void checkNow()}
            testID="update-check"
          />
        ) : (
          <Card style={{ gap: spacing.sm }} testID="update-off">
            <AppText variant="body">{t('update.offNote')}</AppText>
            <Button label={t('update.openPrivacy')} variant="secondary" onPress={openPrivacy} testID="update-open-privacy" />
          </Card>
        )}
      </SettingsPage>
    );
  }

  const route = updateRoute(release, isIos() ? 'ios' : 'android', releaseKey);
  const date = publishedDate(release.publishedAt, language);
  const howTo = `${REPO_URL}/blob/master/docs/${language === 'nl' ? 'install.nl.md' : 'install.md'}#iphone`;
  const busy = progress !== null;

  const install = async (): Promise<void> => {
    setFailure(null);
    setProgress(0);
    const result = await installUpdate(release, nativeInstallDeps(), setProgress);
    setProgress(null);
    if (!result.ok) setFailure(result.reason);
  };

  return (
    <SettingsPage title={t('update.title')} testID="update-screen">
      <View style={{ gap: spacing.xs }}>
        <AppText variant="title">{t('update.version', { version: release.version })}</AppText>
        {date === null ? null : (
          <AppText variant="label" muted>
            {t('update.published', { date })}
          </AppText>
        )}
        <AppText variant="label" muted>
          {t('update.installed', { version: installed })}
        </AppText>
      </View>

      {release.notes === '' ? null : (
        <Card testID="update-notes">
          <ReleaseNotes blocks={parseNotes(release.notes)} />
        </Card>
      )}

      {failure === null ? null : (
        <Card tone="outline" style={{ gap: spacing.sm }} testID={`update-failed-${failure}`}>
          <AppText variant="label" color={colors.negative}>
            {t(FAILURE_TEXT[failure])}
          </AppText>
          {failure === 'network-off' ? <Button label={t('update.openPrivacy')} variant="secondary" onPress={openPrivacy} testID="update-open-privacy" /> : null}
        </Card>
      )}

      <View style={{ gap: spacing.sm }}>
        {route === 'install' && failure !== 'install-failed' ? (
          <>
            <Button
              label={busy ? t('update.installing', { percent: Math.round((progress ?? 0) * 100) }) : t('update.install')}
              icon="download"
              busy={busy}
              progress={progress ?? undefined}
              onPress={() => void install()}
              testID="update-install"
            />
            <AppText variant="caption" muted>
              {t('update.installHint')}
            </AppText>
          </>
        ) : (
          <>
            {!isIos() && !releaseKey ? (
              <AppText variant="label" muted testID="update-test-build">
                {t('update.testBuild')}
              </AppText>
            ) : null}
            <Button label={t('update.releasePage')} icon="link" onPress={() => void openInAppBrowser(release.pageUrl, colors)} testID="update-release-page" />
            {isIos() ? (
              <Button label={t('update.howTo')} variant="secondary" onPress={() => void openInAppBrowser(howTo, colors)} testID="update-how-to" />
            ) : null}
          </>
        )}
        <Button label={t('update.later')} variant="tertiary" onPress={() => router.back()} testID="update-later" />
      </View>
    </SettingsPage>
  );
}

import Constants from 'expo-constants';
import { Linking, Platform, View } from 'react-native';

import { useAppData } from '@/data/context';
import type { ParityLevel } from '@/data/types';
import { useT } from '@/i18n/useT';
import { pickUpdate } from '@/lib/updates/releases';
import { featureEnabled } from '@/net/features';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { REPO_SLUG, REPO_URL } from '@/ui/manage/links';
import { MonoLine } from '@/ui/manage/PageHero';
import { tile } from '@/ui/manage/tiles';
import { ParityBadge } from '@/ui/ParityBadge';
import { Ring } from '@/ui/Ring';
import { radius, spacing, useTheme } from '@/ui/theme';

const LEVELS: ReadonlyArray<ParityLevel> = ['A', 'B', 'C', 'D'];

function AppMark() {
  const { colors } = useTheme();
  return (
    <View style={{ width: 88, height: 88, borderRadius: 24, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      <Ring fraction={0.88} color={colors.accent} size={60} strokeWidth={9} trackColor={colors.surfaceAlt} />
      <View style={{ position: 'absolute', top: 15, left: 45, width: 12, height: 12, borderRadius: radius.pill, backgroundColor: colors.positive }} />
    </View>
  );
}

export function AboutPanel() {
  const { t } = useT();
  const { colors } = useTheme();
  const version = Constants.expoConfig?.version ?? '0';
  const { update, userData } = useAppData();
  const checking = featureEnabled(userData.network, 'updates');
  const newer = update.available === null ? null : pickUpdate([update.available], version);
  const build = (Platform.OS === 'ios' ? Constants.expoConfig?.ios?.buildNumber : Constants.expoConfig?.android?.versionCode) ?? null;

  return (
    <View style={{ gap: spacing.md }} testID="about">
      <View style={{ alignItems: 'center', gap: spacing.md }} testID="about-hero">
        <AppMark />
        <AppText variant="h1" accessibilityRole="header">
          OpenHoop
        </AppText>
        <MonoLine text={build === null ? t('about.version', { version }) : t('aboutx.versionBuild', { version, build })} testID="about-version" />
        <AppText variant="label" muted style={{ textAlign: 'center' }}>
          {t('about.local')}
        </AppText>
      </View>

      <ListGroup>
        <ListRow
          icon={tile(colors, 'download', newer === null ? 'plain' : 'positive')}
          title={t('update.aboutTitle')}
          subtitle={newer !== null ? t('update.available', { version: newer.version }) : checking ? t('update.none') : t('update.offAbout')}
          href="/update"
          testID="about-update"
        />
        <ListRow icon={tile(colors, 'sparkle', 'plain')} title={t('update.whatsNewAbout')} href="/whats-new" testID="about-whats-new" />
      </ListGroup>

      <ListGroup>
        <ListRow
          title={t('aboutx.licenceTitle')}
          subtitle={t('aboutx.licenceBody')}
          onPress={() => void Linking.openURL(`${REPO_URL}/blob/master/LICENSE`)}
          testID="about-licence"
        />
        <ListRow icon={tile(colors, 'code', 'plain')} title={t('aboutx.source')} subtitle={t('aboutx.sourceLabel', { repo: REPO_SLUG })} onPress={() => void Linking.openURL(REPO_URL)} testID="about-source" />
        <ListRow
          title={t('aboutx.contributors')}
          subtitle={t('aboutx.contributorsBody')}
          onPress={() => void Linking.openURL(`${REPO_URL}/graphs/contributors`)}
          testID="about-contributors"
        />
        <ListRow
          title={t('aboutx.thirdParty')}
          subtitle={t('aboutx.thirdPartyBody')}
          onPress={() => void Linking.openURL(`${REPO_URL}/blob/master/THIRD_PARTY_NOTICES.md`)}
          testID="about-third-party"
        />
      </ListGroup>

      <Card style={{ flexDirection: 'row', gap: spacing.md, backgroundColor: colors.surfaceAlt }}>
        <Icon name="info" color={colors.textSoft} size={16} />
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="bodyStrong">{t('aboutx.notAffiliated')}</AppText>
          <AppText variant="body" soft>
            {t('aboutx.affiliationBody')}
          </AppText>
        </View>
      </Card>
      <Card tone="warning" style={{ gap: spacing.sm }}>
        <AppText variant="bodyStrong">{t('aboutx.notMedical')}</AppText>
        <AppText variant="body">{t('about.disclaimer')}</AppText>
      </Card>

      <CapHeader title={t('about.levels')} />
      <Card style={{ gap: spacing.md }}>
        {LEVELS.map((level) => (
          <View key={level} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <ParityBadge level={level} />
            <AppText variant="body" style={{ flex: 1 }}>
              {t(`level.${level}`)}
            </AppText>
          </View>
        ))}
        <Button label={t('aboutx.accuracyLink')} variant="tertiary" onPress={() => void Linking.openURL(`${REPO_URL}#readme`)} />
      </Card>

      <ListGroup>
        <ListRow icon={tile(colors, 'help', 'info')} title={t('terms.title')} subtitle={t('terms.aboutBody')} href="/settings/terms" testID="about-terms" />
        <ListRow icon={tile(colors, 'code', 'purple')} title={t('bandPage.raw.title')} subtitle={t('bandPage.raw.rowBody')} href="/band/raw" testID="about-developer" />
        <ListRow icon={tile(colors, 'layers', 'positive')} title={t('bandPage.diag.title')} subtitle={t('bandPage.diag.rowBody')} href="/band/diagnostics" testID="about-diagnostics" />
      </ListGroup>
    </View>
  );
}

import Constants from 'expo-constants';
import { Linking, View } from 'react-native';

import { useAppData } from '@/data/context';
import { initialOf } from '@/data/userData';
import { useT } from '@/i18n/useT';
import { AppHeader } from '@/ui/AppHeader';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { latestShareHref } from '@/ui/daily/shareTarget';
import { Icon } from '@/ui/Icon';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { tile } from '@/ui/manage/tiles';
import { NotBuilt, issueUrl } from '@/ui/NotBuilt';
import { Screen } from '@/ui/Screen';
import { radius, useTheme } from '@/ui/theme';

function PlugBadge({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.goldSoft }} testID="community-plugin-badge">
      <AppText variant="label" color={colors.gold} style={{ fontWeight: '600' }}>
        {label}
      </AppText>
    </View>
  );
}

export default function YouScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const { userData, device, days, activities } = useAppData();
  const initial = initialOf(userData.name);
  const version = Constants.expoConfig?.version ?? '0';
  const shareHref = latestShareHref(days, activities);
  const model = device.model === null ? null : t('more.deviceModel', { model: device.model });
  const deviceParts = [model, device.batteryPercent === null ? null : `${device.batteryPercent}${t('unit.percent')}`].filter(
    (part): part is string => part !== null,
  );
  const avatar = (
    <View style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: colors.surface3, alignItems: 'center', justifyContent: 'center' }}>
      {initial ? <AppText variant="bodyStrong">{initial}</AppText> : <Icon name="user" color={colors.textMuted} size={20} />}
    </View>
  );

  return (
    <Screen header={<AppHeader title={t('you.title')} back />} tint="neutral" testID="you">
      <ListGroup>
        <ListRow leading={avatar} title={userData.name ?? t('more.noName')} subtitle={t('more.profileBody')} href="/profile" testID="you-profile" />
      </ListGroup>

      <CapHeader title={t('more.tools')} />
      <ListGroup>
        <ListRow icon={tile(colors, 'journal', 'purple')} title={t('more.journal')} href="/journal" testID="you-journal" />
        <ListRow icon={tile(colors, 'alarm', 'purple')} title={t('more.sleepPlanner')} href="/sleep/planner" testID="you-sleep-planner" />
        <ListRow icon={tile(colors, 'dumbbell', 'load')} title={t('more.strength')} href="/strength" testID="you-strength" />
        <ListRow icon={tile(colors, 'report', 'plain')} title={t('more.reports')} href="/plan/weekly-report" testID="you-reports" />
      </ListGroup>

      <CapHeader title={t('you.todayWidgets')} />
      <ListGroup>
        <ListRow icon={tile(colors, 'widget', 'plain')} title={t('home.widgets')} href="/home/widgets" testID="you-widgets" />
        <ListRow icon={tile(colors, 'layers', 'plain')} title={t('you.todayLayout')} href="/home/customize" testID="you-customize" />
      </ListGroup>

      <CapHeader title={t('more.settings')} />
      <ListGroup>
        <ListRow
          icon={tile(colors, 'band', 'plain')}
          title={t('more.device')}
          subtitle={deviceParts.length > 0 ? deviceParts.join(' · ') : undefined}
          href="/band"
          testID="you-device"
        />
        <ListRow icon={tile(colors, 'settings', 'plain')} title={t('appSettings.title')} href="/settings/app" testID="you-app" />
        <ListRow icon={tile(colors, 'link', 'plain')} title={t('appSettings.integrations')} href="/settings/integrations" testID="you-integrations" />
        <ListRow icon={tile(colors, 'lock', 'positive')} title={t('privacy.title')} subtitle={t('more.localOnly')} href="/settings/privacy" testID="you-privacy" />
        <ListRow icon={tile(colors, 'target', 'info')} title={t('more.accuracy')} subtitle={t('more.accuracyBody')} href="/settings/accuracy" testID="you-accuracy" />
      </ListGroup>

      <CapHeader title={t('you.community')} />
      <ListGroup>
        <ListRow
          testID="community-share"
          icon={tile(colors, 'share')}
          title={t('community.shareActivity')}
          subtitle={shareHref === null ? t('community.noActivity') : t('community.shareActivityBody')}
          href={shareHref ?? undefined}
        />
        <ListRow testID="community-report" icon={tile(colors, 'file')} title={t('community.shareReport')} subtitle={t('community.reportBody')} href="/plan/weekly-report" />
        <ListRow
          testID="community-self-host"
          icon={tile(colors, 'plug', 'gold')}
          title={t('community.selfHost')}
          subtitle={t('community.selfHostBody')}
          right={<PlugBadge label={t('community.plugin')} />}
          onPress={() => void Linking.openURL(issueUrl('community')).catch(() => undefined)}
        />
        <ListRow
          testID="community-teams"
          icon={tile(colors, 'community', 'gold')}
          title={t('you.teams')}
          subtitle={t('community.teamsTitle')}
          chip={<Chip label={t('appSettings.integrations.notBuilt')} tone="pink" small />}
          chevron={false}
        />
      </ListGroup>
      <Card style={{ gap: 4, backgroundColor: colors.surfaceAlt, flexDirection: 'row' }}>
        <View style={{ paddingTop: 4 }}>
          <Icon name="lock" color={colors.textMuted} size={14} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="bodyStrong">{t('community.ownTitle')}</AppText>
          <AppText variant="label" muted>
            {t('community.intro')} {t('community.ownBody')}
          </AppText>
        </View>
      </Card>
      <NotBuilt issue="community" compact />

      <CapHeader title={t('more.about')} />
      <ListGroup>
        <ListRow icon={tile(colors, 'info', 'plain')} title={t('more.help')} subtitle={t('more.helpBody')} href="/settings/terms" testID="you-help" />
        <ListRow icon={tile(colors, 'code', 'plain')} title={t('settings.about')} subtitle={t('more.aboutBody', { version })} href="/settings/about" testID="you-about" />
        <ListRow icon={tile(colors, 'gift', 'gold')} title={t('aboutx.support')} href="/settings/support" testID="you-support" />
      </ListGroup>
    </Screen>
  );
}

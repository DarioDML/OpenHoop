import { Redirect, useLocalSearchParams, type Href } from 'expo-router';

import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { isIos } from '@/lib/platform';
import { featureEnabled, NETWORK_FEATURES } from '@/net/features';
import { useStrava } from '@/strava/context';
import { menuLine } from '@/ui/addOns/addOnView';
import { useAddOnStates } from '@/ui/addOns/useAddOns';
import { AppHeader } from '@/ui/AppHeader';
import { dayMonth, localDayOf } from '@/ui/backup/format';
import { bandPaired } from '@/ui/band/missing';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { presetOf } from '@/ui/manage/notificationPresets';
import { useNotificationSwitch } from '@/ui/manage/notificationSwitch';
import { tile } from '@/ui/manage/tiles';
import { NoticeCard } from '@/ui/NoticeCard';
import { Screen } from '@/ui/Screen';
import { SearchButton } from '@/ui/SearchButton';
import { ProfileMenuRow } from '@/ui/settings/ProfileCard';
import { SECTION_PAGE, sectionFromParam } from '@/ui/settings/settingsIndex';
import { stravaStatus } from '@/ui/strava/status';
import { useTheme } from '@/ui/theme';

const MAX_QUERY = 80;

function one(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function legacyYouHref(params: { section?: string | string[]; q?: string | string[]; open?: string | string[] }): Href | null {
  const query = one(params.q)?.trim().slice(0, MAX_QUERY);
  if (query !== undefined && query !== '') return { pathname: '/find', params: { q: query } };
  const open = one(params.open);
  if (open === 'about') return '/help/about';
  if (open === 'support') return '/help/support';
  const section = sectionFromParam(params.section);
  return section === null ? null : SECTION_PAGE[section];
}

function useMenuLines() {
  const { t, language } = useT();
  const { device, settings, userData, healthConnect, backup } = useAppData();
  const strava = useStrava();
  const notifications = useNotificationSwitch();
  const live = device.connection === 'connected' || device.connection === 'syncing';
  const percent = device.batteryPercent;
  const band = !bandPaired(device)
    ? t('you.menu.band.none')
    : live
      ? percent === null
        ? t('you.menu.band.connectedNoBattery')
        : t('you.menu.band.connected', { percent })
      : percent === null
        ? t('you.menu.band.awayNoBattery')
        : t('you.menu.band.away', { percent });
  const display = t('you.menu.displaySub', {
    units: t(`appSettings.units.${settings.units}`),
    language: t(`settings.lang.${settings.language}`),
    theme: t(`appSettings.theme.${userData.theme}`),
  });
  const prefs = userData.notifications;
  const preset = presetOf(prefs);
  const notify = notifications.enabled
    ? t('you.menu.notifications.on', { amount: t(`appSettings.preset.${preset ?? 'custom'}`), from: prefs.quietStart, until: prefs.quietEnd })
    : t('you.menu.notifications.off');
  const { state, availability } = healthConnect;
  const storeMissing = availability === 'unsupported' || availability === 'not-entitled';
  const storeOn = Object.values(state.export).some(Boolean) || Object.values(state.import).some(Boolean);
  const stravaOn = stravaStatus(strava.state, featureEnabled(userData.network, 'strava')) === 'connected';
  const connections = t('you.menu.connectionsSub', {
    store: t(isIos() ? 'set.appleHealth' : 'set.healthConnect'),
    storeState: t(storeMissing ? 'you.menu.state.notHere' : storeOn ? 'you.menu.state.on' : 'you.menu.state.off'),
    stravaState: t(stravaOn ? 'you.menu.state.connected' : 'you.menu.state.off'),
  });
  const coach = !userData.coach.enabled ? t('you.menu.coach.off') : featureEnabled(userData.network, 'coach') ? t('you.menu.coach.ready') : t('you.menu.coach.offline');
  const allowed = NETWORK_FEATURES.filter((feature) => featureEnabled(userData.network, feature)).length;
  const privacy = !userData.network.enabled
    ? t('you.menu.privacy.local')
    : allowed === 0
      ? t('you.menu.privacy.none')
      : allowed === 1
        ? t('you.menu.privacy.one')
        : t('you.menu.privacy.many', { count: allowed });
  const copy = backup.lastCopy === null ? t('you.menu.backup.none') : t('you.menu.backup.copy', { date: dayMonth(localDayOf(backup.lastCopy.madeAt), language) });
  return { band, display, notify, connections, coach, privacy, copy };
}

function AddOnsRow() {
  const { t } = useT();
  const { colors } = useTheme();
  const { userData } = useAppData();
  const line = menuLine(useAddOnStates(), userData, t);
  return (
    <ListRow
      icon={tile(colors, 'plug', 'pink')}
      title={t('set.section.addons')}
      subtitle={line.text}
      subtitleColor={line.urgent ? colors.warning : undefined}
      href="/you/add-ons"
      testID="you-row-addons"
    />
  );
}

function YouMenu() {
  const { t } = useT();
  const { colors } = useTheme();
  const lines = useMenuLines();
  return (
    <Screen header={<AppHeader title={t('you.menu.title')} back />} tint="neutral" testID="you">
      <NoticeCard />
      <SearchButton label={t('you.menu.search')} testID="settings-search" />
      <ListGroup>
        <ProfileMenuRow />
        <ListRow icon={tile(colors, 'trophy', 'gold')} title={t('set.section.progress')} subtitle={t('you.menu.progressSub')} href="/you/progress" testID="you-row-progress" />
      </ListGroup>
      <ListGroup>
        <ListRow icon={tile(colors, 'band', 'info')} title={t('set.section.band')} subtitle={lines.band} href="/band" testID="you-row-band" />
        <ListRow icon={tile(colors, 'sun', 'plain')} title={t('set.section.display')} subtitle={lines.display} href="/you/display" testID="you-row-display" />
        <ListRow icon={tile(colors, 'bell', 'warning')} title={t('set.section.notifications')} subtitle={lines.notify} href="/you/notifications" testID="you-row-notifications" />
        <ListRow icon={tile(colors, 'link', 'positive')} title={t('set.section.connections')} subtitle={lines.connections} href="/you/connections" testID="you-row-connections" />
        {isIos() ? null : <AddOnsRow />}
        <ListRow icon={tile(colors, 'coach', 'purple')} title={t('set.section.coach')} subtitle={lines.coach} href="/coach/settings" testID="you-row-coach" />
      </ListGroup>
      <ListGroup>
        <ListRow icon={tile(colors, 'shield', 'positive')} title={t('set.section.privacy')} subtitle={lines.privacy} href="/you/privacy" testID="you-row-privacy" />
        <ListRow icon={tile(colors, 'layers', 'info')} title={t('set.section.backup')} subtitle={lines.copy} href="/you/backup" testID="you-row-backup" />
        <ListRow icon={tile(colors, 'help')} title={t('set.section.help')} subtitle={t('you.menu.helpSub')} href="/help" testID="you-help" />
      </ListGroup>
      <ListGroup>
        <ListRow icon={tile(colors, 'code')} title={t('set.section.developer')} subtitle={t('you.menu.developerSub')} href="/you/developer" testID="you-row-developer" />
      </ListGroup>
    </Screen>
  );
}

export default function YouScreen() {
  const params = useLocalSearchParams<{ section?: string; q?: string; open?: string }>();
  const moved = legacyYouHref(params);
  return moved === null ? <YouMenu /> : <Redirect href={moved} />;
}

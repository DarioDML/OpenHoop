import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';

import { ACTIVITY_TYPES } from '@/data/activityDerived';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { HC_EXPORT_TYPES, HC_IMPORT_TYPES } from '@/lib/healthConnectMapping';
import { isIos } from '@/lib/platform';
import { featureEnabled } from '@/net/features';
import { AUTO_SHARE_MODES, toggleType, withMode, type AutoShareMode } from '@/strava/autoShare';
import { useStrava } from '@/strava/context';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip, Pill } from '@/ui/Chip';
import { HealthConnectPanel } from '@/ui/manage/HealthConnectPanel';
import { NotBuilt, issueUrl } from '@/ui/NotBuilt';
import { Sheet } from '@/ui/Sheet';
import { stravaStatus } from '@/ui/strava/status';
import { radius, spacing, useTheme } from '@/ui/theme';

import { SETTINGS } from '../settingsIndex';
import { choice, SettingsGroup, type SettingBindings, type SettingFilter } from '../SettingRowView';

const ANDROID_ROWS: readonly string[] = ['healthConnect', 'healthConnectWrite', 'healthConnectRead'];
const IOS_ROWS: readonly string[] = ['appleHealth', 'healthConnectWrite', 'healthConnectRead'];

const MODE_LABEL = { all: 'strava.autoShare.all', byType: 'strava.autoShare.byType', manual: 'strava.autoShare.manual' } as const;

type Explained = 'plugin' | 'teams' | null;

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

export function ConnectionSettings({ show }: { show: SettingFilter }) {
  const { t } = useT();
  const { colors } = useTheme();
  const { healthConnect, refreshHealthConnect, userData, updateUserData } = useAppData();
  const strava = useStrava();
  const [hcOpen, setHcOpen] = useState(false);
  const ios = isIos();
  const storeRows = ios ? IOS_ROWS : ANDROID_ROWS;
  const hcHost = SETTINGS.find((setting) => storeRows.includes(setting.id) && show(setting))?.id ?? null;
  const [explained, setExplained] = useState<Explained>(null);
  useEffect(() => {
    void refreshHealthConnect();
  }, [refreshHealthConnect]);
  const { state, availability } = healthConnect;
  const hcUnsupported = availability === 'unsupported' || availability === 'not-entitled';
  const stravaState = stravaStatus(strava.state, featureEnabled(userData.network, 'strava'));
  const autoShare = userData.stravaAutoShare;
  const onOff = (on: boolean, testID: string) => (
    <Chip label={on ? t('appSettings.integrations.on') : t('appSettings.integrations.off')} tone={on ? 'positive' : 'neutral'} small testID={testID} />
  );
  const noProvider = <Chip label={t('appSettings.provider.none')} small />;
  const hcOn = HC_EXPORT_TYPES.some((type) => state.export[type]) || HC_IMPORT_TYPES.some((type) => state.import[type]);
  const missingLabel = ios ? t('hc.notEntitledChip') : t('appSettings.integrations.androidOnly');
  const hcStatus = hcUnsupported ? <Chip label={missingLabel} small testID="hc-status" /> : onOff(hcOn, 'hc-status');
  const otherPhone = (label: string, testID: string) => <Chip label={label} small testID={testID} />;
  const scaleOn = !hcUnsupported && state.import.weight;
  const autoShareRow =
    autoShare.mode === 'all'
      ? t('strava.autoShare.rowAll')
      : autoShare.mode === 'byType'
        ? autoShare.types.length === 0
          ? t('strava.autoShare.rowNoTypes')
          : t('strava.autoShare.rowTypes', { types: autoShare.types.map((type) => t(`activity.type.${type}`)).join(', ') })
        : t('strava.autoShare.rowManual');
  const setMode = (mode: AutoShareMode): void => {
    void updateUserData({ stravaAutoShare: withMode(autoShare, mode, Math.floor(Date.now() / 1000)) });
  };
  const hcGroup = (id: string) =>
    hcOpen && id === hcHost ? (
      <View style={{ gap: spacing.sm }} testID={`setting-row-${ios ? 'appleHealth' : 'healthConnect'}-group`}>
        <AppText variant="caption" muted>
          {t(ios ? 'appSettings.integrations.appleHealthBody' : 'appSettings.integrations.healthConnectBody')}
        </AppText>
        <HealthConnectPanel />
      </View>
    ) : undefined;
  const openHc = (id: string) => ({ kind: 'press' as const, onPress: () => setHcOpen((open) => !open), expanded: hcOpen, extra: hcGroup(id) });
  const storeRow = (id: string) => ({ ...openHc(id), status: hcStatus, statusRight: true, statusTestID: 'hc-status-slot' });

  const bindings: SettingBindings = {
    healthConnect: ios ? { kind: 'info', status: otherPhone(t('appSettings.integrations.androidOnly'), 'health-connect-status'), statusRight: true } : storeRow('healthConnect'),
    healthConnectWrite: openHc('healthConnectWrite'),
    healthConnectRead: openHc('healthConnectRead'),
    appleHealth: ios
      ? { ...storeRow('appleHealth'), sub: t('set.healthConnect.sub') }
      : { kind: 'info', status: otherPhone(t('appSettings.integrations.iosOnly'), 'apple-health-status'), statusRight: true },
    smartScale: {
      kind: 'info',
      sub: t('appSettings.integrations.scaleBody'),
      status: onOff(scaleOn, 'scale-status'),
      statusRight: true,
      statusTestID: 'scale-status-slot',
    },
    strava: {
      kind: 'info',
      statusTestID: 'strava-status-slot',
      status: (
        <Chip
          small
          label={t(`strava.status.${stravaState}`)}
          tone={stravaState === 'connected' ? 'positive' : stravaState === 'reconnect' ? 'warning' : 'neutral'}
          testID="strava-status"
        />
      ),
    },
    stravaAutoShare: choice<AutoShareMode>(
      autoShare.mode,
      AUTO_SHARE_MODES.map((mode) => ({ value: mode, label: t(MODE_LABEL[mode]) })),
      setMode,
      {
        sub: autoShareRow,
        controlTestID: 'auto-share-mode',
        extra: (
          <>
            {autoShare.mode === 'byType' ? (
              <View style={{ gap: spacing.sm }}>
                <AppText variant="label" muted>
                  {t('strava.autoShare.typesLabel')}
                </AppText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                  {ACTIVITY_TYPES.map((type) => (
                    <Pill
                      key={type}
                      label={t(`activity.type.${type}`)}
                      selected={autoShare.types.includes(type)}
                      onPress={() => void updateUserData({ stravaAutoShare: toggleType(autoShare, type) })}
                      testID={`auto-share-type-${type}`}
                    />
                  ))}
                </View>
              </View>
            ) : null}
            <AppText variant="caption" muted testID="auto-share-body">
              {autoShare.mode === 'manual' ? t('strava.autoShare.manualBody') : t('strava.autoShare.body')}
            </AppText>
            {autoShare.mode !== 'manual' && stravaState !== 'connected' ? (
              <AppText variant="caption" color={colors.warning} testID="auto-share-needs-connection">
                {t('strava.autoShare.needsConnection')}
              </AppText>
            ) : null}
          </>
        ),
      },
    ),
    teams: { kind: 'press', onPress: () => setExplained('teams') },
    selfHost: {
      kind: 'press',
      status: <PlugBadge label={t('community.plugin')} />,
      onPress: () => void Linking.openURL(issueUrl('community')).catch(() => undefined),
    },
    providerLabs: { kind: 'info', status: noProvider },
    providerClinician: { kind: 'info', status: noProvider },
    providerRecords: { kind: 'info', status: noProvider },
    providerPlugin: { kind: 'press', onPress: () => setExplained('plugin') },
  };

  return (
    <SettingsGroup
      section="connections"
      show={show}
      bindings={bindings}
      footer={
        <AppText variant="caption" muted testID="integrations-others">
          {t('appSettings.integrations.othersNotBuilt')}
        </AppText>
      }>
      <Sheet
        visible={explained !== null}
        onClose={() => setExplained(null)}
        title={explained === 'teams' ? t('set.teams') : t('appSettings.provider.pluginTitle')}
        testID="provider-sheet">
        {explained === 'teams' ? (
          <View style={{ gap: spacing.md }}>
            <NotBuilt issue="community" body={t('appSettings.provider.teamsNotBuilt')} testID="provider-teams-not-built" />
            <Card style={{ gap: 4, backgroundColor: colors.surfaceAlt }}>
              <AppText variant="bodyStrong">{t('community.ownTitle')}</AppText>
              <AppText variant="label" muted>
                {t('community.intro')} {t('community.ownBody')}
              </AppText>
            </Card>
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            <NotBuilt issue="integrations" body={t('appSettings.provider.pluginBody')} testID="provider-plugin-not-built" />
            <AppText variant="label" muted>
              {t('appSettings.provider.partnerBody')}
            </AppText>
            <AppText variant="label" muted>
              {t('appSettings.provider.consent')}
            </AppText>
          </View>
        )}
      </Sheet>
    </SettingsGroup>
  );
}

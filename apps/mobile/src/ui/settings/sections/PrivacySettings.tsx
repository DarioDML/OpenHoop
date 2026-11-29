import type { StorageStats } from '@openhoop/core';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { useAppData } from '@/data/context';
import type { RawRetentionDays } from '@/data/userData';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { isValidIsoDate } from '@/lib/format';
import { NETWORK_FEATURES, type NetworkFeature } from '@/net/features';
import { useStrava } from '@/strava/context';
import { AppText } from '@/ui/AppText';
import { BigStatRow, BigStatTile } from '@/ui/BigStat';
import { ConfirmDangerDialog } from '@/ui/ConfirmDangerDialog';
import { Button, Field } from '@/ui/controls';
import { useLocationSwitch } from '@/ui/manage/locationSwitch';
import { compactCount, sizeParts } from '@/ui/manage/storageFormat';
import { Sheet } from '@/ui/Sheet';
import { spacing } from '@/ui/theme';

import { choice, SettingsGroup, type SettingBinding, type SettingBindings, type SettingFilter } from '../SettingRowView';

type SaveState = 'idle' | 'saved' | 'invalid';
type RetentionChoice = '7' | '30' | 'all';

const FEATURE_ROW: Record<NetworkFeature, string> = { coach: 'networkCoach', maps: 'networkMaps', labs: 'networkLabs', strava: 'networkStrava' };
const FEATURE_TO: Record<NetworkFeature, TranslationKey> = { coach: 'network.coach.to', maps: 'network.maps.to', labs: 'network.labs.to', strava: 'network.strava.to' };
const FEATURE_SENDS: Record<NetworkFeature, TranslationKey> = { coach: 'network.coach.sends', maps: 'network.maps.sends', labs: 'network.labs.sends', strava: 'network.strava.sends' };

function retentionChoice(days: RawRetentionDays | null): RetentionChoice {
  return days === null ? 'all' : days === 7 ? '7' : '30';
}

function retentionDays(next: RetentionChoice): RawRetentionDays | null {
  return next === 'all' ? null : next === '7' ? 7 : 30;
}

export function PrivacySettings({ show }: { show: SettingFilter }) {
  const { t, language } = useT();
  const { settings, updateSettings, userData, updateUserData, storageStats, deleteAllData } = useAppData();
  const network = userData.network;
  const localOnly = !network.enabled;
  const [ownerSince, setOwnerSince] = useState(settings.ownerSince ?? '');
  const [ownerState, setOwnerState] = useState<SaveState>('idle');
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const retention = userData.rawRetentionDays;
  const strava = useStrava();
  const location = useLocationSwitch();

  useEffect(() => {
    setOwnerSince(settings.ownerSince ?? '');
  }, [settings.ownerSince]);

  useEffect(() => {
    let alive = true;
    void storageStats().then((next) => {
      if (alive) setStats(next);
    });
    return () => {
      alive = false;
    };
  }, [storageStats, retention]);

  const saveOwnerSince = async (): Promise<void> => {
    if (!isValidIsoDate(ownerSince, new Date())) {
      setOwnerState('invalid');
      return;
    }
    const commit = async (): Promise<void> => {
      try {
        await updateSettings({ ownerSince });
        setOwnerState('saved');
      } catch {
        setOwnerState('idle');
      }
    };
    const movesLater = settings.ownerSince === null || ownerSince > settings.ownerSince;
    if (!movesLater) {
      await commit();
      return;
    }
    Alert.alert(t('settings.ownerLaterTitle'), t('settings.ownerLaterBody', { date: ownerSince }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('settings.ownerLaterConfirm'), style: 'destructive', onPress: () => void commit() },
    ]);
  };

  const pickRetention = (next: RetentionChoice): void => {
    const days = retentionDays(next);
    if (days === retention) return;
    const save = (): void => void updateUserData({ rawRetentionDays: days });
    if (days === null || (retention !== null && days > retention)) {
      save();
      return;
    }
    Alert.alert(t('privacy.retentionConfirmTitle'), t('privacy.retentionConfirmBody', { days }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('privacy.retentionConfirm'), style: 'destructive', onPress: save },
    ]);
  };

  const wipe = async (): Promise<void> => {
    setConfirmWipe(false);
    if (!(await deleteAllData())) return;
    await strava.controller.load();
    router.replace('/onboarding');
  };

  const database = stats?.databaseBytes === null || stats === null ? null : sizeParts(stats.databaseBytes, language);
  const featureBinding = (feature: NetworkFeature): SettingBinding => ({
    kind: 'toggle',
    on: network.enabled && network.features[feature],
    onChange: (on) => void updateUserData({ network: { ...network, features: { ...network.features, [feature]: on } } }),
    disabled: localOnly,
    controlTestID: `network-feature-${feature}`,
    extra: (
      <View style={{ gap: spacing.xs }}>
        <AppText variant="caption" muted>
          {t(FEATURE_SENDS[feature])}
        </AppText>
        <AppText variant="caption" muted>
          {t(FEATURE_TO[feature])}
        </AppText>
        {localOnly ? (
          <AppText variant="caption" muted>
            {t('set.networkOff')}
          </AppText>
        ) : null}
      </View>
    ),
  });

  const locationStatus = location.granted ? t('set.location.granted') : location.blocked ? t('set.location.blocked') : t('set.location.askable');
  const bindings: SettingBindings = {
    localOnly: {
      kind: 'toggle',
      on: localOnly,
      onChange: (on) => void updateUserData({ network: { ...network, enabled: !on } }),
      sub: localOnly ? t('set.localOnly.on') : t('set.localOnly.off'),
      controlTestID: 'local-only-toggle',
    },
    ...Object.fromEntries(NETWORK_FEATURES.map((feature) => [FEATURE_ROW[feature], featureBinding(feature)])),
    locationPermission: {
      kind: 'press',
      value: locationStatus,
      disabled: location.busy,
      onPress: () => (location.granted || location.blocked ? location.openSettings() : location.toggle(true)),
      extra: location.granted ? (
        <AppText variant="caption" muted testID="location-revoke-note">
          {t('onboarding.permissions.locationRevoke')}
        </AppText>
      ) : undefined,
    },
    retention: choice<RetentionChoice>(
      retentionChoice(retention),
      [
        { value: '7', label: t('privacy.retention.7') },
        { value: '30', label: t('privacy.retention.30') },
        { value: 'all', label: t('privacy.retention.all') },
      ],
      pickRetention,
      {
        controlTestID: 'retention-segmented',
        extra: (
          <>
            <BigStatRow>
              <BigStatTile testID="privacy-database" label={t('privacy.database')} value={database?.value ?? null} unit={database?.unit} missing={t('privacy.statsMissing')} />
              <BigStatTile
                testID="privacy-raw"
                label={t('privacy.rawRecords')}
                value={stats === null ? null : compactCount(stats.rawFrames, language)}
                missing={t('privacy.statsMissing')}
                chip={{ label: retention === null ? t('privacy.rawKeptAll') : t('privacy.rawKeptDays', { days: retention }), tone: 'neutral' }}
              />
            </BigStatRow>
            <AppText variant="caption" muted>
              {t('privacy.retentionBody')}
            </AppText>
          </>
        ),
      },
    ),
    wornSince: {
      kind: 'press',
      value: settings.ownerSince ?? t('set.wornSince.none'),
      onPress: () => setOwnerOpen(true),
    },
    deleteAll: {
      kind: 'press',
      destructive: true,
      onPress: () => setConfirmWipe(true),
      extra: (
        <AppText variant="caption" muted>
          {t('privacy.deleteAllBody')}
        </AppText>
      ),
    },
  };

  return (
    <SettingsGroup
      section="privacy"
      show={show}
      bindings={bindings}
      footer={
        <AppText variant="caption" muted>
          {t('network.globalBody')}
        </AppText>
      }>
      <Sheet visible={ownerOpen} onClose={() => setOwnerOpen(false)} title={t('settings.ownerSince')} subtitle={t('pairing.sinceBody')} testID="owner-since-sheet">
        <Field
          label={t('pairing.sinceLabel')}
          value={ownerSince}
          onChangeText={(next) => {
            setOwnerSince(next);
            setOwnerState('idle');
          }}
          keyboardType="numbers-and-punctuation"
          autoCorrect={false}
          maxLength={10}
          error={ownerState === 'invalid'}
          hint={ownerState === 'invalid' ? t('pairing.sinceInvalid') : undefined}
          testID="owner-since-input"
        />
        <Button label={ownerState === 'saved' ? t('settings.saved') : t('settings.save')} variant="secondary" onPress={() => void saveOwnerSince()} testID="owner-since-save" />
      </Sheet>
      <ConfirmDangerDialog
        visible={confirmWipe}
        commandName={t('privacy.deleteAllWord')}
        title={t('privacy.deleteAllTitle')}
        body={t('privacy.deleteAllDialog', { word: t('privacy.deleteAllWord') })}
        inputLabel={t('privacy.deleteAllInput')}
        confirmLabel={t('privacy.deleteAllConfirm')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setConfirmWipe(false)}
        onConfirm={() => void wipe()}
      />
    </SettingsGroup>
  );
}

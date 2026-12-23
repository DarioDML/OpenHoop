import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import type { HcTypeResult } from '@/data/healthConnectState';
import { EXPORT_WINDOW_DAYS, isGranted } from '@/data/healthConnectSync';
import { androidOnly, storedByPhone } from '@/data/healthStore';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatAgo } from '@/lib/format';
import { feel } from '@/lib/haptics';
import { HC_EXPORT_TYPES, HC_IMPORT_TYPES, isExportType, type HcDataType } from '@/lib/healthConnectMapping';
import { isIos } from '@/lib/platform';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import { Icon } from '@/ui/Icon';
import { Button } from '@/ui/controls';
import { CapHeader } from '@/ui/ListGroup';
import { ToggleRow } from '@/ui/manage/rows';
import { radius, spacing, useTheme } from '@/ui/theme';
import { useDoneOnChange } from '@/ui/useButtonAction';

const TITLES: Record<HcDataType, TranslationKey> = {
  heartRate: 'hc.type.heartRate',
  restingHeartRate: 'hc.type.restingHeartRate',
  hrv: 'hc.type.hrv',
  sleep: 'hc.type.sleep',
  exercise: 'hc.type.exercise',
  spo2: 'hc.type.spo2',
  respiratoryRate: 'hc.type.respiratoryRate',
  skinTemperature: 'hc.type.skinTemperature',
  activeCalories: 'hc.type.activeCalories',
  stepsExport: 'hc.type.stepsExport',
  weight: 'hc.type.weight',
  bodyFat: 'hc.type.bodyFat',
  steps: 'hc.type.steps',
  exerciseImport: 'hc.type.exerciseImport',
  leanBodyMass: 'hc.type.leanBodyMass',
  menstruation: 'hc.type.menstruation',
};

const SUBTITLES: Record<HcDataType, TranslationKey> = {
  heartRate: 'hc.type.heartRateBody',
  restingHeartRate: 'hc.type.nightlyBody',
  hrv: 'hc.type.nightlyBody',
  sleep: 'hc.type.sleepBody',
  exercise: 'hc.type.exerciseBody',
  spo2: 'hc.type.nightlyBody',
  respiratoryRate: 'hc.type.nightlyBody',
  skinTemperature: 'hc.type.skinTemperatureBody',
  activeCalories: 'hc.type.activeCaloriesBody',
  stepsExport: 'hc.type.stepsExportBody',
  weight: 'hc.type.weightBody',
  bodyFat: 'hc.type.bodyFatBody',
  steps: 'hc.type.stepsBody',
  exerciseImport: 'hc.type.exerciseImportBody',
  leanBodyMass: 'hc.type.leanBodyMassBody',
  menstruation: 'hc.type.menstruationBody',
};

const DETAILS: Partial<Record<HcDataType, TranslationKey>> = {
  activeCalories: 'hc.type.activeCaloriesDetail',
  stepsExport: 'hc.type.stepsExportDetail',
  exerciseImport: 'hc.type.exerciseImportDetail',
  leanBodyMass: 'hc.type.leanBodyMassDetail',
  menstruation: 'hc.type.menstruationDetail',
};

const NEW_TYPES: readonly HcDataType[] = ['activeCalories', 'stepsExport', 'exerciseImport', 'leanBodyMass', 'menstruation'];
const NEW_SWITCH_COUNT = NEW_TYPES.length + 1;

const NEEDS_WEIGHT: readonly HcDataType[] = ['bodyFat', 'leanBodyMass'];

function subtitleKey(type: HcDataType): TranslationKey {
  if (storedByPhone(type)) return SUBTITLES[type];
  if (androidOnly(type)) return 'hc.type.notOnIphone';
  return type === 'hrv' ? 'hc.type.hrvNotInApple' : 'hc.type.skinNotInApple';
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function syncedRecords(results: Partial<Record<HcDataType, HcTypeResult>>): number {
  return Object.values(results).reduce((sum, result) => sum + (result?.status === 'ok' ? result.count : 0), 0);
}

function resultText(t: ReturnType<typeof useT>['t'], type: HcDataType, result: HcTypeResult): string {
  switch (result.status) {
    case 'ok':
      return isExportType(type) ? t('hc.result.written', { count: result.count }) : t('hc.result.imported', { count: result.count });
    case 'denied':
      return t('hc.result.denied');
    case 'demo':
      return t('hc.result.demo');
    case 'error':
      return t(`hc.result.${result.step}`);
  }
}

function Unavailable({ title, body, action, onAction, testID }: { title: string; body: string; action?: string; onAction?: () => void; testID: string }) {
  const { t } = useT();
  const { refreshHealthConnect } = useAppData();
  return (
    <Card testID={testID} style={{ gap: spacing.sm }}>
      <AppText variant="bodyStrong">{title}</AppText>
      <AppText variant="label" muted>
        {body}
      </AppText>
      {action !== undefined && onAction !== undefined ? <Button label={action} onPress={onAction} testID={`${testID}-action`} /> : null}
      {action !== undefined ? <Button label={t('hc.checkAgain')} variant="tertiary" onPress={() => void refreshHealthConnect()} testID={`${testID}-recheck`} /> : null}
    </Card>
  );
}

export function HealthConnectPanel() {
  const { t } = useT();
  const { colors } = useTheme();
  const {
    healthConnect,
    settings,
    setHealthConnectType,
    setHealthConnectAfterSync,
    setHealthConnectSleepStages,
    requestHealthConnectAccess,
    syncHealthConnect,
    openHealthConnectSettings,
    installHealthConnect,
  } = useAppData();
  const { availability, state, syncing } = healthConnect;
  const granted = new Set(healthConnect.granted);
  const lastResults = Object.values(state.lastSync?.results ?? {});
  const [asked, setAsked] = useState(false);
  const synced = useDoneOnChange(state.lastSync?.at ?? null, syncing, asked && lastResults.length > 0 && lastResults.every((result) => result.status === 'ok'));

  useEffect(() => {
    if (synced) void feel('done');
  }, [synced]);
  const syncNow = async (): Promise<void> => {
    setAsked(true);
    try {
      await syncHealthConnect();
    } finally {
      setAsked(false);
    }
  };

  const ios = isIos();

  if (availability === 'unsupported') {
    return ios ? (
      <Unavailable testID="hc-unsupported" title={t('hc.unsupportedIos')} body={t('hc.unsupportedIosBody')} />
    ) : (
      <Unavailable testID="hc-unsupported" title={t('appSettings.integrations.androidOnly')} body={t('hc.androidOnlyBody')} />
    );
  }
  if (availability === 'not-entitled') {
    return <Unavailable testID="hc-not-entitled" title={t('hc.notEntitled')} body={t('hc.notEntitledBody')} />;
  }
  if (availability === 'checking') {
    return <Unavailable testID="hc-checking" title={t('hc.checking')} body={t(ios ? 'hc.introIos' : 'hc.intro')} />;
  }
  if (availability === 'not-installed') {
    return (
      <Unavailable
        testID="hc-not-installed"
        title={t('hc.notInstalled')}
        body={t('hc.notInstalledBody')}
        action={t('hc.install')}
        onAction={() => void installHealthConnect()}
      />
    );
  }
  if (availability === 'update-required') {
    return (
      <Unavailable
        testID="hc-update"
        title={t('hc.updateRequired')}
        body={t('hc.updateRequiredBody')}
        action={t('hc.update')}
        onAction={() => void installHealthConnect()}
      />
    );
  }

  const enabled = (type: HcDataType): boolean => (isExportType(type) ? state.export[type] : state.import[type]);
  const allTypes: HcDataType[] = [...HC_EXPORT_TYPES, ...HC_IMPORT_TYPES];
  const missing = allTypes.filter((type) => enabled(type) && !isGranted(granted, type));
  const anyOn = allTypes.some(enabled);
  const results = state.lastSync?.results ?? {};
  const newBadge = (testID: string) => <Chip label={t('hc.new')} tone="info" small testID={testID} />;
  const divider = { borderBottomWidth: 1, borderBottomColor: colors.border };
  const status =
    !anyOn
      ? { icon: colors.textMuted, background: colors.surfaceAlt, title: t('hc.status.off') }
      : missing.length > 0
        ? { icon: colors.warning, background: colors.warningSoft, title: t('hc.status.missing') }
        : { icon: colors.positive, background: colors.positiveSoft, title: t('hc.status.connected') };
  const statusBody =
    state.lastSync !== null
      ? t('hc.status.sent', { time: formatAgo(t, nowSeconds(), state.lastSync.at), count: syncedRecords(results) })
      : anyOn
        ? t('hc.never')
        : t('hc.status.offBody');

  const row = (type: HcDataType, last: boolean, disabled = false) => {
    const available = storedByPhone(type);
    const detail = DETAILS[type];
    return (
      <View key={type} testID={`hc-row-${type}`} style={last ? { paddingVertical: spacing.xs } : { paddingVertical: spacing.xs, ...divider }}>
        <ToggleRow
          title={t(TITLES[type])}
          subtitle={t(subtitleKey(type))}
          value={enabled(type)}
          onChange={(value) => void setHealthConnectType(type, value)}
          disabled={(disabled && !enabled(type)) || !available}
          badge={available && NEW_TYPES.includes(type) ? newBadge(`hc-new-${type}`) : undefined}
          testID={`hc-toggle-${type}`}
        />
        {enabled(type) && available && detail !== undefined ? (
          <AppText variant="caption" muted testID={`hc-detail-${type}`} style={{ paddingBottom: spacing.sm }}>
            {t(detail)}
          </AppText>
        ) : null}
        {enabled(type) && !isGranted(granted, type) ? (
          <AppText variant="caption" color={colors.warning} testID={`hc-denied-${type}`} style={{ paddingBottom: spacing.sm }}>
            {t('hc.denied')}
          </AppText>
        ) : null}
      </View>
    );
  };

  const stagesOn = state.export.sleep && state.sleepStages;
  const sleepStagesRow = (
    <View key="sleepStages" testID="hc-row-sleepStages" style={{ paddingVertical: spacing.xs, ...divider }}>
      <ToggleRow
        title={t('hc.type.sleepStages')}
        subtitle={t(ios ? 'hc.type.notOnIphone' : 'hc.type.sleepStagesBody')}
        value={!ios && stagesOn}
        onChange={(value) => void setHealthConnectSleepStages(value)}
        disabled={ios || !state.export.sleep}
        badge={ios ? undefined : newBadge('hc-new-sleepStages')}
        testID="hc-toggle-sleepStages"
      />
      {!ios && stagesOn ? (
        <AppText variant="caption" muted testID="hc-detail-sleepStages" style={{ paddingBottom: spacing.sm }}>
          {t('hc.type.sleepStagesDetail')}
        </AppText>
      ) : null}
    </View>
  );
  const firstNewExport = HC_EXPORT_TYPES.findIndex((type) => NEW_TYPES.includes(type));
  const exportRows = HC_EXPORT_TYPES.map((type, i) => row(type, i === HC_EXPORT_TYPES.length - 1));
  exportRows.splice(firstNewExport < 0 ? exportRows.length : firstNewExport, 0, sleepStagesRow);

  return (
    <View style={{ gap: spacing.md }} testID="hc-panel">
      <AppText variant="label" muted>
        {t(ios ? 'hc.introIos' : 'hc.intro')}
      </AppText>
      <Card testID="hc-status-card">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ width: 44, height: 44, borderRadius: radius.sm, backgroundColor: status.background, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="sync" color={status.icon} size={22} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <AppText variant="bodyStrong" testID="hc-status-title">
              {status.title}
            </AppText>
            <AppText variant="label" muted testID="hc-last-sync">
              {statusBody}
            </AppText>
          </View>
        </View>
      </Card>
      {ios ? (
        <View testID="hc-ios-missing" style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start', padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.infoSoft }}>
          <Icon name="info" color={colors.info} size={22} />
          <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
            <AppText variant="bodyStrong" color={colors.info}>
              {t('hc.iosMissingTitle', { count: NEW_SWITCH_COUNT })}
            </AppText>
            <AppText variant="label" color={colors.textSoft}>
              {t('hc.iosMissingBody')}
            </AppText>
          </View>
        </View>
      ) : null}
      <CapHeader title={t('hc.writeSection')} />
      <Card style={{ gap: 0, paddingVertical: spacing.xs }}>{exportRows}</Card>
      <AppText variant="caption" muted>
        {t('hc.window', { days: EXPORT_WINDOW_DAYS })}
      </AppText>
      {settings.dataSource === 'demo' ? (
        <AppText variant="label" color={colors.warning} testID="hc-demo-note">
          {t('hc.demoNote')}
        </AppText>
      ) : null}
      <CapHeader title={t('hc.readSection')} />
      <Card style={{ gap: 0, paddingVertical: spacing.xs }}>{HC_IMPORT_TYPES.map((type, i) => row(type, i === HC_IMPORT_TYPES.length - 1, NEEDS_WEIGHT.includes(type) && !state.import.weight))}</Card>
      {ios ? (
        <AppText variant="caption" muted testID="hc-read-note">
          {t('hc.readIosNote')}
        </AppText>
      ) : null}

      <Card style={{ gap: spacing.sm }}>
        <ToggleRow
          title={t('hc.afterSync')}
          subtitle={t('hc.afterSyncBody')}
          value={state.afterBandSync}
          onChange={(value) => void setHealthConnectAfterSync(value)}
          testID="hc-toggle-after-sync"
        />
        {missing.length > 0 ? <Button label={t('hc.allow')} variant="secondary" onPress={() => void requestHealthConnectAccess()} testID="hc-allow" /> : null}
        <Button
          label={syncing ? t('hc.syncing') : t('hc.syncNow')}
          onPress={() => void syncNow()}
          busy={syncing}
          done={synced}
          doneLabel={t('hc.synced')}
          disabled={!anyOn}
          reason={anyOn ? null : t('hc.syncNeedsSwitch')}
          testID="hc-sync"
        />
        {allTypes
          .filter((type) => results[type] !== undefined)
          .map((type) => {
            const result = results[type];
            if (result === undefined) return null;
            return (
              <View key={type} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }} testID={`hc-result-${type}`}>
                <AppText variant="label">{t(TITLES[type])}</AppText>
                <Chip
                  small
                  label={resultText(t, type, result)}
                  tone={result.status === 'ok' ? 'positive' : result.status === 'error' ? 'negative' : 'warning'}
                />
              </View>
            );
          })}
      </Card>

      <AppText variant="label" muted testID="hc-manage-body">
        {t(ios ? 'hc.manageBodyIos' : 'hc.manageBody')}
      </AppText>
      <Button label={t('hc.manage')} variant="tertiary" icon="link" onPress={openHealthConnectSettings} testID="hc-manage" />
    </View>
  );
}

import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAppData, useSyncProgress } from '@/data/context';
import { WEAR_LOCATIONS, type WearLocation } from '@/data/userData';
import { useT } from '@/i18n/useT';
import { formatAgo, formatNumber } from '@/lib/format';
import { feel } from '@/lib/haptics';
import { AppText } from '@/ui/AppText';
import { AutoSyncRow } from '@/ui/band/AutoSyncCard';
import { LowBatteryCard, LowBatteryReminderRow } from '@/ui/band/LowBatteryReminder';
import { bandPaired } from '@/ui/band/missing';
import { Card } from '@/ui/Card';
import type { ChipTone } from '@/ui/Chip';
import { Button, RadioRow, Toggle } from '@/ui/controls';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { pickDeviceState, type DeviceStateId } from '@/ui/manage/deviceState';
import { PageHero, StatusDotChip } from '@/ui/manage/PageHero';
import { NoticeCard } from '@/ui/NoticeCard';
import { Screen } from '@/ui/Screen';
import { SettingRowView, type SectionKit } from '@/ui/settings/SettingRowView';
import { useGeneralSettings } from '@/ui/settings/sections/GeneralSettings';
import { usePrivacySettings } from '@/ui/settings/sections/PrivacySettings';
import { settingById } from '@/ui/settings/settingsIndex';
import { Sheet } from '@/ui/Sheet';
import { SyncBanner } from '@/ui/SyncBanner';
import { spacing, useTheme, type ColorTokens } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';
import { GuideTarget } from '@/ui/guide/GuideProvider';
import { useDoneOnChange } from '@/ui/useButtonAction';

type Busy = 'test' | 'find' | 'stop' | 'hr' | null;

const FIND_BUZZ_MS = 6_000;

function WearLocationSheet({ visible, value, onPick, onClose }: { visible: boolean; value: WearLocation | null; onPick: (next: WearLocation) => void; onClose: () => void }) {
  const { t } = useT();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('device.wear.title')} subtitle={t('device.wear.sheetBody')} testID="wear-sheet">
      {WEAR_LOCATIONS.map((location) => (
        <RadioRow key={location} label={t(`device.wear.${location}`)} selected={value === location} onSelect={() => onPick(location)} testID={`wear-${location}`} />
      ))}
    </Sheet>
  );
}

const VERDICT_TONE: Readonly<Record<DeviceStateId, ChipTone>> = {
  syncing: 'info',
  dataAtRisk: 'negative',
  notConnected: 'warning',
  waitingForData: 'neutral',
  charging: 'positive',
  lowBattery: 'negative',
  firstDay: 'neutral',
};

function verdictColors(colors: ColorTokens, tone: ChipTone): { fg: string; bg: string } {
  switch (tone) {
    case 'positive':
      return { fg: colors.positive, bg: colors.positiveSoft };
    case 'negative':
      return { fg: colors.negative, bg: colors.negativeSoft };
    case 'warning':
      return { fg: colors.warning, bg: colors.warningSoft };
    case 'info':
      return { fg: colors.info, bg: colors.infoSoft };
    default:
      return { fg: colors.textMuted, bg: colors.surfaceAlt };
  }
}

function SettingRow({ id, kit }: { id: string; kit: SectionKit }) {
  const setting = settingById(id);
  return setting === undefined ? null : <SettingRowView setting={setting} binding={kit.bindings[id]} />;
}

export default function BandScreen() {
  const { device, days, sync, bandActions, userData, updateUserData, motion, motionActions, backup, settings, notice } = useAppData();
  const syncProgress = useSyncProgress();
  const { t, language } = useT();
  const { colors } = useTheme();
  const general = useGeneralSettings();
  const privacy = usePrivacySettings();
  const [busy, setBusy] = useState<Busy>(null);
  const [findActive, setFindActive] = useState(false);
  const [wearOpen, setWearOpen] = useState(false);

  useEffect(() => {
    if (!findActive) return;
    const timer = setTimeout(() => setFindActive(false), FIND_BUZZ_MS);
    return () => clearTimeout(timer);
  }, [findActive]);

  const syncing = device.connection === 'syncing' || syncProgress !== null;
  const [asked, setAsked] = useState(false);
  const synced = useDoneOnChange(device.lastSyncAt, syncing, asked && notice === null);
  useEffect(() => {
    if (synced) void feel('done');
  }, [synced]);
  const syncNow = async (): Promise<void> => {
    setAsked(true);
    try {
      await sync();
    } finally {
      setAsked(false);
    }
  };
  const blocked = busy !== null || device.connection === 'syncing' || device.connection === 'connecting';
  const nowS = Math.floor(Date.now() / 1000);
  const serial = device.serial ?? null;
  const paired = bandPaired(device) && !backup.pairAgain;
  const heroTitle = device.model === null ? (device.name ?? t('bandPage.noBand')) : t('more.deviceModel', { model: device.model });
  const hr = device.hrBroadcast;
  const hrStatus =
    hr === null
      ? t('device.actions.hrUnknown')
      : t(hr.reported === true ? 'device.actions.hrReported' : 'device.actions.hrLastSet', { state: t(hr.on ? 'bandConfig.on' : 'bandConfig.off'), ago: formatAgo(t, nowS, hr.at) });
  const demo = settings.dataSource === 'demo';
  const unpairable = paired && !demo;
  const pack = device.batteryPack;
  const packAt = pack === null ? null : (pack.socAt ?? pack.infoAt);
  const verdictId = pickDeviceState({ device, days, syncProgress, nowS });
  const locked = device.lockState === 'locked' && verdictId !== 'syncing';
  const verdict = verdictColors(colors, locked ? 'warning' : verdictId === null ? 'positive' : VERDICT_TONE[verdictId]);
  const verdictText = locked
    ? t('bandPage.verdict.locked')
    : verdictId === null
      ? t('bandPage.verdict.ok')
      : t(`states.${verdictId}.title`, verdictId === 'lowBattery' ? { percent: device.batteryPercent ?? 0 } : undefined);

  const run = async (label: Exclude<Busy, null>, task: () => Promise<boolean>): Promise<boolean> => {
    setBusy(label);
    try {
      return await task();
    } finally {
      setBusy(null);
    }
  };
  const find = async (): Promise<void> => {
    if (await run('find', () => bandActions.buzz('find'))) setFindActive(true);
  };
  const stop = async (): Promise<void> => {
    if (await run('stop', () => bandActions.stopBuzz())) setFindActive(false);
  };

  const header = (
    <>
      <TopBar title={t('bandPage.title')} />
      <GuideTarget id="band.status">
        <PageHero icon="band" iconColor={colors.text} iconBackground={colors.surfaceAlt} title={heroTitle} mono={serial === null ? undefined : t('device.hero.serial', { serial })} testID="band-hero">
          <StatusDotChip label={verdictText} color={verdict.fg} background={verdict.bg} testID="band-verdict" />
        </PageHero>
      </GuideTarget>
    </>
  );

  return (
    <Screen header={header} tint="neutral" testID="band-page">
      <NoticeCard />
      <SyncBanner detailed />
      <LowBatteryCard nowS={nowS} />

      {device.lockState === 'locked' ? (
        <Card tone="warning" style={{ gap: 6 }}>
          <AppText variant="bodyStrong" color={colors.warning}>
            {t('lock.locked.title')}
          </AppText>
          <AppText variant="body">{t('lock.locked.body')}</AppText>
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <GuideTarget id="band.sync" style={{ flexGrow: 2 }}>
          <Button label={syncing ? t('band.syncing') : t('band.sync')} onPress={() => void syncNow()} busy={syncing} done={synced} doneLabel={t('band.synced')} testID="sync-button" />
        </GuideTarget>
        {findActive ? (
          <Button label={t('device.actions.stop')} variant="soft" onPress={() => void stop()} disabled={busy !== null} testID="buzz-stop" style={{ flexGrow: 1 }} />
        ) : (
          <Button label={t('device.find')} variant="soft" onPress={() => void find()} disabled={blocked} testID="buzz-find" style={{ flexGrow: 1 }} />
        )}
        <Button label={t('device.buzz')} variant="soft" onPress={() => void run('test', () => bandActions.buzz('test'))} disabled={blocked} testID="buzz-test" style={{ flexGrow: 1 }} />
      </View>
      <AppText variant="caption" muted testID="band-actions-note">
        {t('youBand.actionsNote')}
      </AppText>

      <ListGroup>
        <AutoSyncRow />
        <ListRow title={t('youBand.readings.title')} subtitle={t('youBand.readings.rowBody')} href="/band/readings" testID="readings-row" />
        <GuideTarget id="band.diagnostics">
          <ListRow title={t('youBand.diagRow.title')} subtitle={t('youBand.diagRow.body')} href="/band/diagnostics" testID="diagnostics-row" />
        </GuideTarget>
      </ListGroup>

      <CapHeader title={t('bandPage.settingsSection')} />
      <ListGroup>
        <LowBatteryReminderRow />
        <View style={{ paddingVertical: spacing.md, gap: spacing.sm }} testID="hr-row">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{ flex: 1, gap: 3 }}>
              <AppText variant="body" style={{ fontWeight: '500' }}>
                {t('device.broadcast')}
              </AppText>
              <AppText variant="label" muted>
                {t('youBand.broadcastBody')}
              </AppText>
            </View>
            {hr === null ? null : (
              <Toggle label={t('device.broadcast')} value={hr.on} disabled={blocked} onChange={(on) => void run('hr', () => bandActions.setHeartRateBroadcast(on))} testID="hr-toggle" />
            )}
          </View>
          {hr === null ? (
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button label={t('device.broadcastOn')} variant="soft" compact onPress={() => void run('hr', () => bandActions.setHeartRateBroadcast(true))} disabled={blocked} testID="hr-on" />
              <Button label={t('device.broadcastOff')} variant="soft" compact onPress={() => void run('hr', () => bandActions.setHeartRateBroadcast(false))} disabled={blocked} testID="hr-off" />
            </View>
          ) : null}
          <AppText variant="caption" muted>
            {t('device.actions.hrBody')}
          </AppText>
          <AppText variant="caption" soft testID="hr-broadcast-status">
            {hrStatus}
          </AppText>
        </View>
        <View style={{ paddingVertical: spacing.md, gap: spacing.sm }} testID="motion-row">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{ flex: 1, gap: 3 }}>
              <AppText variant="body" style={{ fontWeight: '500' }}>
                {t('device.motion')}
              </AppText>
              <AppText variant="label" muted>
                {t('device.motionBody')}
              </AppText>
            </View>
            <Toggle label={t('device.motion')} value={motion.highRate} onChange={(on) => void motionActions.setHighRate(on)} testID="motion-toggle" />
          </View>
          <AppText variant="caption" muted>
            {t('device.motionCaption')}
          </AppText>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md }} testID="auto-sets-row">
          <View style={{ flex: 1, gap: 3 }}>
            <AppText variant="body" style={{ fontWeight: '500' }}>
              {t('strength.autoSets')}
            </AppText>
            <AppText variant="label" muted>
              {t('strength.autoSetsSub')}
            </AppText>
          </View>
          <Toggle label={t('strength.autoSets')} value={motion.autoSets} onChange={(on) => void motionActions.setAutoSets(on)} testID="auto-sets-toggle" />
        </View>
        <ListRow
          title={t('device.wear.title')}
          value={userData.wearLocation === null ? t('device.wear.notSet') : t(`device.wear.${userData.wearLocation}`)}
          onPress={() => setWearOpen(true)}
          testID="wear-row"
        />
        <SettingRow id="wornSince" kit={privacy} />
        <SettingRow id="officialAppMode" kit={general} />
      </ListGroup>
      <AppText variant="caption" muted testID="low-battery-foot">
        {t('bandPage.lowBattery.foot')}
      </AppText>

      <CapHeader title={t('youBand.otherSection')} />
      <ListGroup>
        <ListRow
          title={t('device.batteryPack')}
          subtitle={pack?.socPercent == null || packAt === null ? t('device.pack.experimental') : t('bandPage.packValue', { charge: formatNumber(pack.socPercent, 0, language), ago: formatAgo(t, nowS, packAt) })}
          href="/band/battery-pack"
          testID="pack-row"
        />
        <ListRow title={paired ? t('bandPage.pairAnother') : t('band.pair')} subtitle={t('bandPage.pairBody')} href="/onboarding/pair" testID="pair-link" />
        <ListRow
          title={t('device.unpair')}
          subtitle={t(unpairable ? 'bandPage.unpairBody' : 'bandPage.unpairNone')}
          destructive
          disabled={!unpairable}
          onPress={() => router.push('/settings/safety-lock')}
          testID="danger-entry"
        />
      </ListGroup>
      <AppText variant="caption" muted>
        {t('device.dangerNote')}
      </AppText>
      <AppText variant="caption" muted testID="firmware-foot">
        {`${t('device.firmwareTitle')}. ${t('device.firmwareBody')}`}
      </AppText>

      <WearLocationSheet
        visible={wearOpen}
        value={userData.wearLocation}
        onClose={() => setWearOpen(false)}
        onPick={(wearLocation) => {
          setWearOpen(false);
          void updateUserData({ wearLocation });
        }}
      />
      {privacy.sheets}
    </Screen>
  );
}

import { router } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { changeSummary, parseBandConfig } from '@/data/bandConfig';
import { useAppData, useSyncProgress } from '@/data/context';
import { signalStrength } from '@/data/onboarding';
import type { BandEventView, LockState } from '@/data/types';
import { WEAR_LOCATIONS, type WearLocation } from '@/data/userData';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { formatAgo, formatClock, formatNumber, formatShortDay } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Chip, type ChipTone } from '@/ui/Chip';
import { Button, RadioRow, Toggle } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { CHARGING_REPORT_FRESH_S, pickDeviceState, type DeviceStateId } from '@/ui/manage/deviceState';
import { PageHero, StatusDotChip } from '@/ui/manage/PageHero';
import { NoticeCard } from '@/ui/NoticeCard';
import { Screen } from '@/ui/Screen';
import { Sheet } from '@/ui/Sheet';
import { SyncBanner } from '@/ui/SyncBanner';
import { spacing, useTheme, type ColorTokens } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

type Busy = 'test' | 'find' | 'stop' | 'hr' | null;

const FIND_BUZZ_MS = 6_000;
const EVENT_LIMIT = 8;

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

interface StatusRowProps {
  label: string;
  value: string;
  detail?: string;
  chip?: ReactNode;
  onPress?: () => void;
  testID: string;
}

function StatusRow({ label, value, detail, chip, onPress, testID }: StatusRowProps) {
  const { colors } = useTheme();
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.md }}>
      <View style={{ flex: 1, gap: 3, minWidth: 0 }} testID={`${testID}-text`}>
        <AppText variant="body" style={{ fontWeight: '500' }}>
          {label}
        </AppText>
        <AppText variant="label" muted>
          {value}
        </AppText>
        {detail === undefined ? null : (
          <AppText variant="caption" soft>
            {detail}
          </AppText>
        )}
        {chip === undefined ? null : <View style={{ flexDirection: 'row', marginTop: 3 }}>{chip}</View>}
      </View>
      {onPress === undefined ? null : <Icon name="chevronRight" color={colors.textMuted} size={18} />}
    </View>
  );
  if (onPress === undefined) return <View testID={testID}>{content}</View>;
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      {content}
    </Pressable>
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

function EventList({ events }: { events: readonly BandEventView[] | null }) {
  const { t, language } = useT();
  const nowS = Math.floor(Date.now() / 1000);
  const today = unixToIsoDate(nowS, deviceTzOffsetS(new Date(nowS * 1000)));
  if (events === null) return null;
  if (events.length === 0) {
    return (
      <AppText variant="label" muted testID="band-events-empty">
        {t('bandPage.eventsEmpty')}
      </AppText>
    );
  }
  const when = (t0: number): string => {
    const tz = deviceTzOffsetS(new Date(t0 * 1000));
    const day = unixToIsoDate(t0, tz);
    return day === today ? formatClock(t0, tz) : `${formatShortDay(day, language)} ${formatClock(t0, tz)}`;
  };
  return (
    <ListGroup>
      {[...events]
        .sort((a, b) => b.t - a.t)
        .map((event, index) => (
          <View key={`${event.t}-${event.kind}-${index}`} testID={`band-event-${index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, paddingVertical: spacing.sm }}>
            <AppText variant="label" muted numeric style={{ minWidth: 76 }}>
              {when(event.t)}
            </AppText>
            <AppText variant="body" style={{ flex: 1, minWidth: 0 }}>
              {t(event.text, event.params)}
            </AppText>
          </View>
        ))}
    </ListGroup>
  );
}

export default function BandScreen() {
  const { device, days, sync, bandActions, userData, updateUserData, motion, motionActions, bandEvents, lastSignal } = useAppData();
  const syncProgress = useSyncProgress();
  const { t, language } = useT();
  const { colors } = useTheme();
  const [busy, setBusy] = useState<Busy>(null);
  const [findActive, setFindActive] = useState(false);
  const [wearOpen, setWearOpen] = useState(false);
  const [events, setEvents] = useState<BandEventView[] | null>(null);
  const config = useMemo(() => parseBandConfig(device.configSnapshot), [device.configSnapshot]);

  useEffect(() => {
    if (!findActive) return;
    const timer = setTimeout(() => setFindActive(false), FIND_BUZZ_MS);
    return () => clearTimeout(timer);
  }, [findActive]);

  useEffect(() => {
    let alive = true;
    void bandEvents(EVENT_LIMIT).then(
      (next) => {
        if (alive) setEvents(next);
      },
      () => {
        if (alive) setEvents([]);
      },
    );
    return () => {
      alive = false;
    };
  }, [bandEvents, device.lastSyncAt]);

  const syncing = device.connection === 'syncing' || syncProgress !== null;
  const blocked = busy !== null || device.connection === 'syncing' || device.connection === 'connecting';
  const unknown = t('band.unknown');
  const nowS = Math.floor(Date.now() / 1000);
  const wear = device.band?.wear ?? null;
  const charging = device.band?.charging ?? null;
  const boot = device.band?.boot ?? null;
  const serial = device.serial ?? null;
  const paired = device.name !== null || device.model !== null;
  const lockBody: Record<LockState, string> = {
    open: t('lock.open.body'),
    locked: t('lock.locked.body'),
    'no-data': t('lock.no-data.body'),
    unknown: t('lock.unknown.body'),
  };
  const heroTitle = device.model === null ? (device.name ?? unknown) : t('more.deviceModel', { model: device.model });
  const summary = config.status === 'ok' ? changeSummary(config.snapshot) : null;
  const hr = device.hrBroadcast;
  const hrStatus =
    hr === null ? t('device.actions.hrUnknown') : t('device.actions.hrLastSet', { state: t(hr.on ? 'bandConfig.on' : 'bandConfig.off'), ago: formatAgo(t, nowS, hr.at) });
  const signal = lastSignal();
  const strength = signal === null ? null : signalStrength(signal.rssi);
  const pack = device.batteryPack;
  const packAt = pack === null ? null : (pack.socAt ?? pack.infoAt);
  const verdictId = pickDeviceState({ device, days, syncProgress, nowS });
  const verdict = verdictColors(colors, verdictId === null ? 'positive' : VERDICT_TONE[verdictId]);
  const verdictText =
    verdictId === null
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

  const batteryValue =
    device.batteryPercent === null
      ? t('device.tile.batteryMissing')
      : device.lastSyncAt === null
        ? `${device.batteryPercent}${t('unit.percent')}`
        : t('bandPage.status.batteryValue', { percent: device.batteryPercent, ago: formatAgo(t, nowS, device.lastSyncAt) });
  const chargingValue =
    charging === null
      ? unknown
      : t('bandPage.status.chargingValue', {
          state: t(charging.charging && nowS - charging.at < CHARGING_REPORT_FRESH_S ? 'device.status.chargingYes' : 'device.status.chargingNo'),
          ago: formatAgo(t, nowS, charging.at),
        });
  const lastSyncValue =
    device.lastSyncAt === null
      ? t('band.neverSynced')
      : device.lastSyncCounts === null
        ? formatAgo(t, nowS, device.lastSyncAt)
        : t('bandPage.status.lastSyncValue', { ago: formatAgo(t, nowS, device.lastSyncAt), count: device.lastSyncCounts.saved });
  const wearValue = wear === null ? unknown : t('bandPage.status.wearValue', { state: t(wear.phase === 'on' ? 'device.status.onWrist' : 'device.status.offWrist'), ago: formatAgo(t, nowS, wear.since) });
  const firmwareValue =
    device.firmware === null
      ? unknown
      : boot?.signalProcessingVersion == null
        ? device.firmware
        : t('bandPage.status.firmwareValue', { firmware: device.firmware, version: boot.signalProcessingVersion });
  const restartsValue =
    boot?.bootCount == null ? unknown : boot.lastBootAt === null ? String(boot.bootCount) : t('bandPage.status.restartsValue', { count: boot.bootCount, ago: formatAgo(t, nowS, boot.lastBootAt) });
  const restartsDetail = boot?.rebootReason == null ? undefined : t('bandPage.status.restartsReason', { reason: `0x${boot.rebootReason.toString(16).padStart(4, '0')}` });
  const signalValue =
    signal === null
      ? t('bandPage.signal.none')
      : strength === null
        ? `${signal.rssi} dBm`
        : t('bandPage.signal.value', { rssi: signal.rssi, strength: t(`onboarding.pair.signal.${strength}`) });
  const signalDetail = signal === null ? undefined : t(signal.source === 'pairing' ? 'bandPage.signal.atPairing' : 'bandPage.signal.atConnection', { ago: formatAgo(t, nowS, signal.at) });

  const header = (
    <>
      <TopBar title={t('bandPage.title')} />
      <PageHero icon="band" iconColor={colors.text} iconBackground={colors.surfaceAlt} title={heroTitle} mono={serial === null ? undefined : t('device.hero.serial', { serial })} testID="band-hero">
        <StatusDotChip label={verdictText} color={verdict.fg} background={verdict.bg} testID="band-verdict" />
      </PageHero>
    </>
  );

  return (
    <Screen header={header} tint="neutral" testID="band-page">
      <NoticeCard />
      <SyncBanner detailed />

      {device.lockState === 'locked' ? (
        <Card tone="warning" style={{ gap: 6 }}>
          <AppText variant="bodyStrong" color={colors.warning}>
            {t('lock.locked.title')}
          </AppText>
          <AppText variant="body">{lockBody.locked}</AppText>
        </Card>
      ) : null}

      <CapHeader title={t('bandPage.statusSection')} />
      <ListGroup>
        <StatusRow testID="band-status-connection" label={t('band.connection')} value={t(`connection.${device.connection}`)} />
        <StatusRow testID="band-status-battery" label={t('band.battery')} value={batteryValue} />
        <StatusRow testID="band-status-charging" label={t('device.status.charging')} value={chargingValue} />
        <StatusRow testID="band-status-last-sync" label={t('band.lastSync')} value={lastSyncValue} />
        <StatusRow
          testID="band-status-waiting"
          label={t('bandPage.status.waiting')}
          value={device.backlogPages === null ? unknown : t('bandPage.status.waitingValue', { count: device.backlogPages })}
        />
        <StatusRow testID="band-status-wear" label={t('device.status.wear')} value={wearValue} />
        <StatusRow testID="band-status-history" label={t('bandPage.status.history')} value={t(`bandPage.history.${device.lockState}`)} />
        <StatusRow testID="band-status-firmware" label={t('band.firmware')} value={firmwareValue} />
        <StatusRow testID="band-status-restarts" label={t('device.info.restarts')} value={restartsValue} detail={restartsDetail} onPress={() => router.push('/band/diagnostics')} />
        <StatusRow
          testID="band-status-battery-health"
          label={t('device.tile.health')}
          value={t('bandPage.notReported')}
          chip={<Chip label={t('device.pack.notReported')} small />}
        />
        <StatusRow testID="band-status-signal" label={t('bandPage.status.signal')} value={signalValue} detail={signalDetail} />
      </ListGroup>
      {device.lockState !== 'open' && device.lockState !== 'locked' ? (
        <AppText variant="label" muted>
          {lockBody[device.lockState]}
        </AppText>
      ) : null}
      <Card style={{ flexDirection: 'row', gap: spacing.md, backgroundColor: colors.surfaceAlt }}>
        <Icon name="lock" color={colors.textSoft} size={16} />
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="bodyStrong">{t('device.firmwareTitle')}</AppText>
          <AppText variant="body" soft>
            {t('device.firmwareBody')}
          </AppText>
        </View>
      </Card>

      <CapHeader title={t('bandPage.actionsSection')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Button label={syncing ? t('band.syncing') : t('band.sync')} onPress={() => void sync()} disabled={syncing} testID="sync-button" style={{ flexGrow: 1 }} />
        {findActive ? (
          <Button label={t('device.actions.stop')} variant="soft" onPress={() => void stop()} disabled={busy !== null} testID="buzz-stop" style={{ flexGrow: 1 }} />
        ) : (
          <Button label={t('device.find')} variant="soft" onPress={() => void find()} disabled={blocked} testID="buzz-find" style={{ flexGrow: 1 }} />
        )}
        <Button label={t('device.buzz')} variant="soft" onPress={() => void run('test', () => bandActions.buzz('test'))} disabled={blocked} testID="buzz-test" style={{ flexGrow: 1 }} />
      </View>
      <View style={{ gap: 2 }}>
        <AppText variant="caption" muted>
          {`${t('device.findTitle')}: ${t('device.findBody')}`}
        </AppText>
        <AppText variant="caption" muted>
          {`${t('device.haptics')}: ${t('device.hapticsBody')}`}
        </AppText>
        <AppText variant="caption" muted>
          {t('device.rangeNote')}
        </AppText>
      </View>
      <ListGroup>
        <View style={{ paddingVertical: spacing.md, gap: spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{ flex: 1, gap: 3 }}>
              <AppText variant="body" style={{ fontWeight: '500' }}>
                {t('device.broadcast')}
              </AppText>
              <AppText variant="label" muted>
                {t('device.broadcastBody')}
              </AppText>
            </View>
            {hr === null ? null : (
              <Toggle
                label={t('device.broadcast')}
                value={hr.on}
                disabled={blocked}
                onChange={(on) => void run('hr', () => bandActions.setHeartRateBroadcast(on))}
                testID="hr-toggle"
              />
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
        <ListRow
          title={t('device.wear.title')}
          subtitle={userData.wearLocation === null ? t('device.wear.notSet') : t(`device.wear.${userData.wearLocation}`)}
          onPress={() => setWearOpen(true)}
          testID="wear-row"
        />
      </ListGroup>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm }}>
        <AppText variant="capLarge" muted style={{ flexShrink: 1 }}>
          {t('bandPage.eventsSection')}
        </AppText>
        <Chip label={t('bandPage.new')} tone="info" small />
      </View>
      <View testID="band-events">
        <EventList events={events} />
      </View>

      <CapHeader title={t('bandPage.moreSection')} />
      <ListGroup>
        <ListRow
          title={t('device.batteryPack')}
          subtitle={pack?.socPercent == null || packAt === null ? t('device.pack.experimental') : t('bandPage.packValue', { charge: formatNumber(pack.socPercent, 0, language), ago: formatAgo(t, nowS, packAt) })}
          href="/band/battery-pack"
          testID="pack-row"
        />
        <ListRow
          title={t('device.config')}
          subtitle={summary === null ? t('device.configNotRead') : t('device.configMatch', { unchanged: summary.unchanged, total: summary.total })}
          href="/band/configuration"
          testID="config-row"
        />
        <ListRow title={t('bandPage.raw.title')} subtitle={t('bandPage.raw.rowBody')} href="/band/raw" testID="raw-row" />
        <ListRow title={t('bandPage.diag.title')} subtitle={t('bandPage.diag.rowBody')} href="/band/diagnostics" testID="diagnostics-row" />
        <ListRow title={paired ? t('bandPage.pairAnother') : t('band.pair')} subtitle={t('bandPage.pairBody')} href="/onboarding/pair" testID="pair-link" />
        <ListRow
          title={t('device.unpair')}
          subtitle={t('bandPage.unpairBody')}
          chip={<Chip label={t('bandPage.notBuilt')} tone="warning" small />}
          destructive
          onPress={() => router.push('/settings/safety-lock')}
          testID="danger-entry"
        />
      </ListGroup>
      <AppText variant="label" muted>
        {t('device.dangerNote')}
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
    </Screen>
  );
}

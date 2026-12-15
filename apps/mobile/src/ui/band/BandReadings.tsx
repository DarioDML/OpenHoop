import { router } from 'expo-router';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { signalStrength } from '@/data/onboarding';
import type { BandEventView } from '@/data/types';
import { useViewRange } from '@/data/ViewRangeProvider';
import { countKey, type TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { formatAgo, formatClock, formatDuration, formatShortDay } from '@/lib/format';
import { formatTemperature } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { withOwnSyncs } from '@/ui/band/AutoSyncCard';
import { missingBacklog, missingBandValue } from '@/ui/band/missing';
import { Card } from '@/ui/Card';
import { Chip } from '@/ui/Chip';
import type { ExplainTarget } from '@/ui/explain/ExplainProvider';
import { MetricName } from '@/ui/explain/MetricName';
import { Icon } from '@/ui/Icon';
import { ListGroup } from '@/ui/ListGroup';
import { MissingValue } from '@/ui/MetricTile';
import { KeyValueRow } from '@/ui/manage/rows';
import { spacing, useTheme } from '@/ui/theme';

const EVENT_LIMIT = 8;

interface StatusRowProps {
  label: string;
  value: string | ReactElement;
  detail?: string;
  note?: string;
  explain?: ExplainTarget;
  chip?: ReactNode;
  onPress?: () => void;
  testID: string;
}

function StatusRow({ label, value, detail, note, explain, chip, onPress, testID }: StatusRowProps) {
  const { colors } = useTheme();
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.md }}>
      <View style={{ flex: 1, gap: 3, minWidth: 0 }} testID={`${testID}-text`}>
        {explain === undefined ? (
          <AppText variant="body" style={{ fontWeight: '500' }}>
            {label}
          </AppText>
        ) : (
          <MetricName target={explain} label={label} variant="body" muted={false} testID={`${testID}-name`} />
        )}
        {typeof value === 'string' ? (
          <AppText variant="label" muted>
            {value}
          </AppText>
        ) : (
          value
        )}
        {detail === undefined ? null : (
          <AppText variant="caption" soft>
            {detail}
          </AppText>
        )}
        {note === undefined ? null : (
          <AppText variant="caption" muted>
            {note}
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

export function BandStatusList() {
  const { device, days, settings, lastSignal } = useAppData();
  const { day: viewedDay, isLatest } = useViewRange();
  const { t, language } = useT();
  const missing = t(missingBandValue(device));
  const nowS = Math.floor(Date.now() / 1000);
  const wear = device.band?.wear ?? null;
  const charging = device.band?.charging ?? null;
  const boot = device.band?.boot ?? null;
  const demo = settings.dataSource === 'demo';
  const signal = demo ? null : lastSignal();
  const strength = signal === null ? null : signalStrength(signal.rssi);
  const wornIndex = days.findIndex((record) => record.day === viewedDay);
  const worn = wornIndex < 0 ? undefined : days[wornIndex]?.worn;
  const wornShown = worn?.value == null ? null : formatDuration(t, worn.value);
  const wornTarget: ExplainTarget | undefined =
    wornIndex < 0 ? undefined : { term: 'wearTime', index: wornIndex, shown: { value: wornShown, unit: null, reason: worn === undefined ? 'no-data' : worn.reason } };
  const wornValue = wornTarget === undefined ? missing : wornShown === null ? <MissingValue target={wornTarget} testID="band-status-worn-value" /> : wornShown;
  const wornDetail = isLatest || wornIndex < 0 ? undefined : t('bandPage.status.wornOn', { day: formatShortDay(viewedDay, language) });

  const batteryValue =
    device.batteryPercent === null
      ? t('device.tile.batteryMissing')
      : device.lastSyncAt === null
        ? `${device.batteryPercent}${t('unit.percent')}`
        : t('bandPage.status.batteryValue', { percent: device.batteryPercent, ago: formatAgo(t, nowS, device.lastSyncAt) });
  const chargingValue =
    charging === null
      ? missing
      : t('bandPage.status.chargingValue', {
          state: t(charging.charging ? 'device.status.chargingYes' : 'device.status.chargingNo'),
          ago: formatAgo(t, nowS, charging.at),
        });
  const lastSyncValue =
    device.lastSyncAt === null
      ? t('band.neverSynced')
      : device.lastSyncCounts === null
        ? formatAgo(t, nowS, device.lastSyncAt)
        : t(countKey(device.lastSyncCounts.saved, 'bandPage.status.lastSyncValueOne', 'bandPage.status.lastSyncValue'), {
            ago: formatAgo(t, nowS, device.lastSyncAt),
            count: device.lastSyncCounts.saved,
          });
  const waitingValue =
    device.backlogPages === null
      ? t(missingBacklog(device))
      : t(countKey(device.backlogPages, 'bandPage.status.waitingValueOne', 'bandPage.status.waitingValue'), { count: device.backlogPages });
  const wearValue = wear === null ? missing : t('bandPage.status.wearValue', { state: t(wear.phase === 'on' ? 'device.status.onWrist' : 'device.status.offWrist'), ago: formatAgo(t, nowS, wear.since) });
  const firmwareValue =
    device.firmware === null
      ? missing
      : boot?.signalProcessingVersion == null
        ? device.firmware
        : t('bandPage.status.firmwareValue', { firmware: device.firmware, version: boot.signalProcessingVersion });
  const restartsValue =
    boot?.bootCount == null ? missing : boot.lastBootAt === null ? String(boot.bootCount) : t('bandPage.status.restartsValue', { count: boot.bootCount, ago: formatAgo(t, nowS, boot.lastBootAt) });
  const restartsDetail = boot?.rebootReason == null ? undefined : t('bandPage.status.restartsReason', { reason: `0x${boot.rebootReason.toString(16).padStart(4, '0')}` });
  const health = device.band?.battery ?? null;
  const healthCapacity = Math.round(health?.fullChargeMah ?? 0);
  const healthValue =
    health === null ? missing : health.percent === null ? t('bandPage.health.capacity', { capacity: healthCapacity }) : t('bandPage.health.value', { percent: health.percent });
  const healthDetail =
    health === null
      ? undefined
      : health.percent === null || health.cycleCount === null || health.reportedAt === null
        ? t('bandPage.health.noPercent')
        : t(countKey(health.cycleCount, 'bandPage.health.detailOne', 'bandPage.health.detail'), {
            capacity: healthCapacity,
            count: health.cycleCount,
            ago: formatAgo(t, nowS, health.reportedAt),
          });
  const healthNote = health === null || health.percent === null ? undefined : t(health.estimated ? 'bandPage.health.explainEstimated' : 'bandPage.health.explain');
  const signalUnit = t('bandPage.signal.unit');
  const signalValue = demo
    ? t('bandPage.signal.demo')
    : signal === null
      ? t('bandPage.signal.none')
      : strength === null
        ? t('bandPage.signal.valuePlain', { rssi: signal.rssi, unit: signalUnit })
        : t('bandPage.signal.value', { rssi: signal.rssi, unit: signalUnit, strength: t(`onboarding.pair.signal.${strength}`) });
  const signalDetail = signal === null ? undefined : t(signal.source === 'pairing' ? 'bandPage.signal.atPairing' : 'bandPage.signal.atConnection', { ago: formatAgo(t, nowS, signal.at) });

  return (
    <ListGroup>
      <StatusRow testID="band-status-connection" label={t('band.connection')} value={t(`connection.${device.connection}`)} />
      <StatusRow testID="band-status-battery" label={t('bandPage.status.bandBattery')} value={batteryValue} />
      <StatusRow testID="band-status-charging" label={t('device.status.charging')} value={chargingValue} />
      <StatusRow testID="band-status-last-sync" label={t('band.lastSync')} value={lastSyncValue} />
      <StatusRow testID="band-status-waiting" label={t('bandPage.status.waiting')} value={waitingValue} />
      <StatusRow testID="band-status-wear" label={t('device.status.wear')} value={wearValue} />
      <StatusRow testID="band-status-worn" label={t('bandPage.status.worn')} value={wornValue} detail={wornDetail} explain={wornTarget} />
      <StatusRow testID="band-status-history" label={t('bandPage.status.history')} value={t(`bandPage.history.${device.lockState}`)} />
      <StatusRow testID="band-status-firmware" label={t('band.firmware')} value={firmwareValue} />
      <StatusRow
        testID="band-status-restarts"
        label={t('device.info.restarts')}
        value={restartsValue}
        detail={restartsDetail}
        onPress={() => router.push({ pathname: '/band/diagnostics', params: { part: 'restarts' } })}
      />
      <StatusRow testID="band-status-battery-health" label={t('device.tile.health')} value={healthValue} detail={healthDetail} note={healthNote} />
      <StatusRow testID="band-status-signal" label={t('bandPage.status.signal')} value={signalValue} detail={signalDetail} note={demo ? undefined : t('bandPage.signal.explain', { unit: signalUnit })} />
    </ListGroup>
  );
}

export function FirmwareNote() {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <Card style={{ flexDirection: 'row', gap: spacing.md, backgroundColor: colors.surfaceAlt }} testID="firmware-note">
      <Icon name="lock" color={colors.textSoft} size={16} />
      <View style={{ flex: 1, gap: 4 }}>
        <AppText variant="bodyStrong">{t('device.firmwareTitle')}</AppText>
        <AppText variant="body" soft>
          {t('device.firmwareBody')}
        </AppText>
      </View>
    </Card>
  );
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

export function BandEvents() {
  const { t } = useT();
  const { device, bandEvents, backgroundSync } = useAppData();
  const [events, setEvents] = useState<BandEventView[] | null>(null);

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

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm }}>
        <AppText variant="section" style={{ flexShrink: 1 }}>
          {t('bandPage.eventsSection')}
        </AppText>
        <Chip label={t('bandPage.new')} tone="info" small />
      </View>
      <View testID="band-events">
        <EventList events={withOwnSyncs(events, backgroundSync.log, EVENT_LIMIT)} />
      </View>
    </>
  );
}

export function HelloList() {
  const { t } = useT();
  const { device } = useAppData();
  const nowS = Math.floor(Date.now() / 1000);
  const hello = device.hello ?? null;
  const helloAbsent = hello === null ? t(missingBacklog(device)) : t('bandPage.diag.helloUnsupported');
  const pcbaText = hello?.pcbaId == null ? helloAbsent : hello.pcbaId === 0 ? t('bandPage.diag.pcbaEmpty') : String(hello.pcbaId);
  const reported = (value: boolean | null | undefined, yes: TranslationKey, no: TranslationKey): string => (value == null ? helloAbsent : t(value ? yes : no));
  return (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="caption" muted>
        {t('bandPage.diag.helloSectionBody')}
      </AppText>
      <ListGroup>
        <KeyValueRow testID="hello-wrist" label={t('device.status.wear')} value={reported(hello?.onWrist, 'device.status.onWrist', 'device.status.offWrist')} />
        <KeyValueRow testID="hello-charging" label={t('device.status.charging')} value={reported(hello?.charging, 'device.status.chargingYes', 'device.status.chargingNo')} />
        <KeyValueRow testID="hello-broadcast" label={t('device.broadcast')} value={reported(hello?.hrBroadcast, 'bandConfig.on', 'bandConfig.off')} />
        <KeyValueRow testID="hello-sigproc" label={t('dev.version.signal')} value={hello?.sigprocVersion ?? helloAbsent} />
        <KeyValueRow testID="hello-pcba" label={t('bandPage.diag.pcbaId')} value={pcbaText} />
      </ListGroup>
      {hello === null ? null : (
        <AppText variant="caption" muted testID="hello-read">
          {t('bandPage.diag.helloRead', { ago: formatAgo(t, nowS, hello.at) })}
        </AppText>
      )}
    </View>
  );
}

export function BatteryTempList() {
  const { t, language } = useT();
  const { device, settings } = useAppData();
  const nowS = Math.floor(Date.now() / 1000);
  const missing = t(missingBandValue(device));
  const temps = device.band?.batteryTemps ?? null;
  const temperature = (celsius: number | undefined): string => {
    if (celsius === undefined) return missing;
    const { value, unit } = formatTemperature(celsius, settings.units, language);
    return `${value} ${unit}`;
  };
  return (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="caption" muted>
        {t('bandPage.diag.tempSectionBody')}
      </AppText>
      <ListGroup>
        <KeyValueRow testID="battery-temp-ambient" label={t('bandPage.diag.tempAmbient')} value={temperature(temps?.ambientC)} />
        <KeyValueRow testID="battery-temp-cell" label={t('bandPage.diag.tempCell')} value={temperature(temps?.cellC)} />
      </ListGroup>
      {temps === null ? null : (
        <AppText variant="caption" muted testID="battery-temp-read">
          {t('bandPage.diag.tempRead', { ago: formatAgo(t, nowS, temps.at) })}
        </AppText>
      )}
    </View>
  );
}

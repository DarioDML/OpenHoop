import type { SyncDiagnostics } from '@openhoop/core';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import type { ConsoleLineView, DataSource } from '@/data/types';
import { countKey, type TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS } from '@/lib/dates';
import { formatAgo, formatClock } from '@/lib/format';
import { formatTemperature } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { missingBacklog, missingBandValue } from '@/ui/band/missing';
import { SelfTestSection } from '@/ui/band/SelfTestSection';
import { StatesBoard } from '@/ui/band/StatesBoard';
import { VersionsList } from '@/ui/band/VersionsList';
import { Card } from '@/ui/Card';
import { Segmented } from '@/ui/controls';
import { LevelNote } from '@/ui/LevelNote';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { KeyValueRow } from '@/ui/manage/rows';
import { Screen } from '@/ui/Screen';
import { fonts, radius, spacing, typeScale, useTheme } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

const CONSOLE_LIMIT = 40;

function ConsoleLog({ lines }: { lines: readonly ConsoleLineView[] | null }) {
  const { t } = useT();
  const { colors } = useTheme();
  const mono = { ...typeScale.mono, fontFamily: fonts.mono };
  return (
    <View testID="console-log" style={{ backgroundColor: colors.background, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: 4 }}>
      {lines === null ? null : lines.length === 0 ? (
        <AppText variant="label" muted testID="console-empty">
          {t('bandPage.diag.consoleEmpty')}
        </AppText>
      ) : (
        lines.map((line, index) => (
          <AppText key={`${line.t}-${index}`} variant="caption" style={mono} testID={`console-line-${index}`}>
            <AppText variant="caption" color={colors.textMuted} style={mono}>
              {formatClock(line.t, deviceTzOffsetS(new Date(line.t * 1000)))}{' '}
            </AppText>
            <AppText variant="caption" style={mono}>
              {line.text}
            </AppText>
          </AppText>
        ))
      )}
    </View>
  );
}

type SyncRead = { state: 'loading' } | { state: 'ready'; sync: SyncDiagnostics } | { state: 'failed' };

export default function BandDiagnosticsScreen() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { device, days, settings, updateSettings, consoleLines, syncDiagnostics } = useAppData();
  const [lines, setLines] = useState<ConsoleLineView[] | null>(null);
  const [read, setRead] = useState<SyncRead>({ state: 'loading' });
  const missing = t(missingBandValue(device));
  const notKnown = t('bandPage.diag.notKnown');
  const nowS = Math.floor(Date.now() / 1000);
  const boot = device.band?.boot ?? null;
  const temps = device.band?.batteryTemps ?? null;
  const temperature = (celsius: number | undefined): string => {
    if (celsius === undefined) return missing;
    const { value, unit } = formatTemperature(celsius, settings.units, language);
    return `${value} ${unit}`;
  };
  const helloMissing = device.lockDetail?.helloSupported === false ? t('bandPage.diag.helloUnsupported') : missing;
  const helloLocked = device.lockDetail?.helloLocked ?? null;
  const lockUninitialized = device.lockDetail?.lockUninitialized === true;
  const helloLockText = lockUninitialized
    ? t('bandPage.diag.lockUninitialized')
    : helloLocked === null
      ? helloMissing
      : helloLocked
        ? t('bandPage.diag.lockYes')
        : t('bandPage.diag.lockNo');
  const certRemainingS = device.lockDetail?.certRemainingS ?? null;
  const certText =
    certRemainingS === null
      ? helloMissing
      : certRemainingS === 0
        ? t(lockUninitialized ? 'bandPage.diag.lockUninitialized' : 'bandPage.diag.certExpired')
        : t('bandPage.diag.certValue', { days: Math.floor(certRemainingS / 86400), seconds: certRemainingS });
  const hello = device.hello ?? null;
  const helloAbsent = hello === null ? t(missingBacklog(device)) : t('bandPage.diag.helloUnsupported');
  const pcbaText = hello?.pcbaId == null ? helloAbsent : hello.pcbaId === 0 ? t('bandPage.diag.pcbaEmpty') : String(hello.pcbaId);
  const reported = (value: boolean | null | undefined, yes: TranslationKey, no: TranslationKey): string => (value == null ? helloAbsent : t(value ? yes : no));
  const backlogText =
    device.backlogPages == null
      ? t(missingBacklog(device))
      : t(countKey(device.backlogPages, 'bandPage.diag.backlogValueOne', 'bandPage.diag.backlogValue'), { pages: device.backlogPages });

  useEffect(() => {
    let alive = true;
    void consoleLines(CONSOLE_LIMIT).then(
      (next) => {
        if (alive) setLines(next);
      },
      () => {
        if (alive) setLines([]);
      },
    );
    void syncDiagnostics().then(
      (sync) => {
        if (alive) setRead({ state: 'ready', sync });
      },
      () => {
        if (alive) setRead({ state: 'failed' });
      },
    );
    return () => {
      alive = false;
    };
  }, [consoleLines, syncDiagnostics, device.lastSyncAt]);

  const sync = read.state === 'ready' ? read.sync : null;
  const known = (value: number | null | undefined): string => (read.state !== 'ready' ? '' : value === null || value === undefined ? notKnown : String(value));
  const offset = sync?.clockOffsetS ?? null;
  const syncEmpty = sync !== null && Object.values(sync).every((value) => value === null);
  const syncRow = (title: string, body: string, value: string, testID: string) => <ListRow title={title} subtitle={body} value={value} chevron={false} testID={testID} />;

  return (
    <Screen header={<TopBar title={t('bandPage.diag.title')} />} tint="neutral" testID="band-diagnostics">
      <LevelNote level="D" text={t('bandPage.diag.level')} testID="diagnostics-level" />
      <Card style={{ gap: 4 }}>
        <AppText variant="bodyStrong">{t('dev.intro')}</AppText>
        <AppText variant="label" muted>
          {t('dev.introBody')}
        </AppText>
      </Card>

      <CapHeader title={t('dev.state')} />
      <ListGroup>
        <KeyValueRow label={t('band.connection')} value={t(`connection.${device.connection}`)} testID="state-connection" />
        <KeyValueRow label={t('band.lock')} value={device.lockState === 'unknown' ? missing : t(`lock.${device.lockState}`)} testID="state-lock" />
        <KeyValueRow label={t('dev.days')} value={String(days.length)} testID="state-days" />
      </ListGroup>

      <CapHeader title={t('bandPage.diag.lockSection')} />
      <AppText variant="caption" muted>
        {t('bandPage.diag.lockSectionBody')}
      </AppText>
      <ListGroup>
        <ListRow title={t('bandPage.diag.helloLock')} subtitle={t(lockUninitialized ? 'bandPage.diag.lockUninitializedBody' : 'bandPage.diag.helloLockBody')} value={helloLockText} chevron={false} testID="lock-hello" />
        <ListRow title={t('bandPage.diag.certRemaining')} subtitle={t('bandPage.diag.certRemainingBody')} value={certText} chevron={false} testID="lock-cert" />
        <ListRow title={t('bandPage.diag.backlog')} subtitle={t('bandPage.diag.backlogBody')} value={backlogText} chevron={false} testID="lock-backlog" />
      </ListGroup>

      <CapHeader title={t('bandPage.diag.helloSection')} />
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

      <CapHeader title={t('bandPage.diag.tempSection')} />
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

      <CapHeader title={t('bandPage.diag.restartsSection')} />
      <ListGroup>
        <KeyValueRow testID="band-info-restarts" label={t('device.info.restarts')} value={boot?.bootCount == null ? missing : String(boot.bootCount)} />
        <KeyValueRow testID="band-info-last" label={t('device.info.lastRestart')} value={boot?.lastBootAt == null ? missing : formatAgo(t, nowS, boot.lastBootAt)} />
        <KeyValueRow
          testID="band-info-reason"
          label={t('device.info.restartReason')}
          value={boot?.rebootReason == null ? missing : `0x${boot.rebootReason.toString(16).padStart(4, '0')}`}
        />
      </ListGroup>

      <CapHeader title={t('bandPage.diag.syncSection')} />
      <ListGroup>
        {syncRow(t('bandPage.diag.unknownFrames'), t('bandPage.diag.unknownFramesBody'), known(sync?.unknownFrames), 'sync-unknown-frames')}
        {syncRow(
          t('bandPage.diag.clockOffset'),
          t('bandPage.diag.clockOffsetBody'),
          offset === null ? known(null) : t('bandPage.diag.clockOffsetValue', { seconds: offset }),
          'sync-clock-offset',
        )}
        {syncRow(t('bandPage.diag.readPage'), t('bandPage.diag.readPageBody'), known(sync?.readPage), 'sync-read-page')}
        {syncRow(t('bandPage.diag.writePage'), t('bandPage.diag.writePageBody'), known(sync?.writePage), 'sync-write-page')}
        {syncRow(t('bandPage.diag.trimPage'), t('bandPage.diag.trimPageBody'), known(sync?.trimPage), 'sync-trim-page')}
      </ListGroup>
      {read.state === 'loading' ? (
        <AppText variant="caption" muted testID="sync-loading">
          {t('bandPage.diag.loading')}
        </AppText>
      ) : read.state === 'failed' ? (
        <AppText variant="caption" color={colors.negative} testID="sync-failed">
          {t('bandPage.diag.readFailed')}
        </AppText>
      ) : syncEmpty ? (
        <AppText variant="caption" muted testID="sync-empty">
          {t('bandPage.diag.syncEmpty')}
        </AppText>
      ) : null}

      <CapHeader title={t('bandPage.diag.consoleSection')} />
      <AppText variant="caption" muted>
        {t('bandPage.diag.consoleBody')}
      </AppText>
      <ConsoleLog lines={lines} />

      <VersionsList />

      <SelfTestSection />

      <CapHeader title={t('settings.dataSource')} />
      <Segmented<DataSource>
        value={settings.dataSource}
        onChange={(dataSource) => void updateSettings({ dataSource })}
        options={[
          { value: 'demo', label: t('settings.source.demo') },
          { value: 'band', label: t('settings.source.band') },
        ]}
      />

      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: spacing.sm }} />
      <StatesBoard />
    </Screen>
  );
}

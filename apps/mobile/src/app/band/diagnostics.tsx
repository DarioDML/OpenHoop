import type { SyncDiagnostics } from '@openhoop/core';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import type { ConsoleLineView } from '@/data/types';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS } from '@/lib/dates';
import { formatAgo, formatClock } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { DIAGNOSTICS_PART_BODY, DIAGNOSTICS_PART_TITLE, DIAGNOSTICS_PARTS, diagnosticsPart, type DiagnosticsPart } from '@/ui/band/parts';
import { missingBacklog, missingBandValue } from '@/ui/band/missing';
import { SelfTestSection } from '@/ui/band/SelfTestSection';
import { VersionsList } from '@/ui/band/VersionsList';
import { Card } from '@/ui/Card';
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

function ConsolePart() {
  const { t } = useT();
  const { device, consoleLines } = useAppData();
  const [lines, setLines] = useState<ConsoleLineView[] | null>(null);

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
    return () => {
      alive = false;
    };
  }, [consoleLines, device.lastSyncAt]);

  return (
    <>
      <AppText variant="caption" muted>
        {t('bandPage.diag.consoleBody')}
      </AppText>
      <ConsoleLog lines={lines} />
    </>
  );
}

type SyncRead = { state: 'loading' } | { state: 'ready'; sync: SyncDiagnostics } | { state: 'failed' };

function SyncPart() {
  const { t } = useT();
  const { colors } = useTheme();
  const { device, syncDiagnostics } = useAppData();
  const [read, setRead] = useState<SyncRead>({ state: 'loading' });
  const notKnown = t('bandPage.diag.notKnown');

  useEffect(() => {
    let alive = true;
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
  }, [syncDiagnostics, device.lastSyncAt]);

  const sync = read.state === 'ready' ? read.sync : null;
  const known = (value: number | null | undefined): string => (read.state !== 'ready' ? '' : value === null || value === undefined ? notKnown : String(value));
  const offset = sync?.clockOffsetS ?? null;
  const syncEmpty = sync !== null && Object.values(sync).every((value) => value === null);
  const syncRow = (title: string, body: string, value: string, testID: string) => <ListRow title={title} subtitle={body} value={value} chevron={false} testID={testID} />;

  return (
    <>
      <ListGroup>
        {syncRow(t('bandPage.diag.unknownFrames'), t('bandPage.diag.unknownFramesBody'), known(sync?.unknownFrames), 'sync-unknown-frames')}
        {syncRow(t('bandPage.diag.missingRecords'), t('bandPage.diag.missingRecordsBody'), known(sync?.missingRecords), 'sync-missing-records')}
        {syncRow(t('bandPage.diag.skippedParts'), t('bandPage.diag.skippedPartsBody'), known(syncEmpty ? null : (sync?.skippedParts ?? 0)), 'sync-skipped-parts')}
        {syncRow(t('bandPage.diag.clockOffset'), t('bandPage.diag.clockOffsetBody'), offset === null ? known(null) : t('bandPage.diag.clockOffsetValue', { seconds: offset }), 'sync-clock-offset')}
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
    </>
  );
}

function ConnectionPart() {
  const { t } = useT();
  const { device, days } = useAppData();
  const missing = t(missingBandValue(device));
  const helloMissing = device.lockDetail?.helloSupported === false ? t('bandPage.diag.helloUnsupported') : missing;
  const helloLocked = device.lockDetail?.helloLocked ?? null;
  const lockUninitialized = device.lockDetail?.lockUninitialized === true;
  const helloLockText = lockUninitialized ? t('bandPage.diag.lockUninitialized') : helloLocked === null ? helloMissing : helloLocked ? t('bandPage.diag.lockYes') : t('bandPage.diag.lockNo');
  const certRemainingS = device.lockDetail?.certRemainingS ?? null;
  const certText =
    certRemainingS === null
      ? helloMissing
      : certRemainingS === 0
        ? t(lockUninitialized ? 'bandPage.diag.lockUninitialized' : 'bandPage.diag.certExpired')
        : t('bandPage.diag.certValue', { days: Math.floor(certRemainingS / 86400), seconds: certRemainingS });
  const backlogText =
    device.backlogPages == null ? t(missingBacklog(device)) : t(countKey(device.backlogPages, 'bandPage.diag.backlogValueOne', 'bandPage.diag.backlogValue'), { pages: device.backlogPages });

  return (
    <>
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
    </>
  );
}

function RestartsPart() {
  const { t } = useT();
  const { device } = useAppData();
  const missing = t(missingBandValue(device));
  const nowS = Math.floor(Date.now() / 1000);
  const boot = device.band?.boot ?? null;
  return (
    <>
      <CapHeader title={t('bandPage.diag.restartsSection')} />
      <ListGroup>
        <KeyValueRow testID="band-info-restarts" label={t('device.info.restarts')} value={boot?.bootCount == null ? missing : String(boot.bootCount)} />
        <KeyValueRow testID="band-info-last" label={t('device.info.lastRestart')} value={boot?.lastBootAt == null ? missing : formatAgo(t, nowS, boot.lastBootAt)} />
        <KeyValueRow testID="band-info-reason" label={t('device.info.restartReason')} value={boot?.rebootReason == null ? missing : `0x${boot.rebootReason.toString(16).padStart(4, '0')}`} />
      </ListGroup>
      <VersionsList />
    </>
  );
}

function PartBody({ part }: { part: DiagnosticsPart }) {
  switch (part) {
    case 'connection':
      return <ConnectionPart />;
    case 'sync':
      return <SyncPart />;
    case 'console':
      return <ConsolePart />;
    case 'restarts':
      return <RestartsPart />;
    case 'selftest':
      return <SelfTestSection />;
  }
}

function PartList() {
  const { t } = useT();
  return (
    <>
      <LevelNote level="D" text={t('bandPage.diag.level')} testID="diagnostics-level" />
      <Card style={{ gap: 4 }}>
        <AppText variant="bodyStrong">{t('dev.intro')}</AppText>
        <AppText variant="label" muted>
          {t('dev.introBody')}
        </AppText>
      </Card>
      <ListGroup>
        <ListRow title={t('youBand.readings.syncSection')} subtitle={t('youBand.diag.syncsBody')} href="/band/readings" testID="diagnostics-readings" />
      </ListGroup>
      <ListGroup>
        {DIAGNOSTICS_PARTS.map((part) => (
          <ListRow key={part} title={t(DIAGNOSTICS_PART_TITLE[part])} subtitle={t(DIAGNOSTICS_PART_BODY[part])} href={{ pathname: '/band/diagnostics', params: { part } }} testID={`diagnostics-part-${part}`} />
        ))}
      </ListGroup>
    </>
  );
}

export default function BandDiagnosticsScreen() {
  const { t } = useT();
  const params = useLocalSearchParams<{ part?: string }>();
  const part = diagnosticsPart(params.part);
  return (
    <Screen header={<TopBar title={t(part === null ? 'bandPage.diag.title' : DIAGNOSTICS_PART_TITLE[part])} />} tint="neutral" testID="band-diagnostics">
      {part === null ? <PartList /> : <PartBody part={part} />}
    </Screen>
  );
}

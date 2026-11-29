import type { SyncDiagnostics } from '@openhoop/core';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import type { ConsoleLineView, DataSource } from '@/data/types';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS } from '@/lib/dates';
import { formatAgo, formatClock } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { SelfTestSection } from '@/ui/band/SelfTestSection';
import { StatesBoard } from '@/ui/band/StatesBoard';
import { VersionsList } from '@/ui/band/VersionsList';
import { Card } from '@/ui/Card';
import { Segmented } from '@/ui/controls';
import { LevelNote } from '@/ui/LevelNote';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { KeyValueRow } from '@/ui/manage/rows';
import { Screen } from '@/ui/Screen';
import { fonts, radius, spacing, useTheme } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

const CONSOLE_LIMIT = 40;

function ConsoleLog({ lines }: { lines: readonly ConsoleLineView[] | null }) {
  const { t } = useT();
  const { colors } = useTheme();
  const mono = { fontFamily: fonts.mono, fontWeight: '400' as const, fontSize: 12, lineHeight: 18 };
  return (
    <View testID="console-log" style={{ backgroundColor: colors.background, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: 4 }}>
      {lines === null ? null : lines.length === 0 ? (
        <AppText variant="label" muted testID="console-empty">
          {t('bandPage.diag.consoleEmpty')}
        </AppText>
      ) : (
        lines.map((line, index) => (
          <AppText key={`${line.t}-${index}`} variant="caption" style={mono} testID={`console-line-${index}`}>
            <AppText variant="caption" color={colors.textFaint} style={mono}>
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

export default function BandDiagnosticsScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const { device, days, settings, updateSettings, consoleLines, syncDiagnostics } = useAppData();
  const [lines, setLines] = useState<ConsoleLineView[] | null>(null);
  const [sync, setSync] = useState<SyncDiagnostics | null>(null);
  const unknown = t('band.unknown');
  const notKnown = t('bandPage.diag.notKnown');
  const nowS = Math.floor(Date.now() / 1000);
  const boot = device.band?.boot ?? null;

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
      (next) => {
        if (alive) setSync(next);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [consoleLines, syncDiagnostics, device.lastSyncAt]);

  const known = (value: number | null | undefined): string => (value === null || value === undefined ? notKnown : String(value));
  const offset = sync?.clockOffsetS ?? null;
  const syncEmpty = sync === null || Object.values(sync).every((value) => value === null);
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
        <KeyValueRow label={t('band.lock')} value={t(`lock.${device.lockState}`)} testID="state-lock" />
        <KeyValueRow label={t('dev.days')} value={String(days.length)} testID="state-days" />
      </ListGroup>

      <CapHeader title={t('bandPage.diag.restartsSection')} />
      <ListGroup>
        <KeyValueRow testID="band-info-restarts" label={t('device.info.restarts')} value={boot?.bootCount == null ? unknown : String(boot.bootCount)} />
        <KeyValueRow testID="band-info-last" label={t('device.info.lastRestart')} value={boot?.lastBootAt == null ? unknown : formatAgo(t, nowS, boot.lastBootAt)} />
        <KeyValueRow
          testID="band-info-reason"
          label={t('device.info.restartReason')}
          value={boot?.rebootReason == null ? unknown : `0x${boot.rebootReason.toString(16).padStart(4, '0')}`}
        />
        <KeyValueRow testID="band-info-signal" label={t('device.info.signalProcessing')} value={boot?.signalProcessingVersion ?? unknown} />
      </ListGroup>

      <CapHeader title={t('bandPage.diag.syncSection')} />
      <ListGroup>
        {syncRow(t('bandPage.diag.unknownFrames'), t('bandPage.diag.unknownFramesBody'), known(sync?.unknownFrames), 'sync-unknown-frames')}
        {syncRow(t('bandPage.diag.clockOffset'), t('bandPage.diag.clockOffsetBody'), offset === null ? notKnown : t('bandPage.diag.clockOffsetValue', { seconds: offset }), 'sync-clock-offset')}
        {syncRow(t('bandPage.diag.readPage'), t('bandPage.diag.readPageBody'), known(sync?.readPage), 'sync-read-page')}
        {syncRow(t('bandPage.diag.writePage'), t('bandPage.diag.writePageBody'), known(sync?.writePage), 'sync-write-page')}
        {syncRow(t('bandPage.diag.trimPage'), t('bandPage.diag.trimPageBody'), known(sync?.trimPage), 'sync-trim-page')}
      </ListGroup>
      {syncEmpty ? (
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

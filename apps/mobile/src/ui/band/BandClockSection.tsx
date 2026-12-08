import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { CLOCK_MAX_DRIFT_S, checkBandName, type ClockSyncRecord } from '@/data/bandClock';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { formatAgo } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { ConfirmDangerDialog } from '@/ui/ConfirmDangerDialog';
import { Button, Field } from '@/ui/controls';
import { KeyValueRow } from '@/ui/manage/rows';
import { spacing } from '@/ui/theme';

interface Props {
  busy: boolean;
}

function offsetText(value: number | null, unknown: string): string {
  return value === null ? unknown : String(value);
}

function useClockDrift(lastSyncAt: number | null, clockSync: ClockSyncRecord | null | undefined): number | null {
  const { syncDiagnostics } = useAppData();
  const [drift, setDrift] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    syncDiagnostics().then(
      (sync) => {
        if (alive) setDrift(sync.clockOffsetS);
      },
      () => {
        if (alive) setDrift(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [syncDiagnostics, lastSyncAt]);
  if (clockSync != null && clockSync.afterS !== null && (lastSyncAt === null || clockSync.at >= lastSyncAt)) return clockSync.afterS;
  return drift;
}

export function BandClockCard({ busy }: Props) {
  const { t } = useT();
  const { device, bandActions } = useAppData();
  const [syncing, setSyncing] = useState(false);
  const drift = useClockDrift(device.lastSyncAt, device.clockSync);
  const record = device.clockSync ?? null;
  const nowS = Math.floor(Date.now() / 1000);
  const unknown = t('bandClock.unknownOffset');
  const syncClock = bandActions.syncClock;

  const run = async (): Promise<void> => {
    if (syncClock === undefined) return;
    setSyncing(true);
    try {
      await syncClock();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <Card testID="band-clock" style={{ gap: spacing.sm }}>
      <AppText variant="bodyStrong" accessibilityRole="header">
        {t('bandClock.title')}
      </AppText>
      <AppText variant="label" muted>
        {t('bandClock.body', { max: CLOCK_MAX_DRIFT_S })}
      </AppText>
      <KeyValueRow
        label={t('bandClock.drift')}
        value={drift === null ? t('bandClock.driftUnknown') : t('bandClock.driftValue', { seconds: drift })}
        testID="band-clock-drift"
      />
      <View style={{ gap: 4 }}>
        <AppText variant="label" muted>
          {t('bandClock.last')}
        </AppText>
        <AppText variant="body" testID="band-clock-last">
          {record === null
            ? t('bandClock.lastNever')
            : t(`bandClock.outcome.${record.outcome}`, {
                ago: formatAgo(t, nowS, record.at),
                before: offsetText(record.beforeS, unknown),
                after: offsetText(record.afterS, unknown),
              })}
        </AppText>
      </View>
      <Button
        label={syncing ? t('bandClock.syncing') : t('bandClock.sync')}
        variant="soft"
        onPress={() => void run()}
        disabled={busy || syncing || syncClock === undefined}
        testID="band-clock-sync"
      />
    </Card>
  );
}

export function BandRenameCard({ busy }: Props) {
  const { t } = useT();
  const { device, bandActions } = useAppData();
  const [name, setName] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const check = checkBandName(name);
  const tooLong = check.bytes > check.max;
  const rename = bandActions.rename;
  const word = t('bandRename.word');

  const run = async (): Promise<void> => {
    if (rename === undefined) return;
    setRenaming(true);
    try {
      if (await rename(name.trim())) setName('');
    } finally {
      setRenaming(false);
    }
  };

  return (
    <Card testID="band-rename" style={{ gap: spacing.sm }}>
      <AppText variant="bodyStrong" accessibilityRole="header">
        {t('bandRename.title')}
      </AppText>
      <AppText variant="label" muted>
        {t('bandRename.body')}
      </AppText>
      <KeyValueRow label={t('bandRename.current')} value={device.name ?? t('band.unknown')} testID="band-rename-current" />
      <Field
        label={t('bandRename.inputLabel')}
        value={name}
        onChangeText={setName}
        autoCorrect={false}
        maxLength={32}
        error={tooLong}
        hint={tooLong ? t('bandRename.tooLong', { bytes: check.bytes, max: check.max }) : t('bandRename.counter', { bytes: check.bytes, max: check.max })}
        testID="band-rename-input"
      />
      <Button
        label={renaming ? t('bandRename.renaming') : t('bandRename.button')}
        variant="soft"
        onPress={() => setConfirming(true)}
        disabled={busy || renaming || !check.valid || rename === undefined}
        testID="band-rename-button"
      />
      <ConfirmDangerDialog
        visible={confirming}
        commandName={word}
        title={t('bandRename.dialogTitle')}
        body={t('bandRename.dialogBody', { name: name.trim(), word })}
        inputLabel={t('bandConfig.write.inputLabel')}
        confirmLabel={t('bandRename.confirm')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          void run();
        }}
      />
    </Card>
  );
}

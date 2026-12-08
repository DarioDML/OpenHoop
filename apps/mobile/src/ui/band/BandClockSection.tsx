import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { clockStanding, offsetParts, type ClockStanding, type ClockSyncRecord } from '@/data/bandClock';
import { useAppData } from '@/data/context';
import type { TFunction } from '@/i18n/useT';
import { useT } from '@/i18n/useT';
import { ListGroup, ListRow } from '@/ui/ListGroup';
import { tile } from '@/ui/manage/tiles';
import { useTheme } from '@/ui/theme';

export interface ClockReading {
  offsetS: number | null;
  at: number | null;
}

export function useClockReading(lastSyncAt: number | null, clockSync: ClockSyncRecord | null | undefined): ClockReading {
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
  if (clockSync != null && clockSync.afterS !== null && (lastSyncAt === null || clockSync.at >= lastSyncAt)) return { offsetS: clockSync.afterS, at: clockSync.at };
  return { offsetS: drift, at: drift === null ? null : lastSyncAt };
}

export function offsetLabel(t: TFunction, offsetS: number): string {
  const parts = offsetParts(offsetS);
  return parts.minutes > 0 ? t('bandClock.offsetMin', { sign: parts.sign, minutes: parts.minutes, seconds: parts.seconds }) : t('bandClock.offsetSec', { sign: parts.sign, seconds: parts.seconds });
}

export function amountLabel(t: TFunction, offsetS: number | null): string {
  if (offsetS === null) return t('bandClock.unknownOffset');
  const { minutes, seconds } = offsetParts(offsetS);
  return minutes > 0 ? t('bandClock.offsetMin', { sign: '', minutes, seconds }) : t('bandClock.offsetSec', { sign: '', seconds });
}

export function standingWord(t: TFunction, standing: ClockStanding): string | null {
  if (standing.kind === 'unknown') return null;
  if (standing.kind === 'inStep') return t('bandClock.word.inStep');
  return t(standing.direction === 'ahead' ? 'bandClock.word.ahead' : 'bandClock.word.behind');
}

export function BandClockRows() {
  const { t } = useT();
  const { colors } = useTheme();
  const { device, bandActions } = useAppData();
  const reading = useClockReading(device.lastSyncAt, device.clockSync);
  const readName = bandActions.readName;
  const nameKnown = device.bandName != null;
  const busy = device.connection === 'syncing' || device.connection === 'connecting';

  useEffect(() => {
    if (!nameKnown && !busy && readName !== undefined) void readName();
  }, [nameKnown, busy, readName]);
  const standing = clockStanding(reading.offsetS);
  const word = standingWord(t, standing);
  const clockValue = reading.offsetS === null || word === null ? t('bandClock.rowNotRead') : standing.kind === 'inStep' ? word : `${offsetLabel(t, reading.offsetS)} ${word}`;
  return (
    <ListGroup>
      <ListRow title={t('bandClock.title')} icon={tile(colors, 'clock')} value={clockValue} onPress={() => router.push('/band/clock')} testID="band-clock-row" />
      <ListRow title={t('bandRename.title')} icon={tile(colors, 'edit')} value={device.bandName?.name ?? t('band.unknown')} onPress={() => router.push('/band/rename')} testID="band-rename-row" />
    </ListGroup>
  );
}

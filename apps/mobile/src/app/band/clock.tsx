import { useState } from 'react';
import { View } from 'react-native';

import { CLOCK_MAX_DRIFT_S, clockStanding, clockWithSeconds, type ClockStanding, type ClockSyncRecord } from '@/data/bandClock';
import { useAppData } from '@/data/context';
import type { TFunction } from '@/i18n/useT';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { formatAgo, formatClock, formatShortDay } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { amountLabel, offsetLabel, standingWord, useClockReading } from '@/ui/band/BandClockSection';
import { Card } from '@/ui/Card';
import { Chip, type ChipTone } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { ListGroup } from '@/ui/ListGroup';
import { Num } from '@/ui/Num';
import { Screen } from '@/ui/Screen';
import { radius, spacing, useTheme } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

const CHIP_TONE: Record<ClockSyncRecord['outcome'], ChipTone> = { set: 'positive', 'in-sync': 'neutral', failed: 'negative' };

function standingText(t: TFunction, standing: ClockStanding, offsetS: number | null, lastFailed: boolean): string {
  if (standing.kind === 'unknown') return t('bandClock.text.unknown');
  if (standing.kind === 'inStep') return t('bandClock.text.inStep');
  const amount = amountLabel(t, offsetS);
  if (standing.kind === 'far') return t(standing.direction === 'ahead' ? 'bandClock.text.far.ahead' : 'bandClock.text.far.behind', { amount });
  if (lastFailed) return t(standing.direction === 'ahead' ? 'bandClock.text.smallFailed.ahead' : 'bandClock.text.smallFailed.behind', { amount });
  return t(standing.direction === 'ahead' ? 'bandClock.text.small.ahead' : 'bandClock.text.small.behind', { amount });
}

function whatHappened(t: TFunction, record: ClockSyncRecord): string {
  if (record.outcome === 'set') return t('bandClock.what.set', { before: amountLabel(t, record.beforeS) });
  if (record.outcome === 'in-sync') return t('bandClock.what.in-sync', { before: amountLabel(t, record.beforeS), max: CLOCK_MAX_DRIFT_S });
  return record.afterS === null ? t('bandClock.what.failedNoReading') : t('bandClock.what.failed', { after: amountLabel(t, record.afterS) });
}

export default function BandClockScreen() {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { device, bandActions } = useAppData();
  const [syncing, setSyncing] = useState(false);
  const reading = useClockReading(device.lastSyncAt, device.clockSync);
  const record = device.clockSync ?? null;
  const standing = clockStanding(reading.offsetS);
  const word = standingWord(t, standing);
  const nowS = Math.floor(Date.now() / 1000);
  const syncClock = bandActions.syncClock;
  const busy = device.connection === 'syncing' || device.connection === 'connecting';
  const offColor = standing.kind === 'far' ? colors.warning : colors.text;
  const at = reading.at;
  const tz = at === null ? 0 : deviceTzOffsetS(new Date(at * 1000));
  const when = (unixS: number): string => {
    const zone = deviceTzOffsetS(new Date(unixS * 1000));
    return `${formatShortDay(unixToIsoDate(unixS, zone), language)} ${formatClock(unixS, zone)}`;
  };

  const run = async (): Promise<void> => {
    if (syncClock === undefined) return;
    setSyncing(true);
    try {
      await syncClock();
    } finally {
      setSyncing(false);
    }
  };

  const header = (
    <>
      <TopBar title={t('bandClock.title')} />
      <AppText variant="lead" soft>
        {t('bandClock.intro')}
      </AppText>
    </>
  );

  return (
    <Screen header={header} tint="neutral" testID="band-clock">
      <Card style={{ gap: spacing.md }} testID="band-clock-standing">
        <AppText variant="ringLabel" muted>
          {t('bandClock.vs')}
        </AppText>
        {reading.offsetS === null || word === null ? null : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10 }}>
            <Num size={56} color={offColor} testID="band-clock-offset">
              {offsetLabel(t, reading.offsetS)}
            </Num>
            <AppText variant="bodyStrong" color={offColor} testID="band-clock-word">
              {word}
            </AppText>
          </View>
        )}
        <AppText variant="body" soft testID="band-clock-text">
          {standingText(t, standing, reading.offsetS, record?.outcome === 'failed')}
        </AppText>
        {reading.offsetS === null || at === null ? null : (
          <>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              {[
                { key: 'phone', icon: 'device' as const, label: t('bandClock.phone'), value: clockWithSeconds(at, tz) },
                { key: 'band', icon: 'band' as const, label: t('bandClock.band'), value: clockWithSeconds(at + reading.offsetS, tz) },
              ].map((side) => (
                <View key={side.key} style={{ flex: 1, minWidth: 0, gap: 2, paddingVertical: 10, paddingHorizontal: spacing.md, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt }} testID={`band-clock-${side.key}`}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Icon name={side.icon} color={colors.textMuted} size={16} />
                    <AppText variant="label" muted>
                      {side.label}
                    </AppText>
                  </View>
                  <AppText variant="bodyStrong" numeric>
                    {side.value}
                  </AppText>
                </View>
              ))}
            </View>
            <AppText variant="label" muted testID="band-clock-compared">
              {t('bandClock.compared', { ago: formatAgo(t, nowS, at) })}
            </AppText>
          </>
        )}
      </Card>

      <ListGroup title={t('bandClock.setTitle')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 68, paddingVertical: spacing.sm }}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <AppText variant="body" style={{ fontWeight: '500' }}>
              {t('bandClock.lastSet')}
            </AppText>
            <AppText variant="label" muted testID="band-clock-last">
              {record === null ? t('bandClock.lastNever') : t('bandClock.lastWhen', { when: when(record.at) })}
            </AppText>
          </View>
          {record === null ? null : <Chip tone={CHIP_TONE[record.outcome]} label={t(`bandClock.chip.${record.outcome}`)} small testID="band-clock-chip" />}
        </View>
        {record === null ? null : (
          <View style={{ minHeight: 68, paddingVertical: spacing.sm, gap: 3, justifyContent: 'center' }}>
            <AppText variant="body" style={{ fontWeight: '500' }}>
              {t('bandClock.whatHappened')}
            </AppText>
            <AppText variant="label" muted testID="band-clock-what">
              {whatHappened(t, record)}
            </AppText>
          </View>
        )}
      </ListGroup>

      <Button
        label={syncing ? t('bandClock.syncing') : t('bandClock.sync')}
        icon="sync"
        onPress={() => void run()}
        disabled={busy || syncing || syncClock === undefined}
        testID="band-clock-sync"
      />
      <AppText variant="label" muted>
        {t('bandClock.syncNote')}
      </AppText>
      <AppText variant="caption" muted testID="band-clock-auto">
        {t('bandClock.auto', { max: CLOCK_MAX_DRIFT_S })}
      </AppText>
    </Screen>
  );
}

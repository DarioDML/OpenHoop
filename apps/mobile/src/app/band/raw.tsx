import type { WearDetection } from '@openhoop/core';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { formatClock, formatNumber, formatShortDay } from '@/lib/format';
import { formatTemperature } from '@/lib/units';
import { AppText } from '@/ui/AppText';
import { HistorySamplesCard } from '@/ui/band/HistorySamplesCard';
import { RAW_PARTS, rawPart, type RawPart } from '@/ui/band/parts';
import { PacketsSection, StreamsSection } from '@/ui/band/rawSections';
import { Card } from '@/ui/Card';
import { LevelNote } from '@/ui/LevelNote';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { Screen } from '@/ui/Screen';
import { spacing } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

const DECODED_UNUSED: readonly { name: TranslationKey; body: TranslationKey }[] = [
  { name: 'bandPage.raw.decoded.activityClass', body: 'bandPage.raw.decoded.activityClassBody' },
  { name: 'bandPage.raw.decoded.gravity', body: 'bandPage.raw.decoded.gravityBody' },
  { name: 'bandPage.raw.decoded.secondTemp', body: 'bandPage.raw.decoded.secondTempBody' },
  { name: 'bandPage.raw.decoded.ecgLeads', body: 'bandPage.raw.decoded.ecgLeadsBody' },
];

const MAX_OPTICS_DECIMALS = 4;

function opticsDecimals(value: number): number {
  for (let decimals = 0; decimals < MAX_OPTICS_DECIMALS; decimals += 1) {
    if (Number.isInteger(value * 10 ** decimals)) return decimals;
  }
  return MAX_OPTICS_DECIMALS;
}

type WearRead = { state: 'loading' } | { state: 'ready'; check: WearDetection | null };

function WearDetectionSection() {
  const { t, language } = useT();
  const { wearDetection, settings, device } = useAppData();
  const [read, setRead] = useState<WearRead>({ state: 'loading' });

  useEffect(() => {
    let alive = true;
    void wearDetection().then(
      (check) => {
        if (alive) setRead({ state: 'ready', check });
      },
      () => {
        if (alive) setRead({ state: 'ready', check: null });
      },
    );
    return () => {
      alive = false;
    };
  }, [wearDetection, device.lastSyncAt]);

  if (read.state === 'loading') return null;
  const check = read.check;
  if (check === null) {
    return (
      <Card>
        <AppText variant="label" muted testID="wear-detect-empty">
          {t('bandPage.raw.wearEmpty')}
        </AppText>
      </Card>
    );
  }
  const tz = deviceTzOffsetS(new Date(check.t * 1000));
  const time = `${formatShortDay(unixToIsoDate(check.t, tz), language)} ${formatClock(check.t, tz)}`;
  const skin = check.skinTempC === null ? null : formatTemperature(check.skinTempC, settings.units, language);
  const row = (title: TranslationKey, body: TranslationKey, value: string, testID: string) => (
    <ListRow title={t(title)} subtitle={t(body)} value={value} chevron={false} testID={testID} />
  );
  return (
    <View style={{ gap: spacing.sm }} testID="wear-detect">
      <AppText variant="caption" muted>
        {t('bandPage.raw.wearAt', { time })}
      </AppText>
      <ListGroup>
        {row('bandPage.raw.wear.opticalNear', 'bandPage.raw.wear.opticalNearBody', formatNumber(check.opticalNear, opticsDecimals(check.opticalNear), language), 'wear-detect-optical-near')}
        {row('bandPage.raw.wear.opticalRatio', 'bandPage.raw.wear.opticalRatioBody', formatNumber(check.opticalRatio, opticsDecimals(check.opticalRatio), language), 'wear-detect-optical-ratio')}
        {row('bandPage.raw.wear.ambient', 'bandPage.raw.wear.ambientBody', formatNumber(check.ambient, opticsDecimals(check.ambient), language), 'wear-detect-ambient')}
        {row('bandPage.raw.wear.skinTemp', 'bandPage.raw.wear.skinTempBody', skin === null ? t('bandPage.missing.notSent') : `${skin.value} ${skin.unit}`, 'wear-detect-skin-temp')}
      </ListGroup>
    </View>
  );
}

function DataPart() {
  const { t } = useT();
  return (
    <>
      <CapHeader title={t('bandPage.raw.historySection')} />
      <HistorySamplesCard />

      <CapHeader title={t('bandPage.raw.wearSection')} />
      <WearDetectionSection />

      <CapHeader title={t('bandPage.raw.packetsSection')} />
      <PacketsSection />

      <View style={{ gap: spacing.sm }} testID="decoded-unused">
        <CapHeader title={t('bandPage.raw.decodedSection')} />
        <ListGroup>
          {DECODED_UNUSED.map(({ name, body }) => (
            <ListRow key={name} title={t(name)} subtitle={t(body)} chevron={false} />
          ))}
        </ListGroup>
        <AppText variant="caption" muted>
          {t('bandPage.raw.decodedNote')}
        </AppText>
      </View>
    </>
  );
}

const PART_TITLE: Readonly<Record<RawPart, TranslationKey>> = { live: 'set.rawStreams', data: 'bandPage.raw.title' };
const PART_BODY: Readonly<Record<RawPart, TranslationKey>> = { live: 'youBand.dev.liveBody', data: 'youBand.dev.rawBody' };

export default function BandRawScreen() {
  const { t } = useT();
  const params = useLocalSearchParams<{ part?: string }>();
  const part = rawPart(params.part);
  return (
    <Screen header={<TopBar title={t(part === null ? 'bandPage.raw.title' : PART_TITLE[part])} />} tint="neutral" testID="band-raw">
      <LevelNote level="D" text={t('bandPage.raw.level')} testID="raw-level" />
      {part === 'live' ? (
        <StreamsSection />
      ) : part === 'data' ? (
        <DataPart />
      ) : (
        <ListGroup>
          {RAW_PARTS.map((option) => (
            <ListRow key={option} title={t(PART_TITLE[option])} subtitle={t(PART_BODY[option])} href={{ pathname: '/band/raw', params: { part: option } }} testID={`raw-part-${option}`} />
          ))}
        </ListGroup>
      )}
    </Screen>
  );
}

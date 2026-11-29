import { View } from 'react-native';

import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { HistorySamplesCard } from '@/ui/band/HistorySamplesCard';
import { PacketsSection, StreamsSection } from '@/ui/band/rawSections';
import { Chip } from '@/ui/Chip';
import { LevelNote } from '@/ui/LevelNote';
import { CapHeader } from '@/ui/ListGroup';
import { Screen } from '@/ui/Screen';
import { spacing } from '@/ui/theme';
import { TopBar } from '@/ui/TopBar';

const DECODED_UNUSED: readonly TranslationKey[] = [
  'bandPage.raw.decoded.activityClass',
  'bandPage.raw.decoded.gravity',
  'bandPage.raw.decoded.secondTemp',
  'bandPage.raw.decoded.ecgLeads',
  'bandPage.raw.decoded.wearOptics',
];

export default function BandRawScreen() {
  const { t } = useT();
  return (
    <Screen header={<TopBar title={t('bandPage.raw.title')} />} tint="neutral" testID="band-raw">
      <LevelNote level="D" text={t('bandPage.raw.level')} testID="raw-level" />
      <StreamsSection />

      <CapHeader title={t('bandPage.raw.historySection')} />
      <HistorySamplesCard />

      <CapHeader title={t('bandPage.raw.packetsSection')} />
      <PacketsSection />

      <View style={{ gap: spacing.sm }} testID="decoded-unused">
        <CapHeader title={t('bandPage.raw.decodedSection')} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {DECODED_UNUSED.map((key) => (
            <Chip key={key} label={t(key)} />
          ))}
        </View>
        <AppText variant="caption" muted>
          {t('bandPage.raw.decodedNote')}
        </AppText>
      </View>
    </Screen>
  );
}

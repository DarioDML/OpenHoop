import { ALGO } from '@openhoop/analytics';
import { DAY_RECORD_VERSION, SAMPLE_DECODER_VERSION, SCHEMA_VERSION } from '@openhoop/core/versions';
import Constants from 'expo-constants';
import { View } from 'react-native';

import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { missingBandValue } from '@/ui/band/missing';
import { CapHeader, ListGroup } from '@/ui/ListGroup';
import { fonts, spacing, useTheme } from '@/ui/theme';

export function VersionsList() {
  const { t } = useT();
  const { colors } = useTheme();
  const { device } = useAppData();
  const unknown = t('band.unknown');
  const missing = t(missingBandValue(device));
  const mono = { fontFamily: fonts.mono, fontWeight: '400' as const };
  const versionRow = (label: string, value: string, testID: string) => (
    <View key={testID} testID={testID} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: 52 }}>
      <AppText variant="body" style={{ flexShrink: 1 }}>
        {label}
      </AppText>
      <AppText variant="label" color={colors.textMuted} style={[mono, { flexShrink: 1, textAlign: 'right' }]}>
        {value}
      </AppText>
    </View>
  );
  return (
    <>
      <CapHeader title={t('dev.algorithms')} />
      <ListGroup>{Object.entries(ALGO).map(([key, id]) => versionRow(key, id, `algo-${key}`))}</ListGroup>
      <CapHeader title={t('dev.formats')} />
      <ListGroup>
        {versionRow(t('dev.version.decoder'), `v${SAMPLE_DECODER_VERSION}`, 'version-decoder')}
        {versionRow(t('dev.version.dayRecord'), `v${DAY_RECORD_VERSION}`, 'version-day-record')}
        {versionRow(t('dev.version.schema'), `v${SCHEMA_VERSION}`, 'version-schema')}
        {versionRow(t('dev.version.app'), Constants.expoConfig?.version ?? unknown, 'version-app')}
        {versionRow(t('dev.version.firmware'), device.firmware ?? missing, 'version-firmware')}
        {versionRow(t('dev.version.signal'), device.band?.boot.signalProcessingVersion ?? missing, 'version-signal')}
      </ListGroup>
    </>
  );
}

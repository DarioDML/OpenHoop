import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { useAppData } from '@/data/context';
import { autoFloors, customFloors, zoneRanges, zoneReference } from '@/data/profile';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatDuration } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { useExplain } from '@/ui/explain/ExplainProvider';
import { Icon } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { radius, spacing, useTheme } from '@/ui/theme';
import { displayedZones } from '@/ui/ZoneBar';

const ZONE_KEYS: readonly TranslationKey[] = ['zone.1', 'zone.2', 'zone.3', 'zone.4', 'zone.5'];

export function clockDuration(seconds: number): string {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

interface Props {
  zoneSeconds: ReadonlyArray<number>;
  index: number;
  testID?: string;
}

export function ZoneRows({ zoneSeconds: raw, index, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const { t } = useT();
  const { detail } = useExplain();
  const ranges = useZoneRanges();
  const zones = displayedZones(raw);
  const total = zones.reduce((a, b) => a + b, 0);
  const order = [4, 3, 2, 1, 0];
  return (
    <View testID={testID}>
      {order.map((i) => {
        const seconds = zones[i] ?? 0;
        const fraction = total > 0 ? seconds / total : 0;
        const key = ZONE_KEYS[i] ?? 'zone.1';
        const bpm = ranges[i] ?? null;
        return (
          <Pressable
            key={key}
            testID={testID === undefined ? undefined : `${testID}-${i + 1}`}
            accessibilityRole="button"
            accessibilityLabel={[t(key), bpm === null ? null : t('detail.zoneBpm', { range: bpm }), formatDuration(t, seconds)].filter((part): part is string => part !== null).join(', ')}
            onPress={() => detail({ term: 'zones', index, part: { kind: 'zone', zone: i }, shown: { value: clockDuration(seconds), unit: null, reason: null } })}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, opacity: pressed ? 0.7 : 1 })}>
            <View style={{ width: 86, gap: 1 }}>
              <AppText variant="body" style={{ fontWeight: '500' }}>
                {t(key)}
              </AppText>
              {bpm === null ? null : (
                <AppText variant="caption" muted numeric>
                  {t('detail.zoneBpm', { range: bpm })}
                </AppText>
              )}
            </View>
            <View style={{ flex: 1, height: 10, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, overflow: 'hidden' }}>
              {fraction > 0 ? <View style={{ width: `${Math.max(fraction * 100, 3)}%`, height: 10, borderRadius: radius.pill, backgroundColor: colors.zones[i] }} /> : null}
            </View>
            <View style={{ minWidth: 44, alignItems: 'flex-end', marginLeft: spacing.xs }}>
              <Num size={20} color={seconds > 0 ? colors.text : colors.textMuted}>
                {clockDuration(seconds)}
              </Num>
            </View>
            <Icon name="chevronRight" size={14} color={colors.textMuted} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** The heart-rate range of each zone as the wearer's own limits give it, or null before they are known. */
export function useZoneRanges(): ReadonlyArray<string | null> {
  const { days, profile, observedMaxHr, algoChoices } = useAppData();
  const nowS = useExplain().nowS();
  const reference = zoneReference(days, profile, nowS, observedMaxHr, algoChoices);
  const floors = customFloors(profile) ?? autoFloors(reference);
  if (floors === null) return [null, null, null, null, null];
  return zoneRanges(floors, reference.max).map((range) => (range.high === null ? `${range.low}+` : `${range.low}–${range.high}`));
}

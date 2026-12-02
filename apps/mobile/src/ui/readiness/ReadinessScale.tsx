import type { ReactElement } from 'react';
import { View } from 'react-native';

import { useT } from '@/i18n/useT';
import { formatNumber } from '@/lib/format';
import { AppText } from '@/ui/AppText';
import { radius, spacing, useTheme } from '@/ui/theme';

const SCALE_BANDS = [
  { key: 'low', from: 0, to: 34 },
  { key: 'medium', from: 34, to: 67 },
  { key: 'high', from: 67, to: 100 },
] as const;

/** The readiness scale from 0 to 100 with its three bands, a usual night at 50 and this value's dot. */
export function ReadinessScale({ value }: { value: number }): ReactElement {
  const { t, language } = useT();
  const { colors } = useTheme();
  const shown = Math.round(value);
  const at = `${Math.min(100, Math.max(0, shown))}%` as const;
  const bandColor = (key: 'low' | 'medium' | 'high'): string => (key === 'low' ? colors.metric.readinessLow : key === 'medium' ? colors.metric.readinessMid : colors.metric.readinessHigh);
  return (
    <View style={{ alignSelf: 'stretch', gap: 6, paddingTop: spacing.sm }} testID="readiness-scale">
      <View accessible accessibilityRole="image" accessibilityLabel={t('readinessScreen.scaleA11y', { value: formatNumber(shown, 0, language) })} style={{ height: 20, justifyContent: 'center', marginHorizontal: 10 }}>
        <View style={{ flexDirection: 'row', gap: 2, height: 14 }}>
          {SCALE_BANDS.map((band) => (
            <View key={band.key} style={{ flex: band.to - band.from, borderRadius: radius.pill, backgroundColor: bandColor(band.key) }} />
          ))}
        </View>
        <View style={{ position: 'absolute', left: '50%', top: 1, width: 2, height: 18, marginLeft: -1, backgroundColor: colors.background }} />
        <View
          style={{ position: 'absolute', left: at, top: 0, width: 20, height: 20, marginLeft: -10, borderRadius: radius.pill, backgroundColor: colors.text, borderWidth: 3, borderColor: colors.sheet }}
          testID="readiness-scale-dot"
        />
      </View>
      <View style={{ height: 20, marginHorizontal: 10 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {[0, 34, 67, 100].map((tick) => (
          <AppText key={tick} variant="label" soft numeric style={{ position: 'absolute', left: `${tick}%`, width: 40, marginLeft: tick === 0 ? 0 : tick === 100 ? -40 : -20, textAlign: tick === 0 ? 'left' : tick === 100 ? 'right' : 'center' }}>
            {String(tick)}
          </AppText>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: spacing.lg, rowGap: 6 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {SCALE_BANDS.map((band) => (
          <View key={band.key} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <View style={{ width: 10, height: 10, borderRadius: radius.pill, backgroundColor: bandColor(band.key) }} />
            <AppText variant="label" soft>
              {band.key === 'medium' ? t('readinessScreen.scaleMedium') : t(`readiness.${band.key}`)}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { useViewBounds, useViewRange, type ViewRangeOptions } from '@/data/ViewRangeProvider';
import { RANGE_KEYS, rangeLabel, stepDay } from '@/data/viewRange';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Segmented } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { spacing, useTheme } from '@/ui/theme';

interface StepButtonProps {
  direction: -1 | 1;
  enabled: boolean;
  label: string;
  onPress: () => void;
}

function StepButton({ direction, enabled, label, onPress }: StepButtonProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={direction === -1 ? 'range-earlier' : 'range-later'}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={direction === -1 ? 'back' : 'chevronRight'} color={enabled ? colors.textMuted : colors.textFaint} size={20} strokeWidth={2} />
    </Pressable>
  );
}

export function RangeBar({ ranges = RANGE_KEYS, defaultRange }: ViewRangeOptions) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const { day, range, window, setDay, setRange } = useViewRange({ ranges, defaultRange });
  const { latest, first } = useViewBounds();
  const label = rangeLabel(window, range, language);
  const canEarlier = range !== 'all' && first !== null && window.from > first;
  const canLater = range !== 'all' && first !== null && window.to < latest;
  const step = (direction: -1 | 1): void => {
    const target = stepDay(day, range, direction);
    setDay(first !== null && target < first ? first : target);
  };
  const options = ranges.map((key) => ({
    value: key,
    label: t(`viewRange.${key}`),
    accessibilityLabel: key === '6m' ? t('viewRange.6mLong') : key === 'all' ? t('viewRange.allLong') : t(`viewRange.${key}`),
    testID: `range-${key}`,
  }));

  return (
    <View testID="range-bar" accessibilityLabel={t('viewRange.group')} style={{ gap: spacing.sm }}>
      {ranges.length > 1 ? <Segmented options={options} value={range} onChange={setRange} testID="range-segments" /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <StepButton direction={-1} enabled={canEarlier} label={t('viewRange.earlier')} onPress={() => step(-1)} />
        <Pressable
          testID="range-label"
          accessibilityRole="button"
          accessibilityLabel={t('viewRange.pick', { label })}
          onPress={() => router.push(`/home/date-picker?day=${day}&mode=view`)}
          style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm }}>
          <AppText variant="bodyStrong" color={colors.textSoft} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {label}
          </AppText>
        </Pressable>
        <StepButton direction={1} enabled={canLater} label={t('viewRange.later')} onPress={() => step(1)} />
      </View>
    </View>
  );
}

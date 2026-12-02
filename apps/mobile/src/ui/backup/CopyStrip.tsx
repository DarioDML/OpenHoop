import { View } from 'react-native';

import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { radius, spacing, useTheme } from '@/ui/theme';

import { dayMonth } from './format';

interface Props {
  firstDay: string | null;
  /** The newest copy that was saved or shared, if any. */
  copy: { madeDay: string; days: number } | null;
  onlyHere: number;
}

/** Which days a copy holds and which are only on this phone, as one bar from the first day to today. */
export function CopyStrip({ firstDay, copy, onlyHere }: Props) {
  const { t, language } = useT();
  const { colors } = useTheme();
  if (firstDay === null) return null;
  const inCopy = copy?.days ?? 0;
  const from = dayMonth(firstDay, language);
  const today = t('copy.strip.today');
  const label =
    copy === null
      ? t('copy.strip.labelNone', { from, to: today })
      : [
          t('copy.strip.label', { from, to: today }),
          t(countKey(inCopy, 'copy.strip.inCopyOne', 'copy.strip.inCopy'), { made: dayMonth(copy.madeDay, language), count: inCopy }),
          t(countKey(onlyHere, 'copy.strip.onlyHereOne', 'copy.strip.onlyHere'), { count: onlyHere }),
        ].join(' ');
  return (
    <View style={{ gap: spacing.sm }} testID="copy-strip">
      <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ flexDirection: 'row', gap: 3, height: 28 }}>
        {inCopy > 0 ? <View style={{ flex: inCopy, borderRadius: radius.sm, backgroundColor: colors.accent }} testID="copy-strip-copy" /> : null}
        {onlyHere > 0 || inCopy === 0 ? (
          <View style={{ flex: Math.max(onlyHere, 1), borderRadius: radius.sm, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface3 }} testID="copy-strip-only" />
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}>
        <AppText variant="label" soft>
          {from}
        </AppText>
        {copy === null ? null : (
          <AppText variant="label" soft>
            {dayMonth(copy.madeDay, language)}
          </AppText>
        )}
        <AppText variant="label" soft>
          {today}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs }}>
        {copy === null ? null : <Legend swatch={colors.accent} text={t(countKey(inCopy, 'copy.legend.inCopyOne', 'copy.legend.inCopy'), { count: inCopy })} />}
        <Legend swatch={colors.surface3} border={colors.borderStrong} text={t(countKey(onlyHere, 'copy.legend.onlyHereOne', 'copy.legend.onlyHere'), { count: onlyHere })} />
      </View>
    </View>
  );
}

function Legend({ swatch, border, text }: { swatch: string; border?: string; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: swatch, borderWidth: border === undefined ? 0 : 1, borderColor: border }} />
      <AppText variant="label" soft>
        {text}
      </AppText>
    </View>
  );
}

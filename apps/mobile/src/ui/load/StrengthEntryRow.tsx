import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import type { StrengthItem } from '@/data/activities';
import type { SessionLoad } from '@/data/strength';
import { countKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { formatClock, formatDuration } from '@/lib/format';
import { formatLoad, LOAD_DISPLAY_MAX, toDisplayLoad } from '@/lib/loadDisplay';
import { useHidden } from '@/ui/HiddenMark';
import { AppText } from '@/ui/AppText';
import { Icon } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { useStrengthLabels } from '@/ui/strength/parts';
import { radius, spacing, useTheme } from '@/ui/theme';

interface Props {
  item: StrengthItem;
  load: SessionLoad | undefined;
  tzOffsetS: number;
  testID?: string;
}

export function StrengthEntryRow({ item, load, tzOffsetS, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const { t, language } = useT();
  const labels = useStrengthLabels();
  const hidden = useHidden()('load');
  const value = hidden ? null : (load?.value ?? null);
  const time = `${formatClock(item.start, tzOffsetS)} – ${formatClock(item.end, tzOffsetS)} · ${t('training.strength.kind')}`;
  const meta = t(countKey(item.sets, 'training.strength.entryMeta.one', 'training.strength.entryMeta.other'), { count: item.sets, volume: labels.volumeText(item.volumeKg) });
  const detail = `${formatDuration(t, item.end - item.start)} · ${meta}`;
  const fraction = value === null ? 0 : Math.min(1, Math.max(0, toDisplayLoad(value) / LOAD_DISPLAY_MAX));
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={value === null ? item.name : `${item.name}, ${t('activity.load.value', { value: formatLoad(value, language) })}`}
      onPress={() => router.push({ pathname: '/strength/summary', params: { id: String(item.sessionId) } })}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ width: 104, minHeight: 56, borderRadius: radius.sm, backgroundColor: colors.tint.load, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}>
        <Icon name="dumbbell" color={colors.metric.loadBright} size={18} />
        {value !== null ? (
          <Num size={26} testID={testID === undefined ? undefined : `${testID}-load`}>
            {formatLoad(value, language)}
          </Num>
        ) : (
          <AppText variant="caption" muted testID={testID === undefined ? undefined : `${testID}-load`}>
            {t(hidden ? 'stealth.hiddenShort' : 'loadScreen.entry.noLoad')}
          </AppText>
        )}
      </View>
      <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
        <AppText variant="name" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {item.name}
        </AppText>
        <AppText variant="label" muted numeric>
          {time}
        </AppText>
        <AppText variant="caption" muted numeric>
          {detail}
        </AppText>
        <View style={{ height: 2, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt }}>
          {fraction > 0 ? <View style={{ width: `${fraction * 100}%`, height: 2, borderRadius: radius.pill, backgroundColor: colors.metric.loadBright }} /> : null}
        </View>
      </View>
      <Icon name="chevronRight" color={colors.textMuted} size={18} />
    </Pressable>
  );
}

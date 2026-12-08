import { router, type Href } from 'expo-router';
import { useRef, useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import type { ActivityType } from '@/data/activityDerived';
import type { ActivityEntry } from '@/data/activities';
import { reasonKey } from '@/i18n';
import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { formatClock, formatDuration } from '@/lib/format';
import { formatLoad, LOAD_DISPLAY_MAX, toDisplayLoad } from '@/lib/loadDisplay';
import { useHidden } from '@/ui/HiddenMark';
import { entryTitle, kindLabel } from '@/ui/activity/entries';
import { AppText } from '@/ui/AppText';
import { Chip } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { Icon, type IconName } from '@/ui/Icon';
import { Num } from '@/ui/Num';
import { radius, spacing, useTheme } from '@/ui/theme';

const TYPE_ICONS: Partial<Record<ActivityType, IconName>> = {
  walking: 'steps',
  hiking: 'steps',
  strength: 'dumbbell',
  yoga: 'wind',
  pilates: 'wind',
};

interface Props {
  entry: ActivityEntry;
  href: Href;
  tzOffsetS: number;
  sameAs?: string | null;
  testID?: string;
}

export function LoadEntryRow({ entry, href, tzOffsetS, sameAs = null, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const { t, language } = useT();
  const title = entryTitle(t, entry);
  const hidden = useHidden()('load');
  const load = hidden ? null : entry.metrics.load;
  const icon = (entry.type === null ? undefined : TYPE_ICONS[entry.type]) ?? 'pulse';
  const time = `${formatClock(entry.start, tzOffsetS)} – ${formatClock(entry.end, tzOffsetS)} · ${kindLabel(t, entry.kind)}`;
  const hr =
    entry.metrics.avgHr !== null && entry.metrics.maxHr !== null
      ? t('load.workoutStats', { avg: Math.round(entry.metrics.avgHr), max: Math.round(entry.metrics.maxHr) })
      : t('activity.noHr');
  const loadReason = !hidden && entry.hasLoad && load === null ? t(reasonKey(entry.metrics.loadReason)) : null;
  const detail = [formatDuration(t, entry.metrics.activeS), hr, loadReason].filter((part): part is string => part !== null).join(' · ');
  const fraction = load === null ? 0 : Math.min(1, Math.max(0, toDisplayLoad(load) / LOAD_DISPLAY_MAX));
  const row = (
    <Pressable
      testID={entry.possible ? undefined : testID}
      accessibilityRole="button"
      accessibilityLabel={load === null ? title : `${title}, ${t('activity.load.value', { value: formatLoad(load, language) })}`}
      onPress={() => router.push(href)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        padding: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        opacity: pressed ? 0.85 : 1,
      })}>
      <View style={{ width: 104, minHeight: 56, borderRadius: radius.sm, backgroundColor: colors.tint.load, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}>
        <Icon name={icon} color={colors.metric.loadBright} size={18} />
        {load !== null ? (
          <Num size={26} testID={testID === undefined ? undefined : `${testID}-load`}>
            {formatLoad(load, language)}
          </Num>
        ) : (
          <AppText variant="caption" muted testID={testID === undefined ? undefined : `${testID}-load`}>
            {t(hidden ? 'stealth.hiddenShort' : 'loadScreen.entry.noLoad')}
          </AppText>
        )}
      </View>
      <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
        <AppText variant="name" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {title}
        </AppText>
        <AppText variant="label" muted numeric>
          {time}
        </AppText>
        <AppText variant="caption" muted numeric>
          {detail}
        </AppText>
        {sameAs !== null ? (
          <AppText variant="caption" muted testID={testID === undefined ? undefined : `${testID}-same`}>
            {t('training.strength.sameSession', { name: sameAs })}
          </AppText>
        ) : null}
        <View style={{ height: 2, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt }}>
          {fraction > 0 ? <View style={{ width: `${fraction * 100}%`, height: 2, borderRadius: radius.pill, backgroundColor: colors.metric.loadBright }} /> : null}
        </View>
      </View>
      <Icon name="chevronRight" color={colors.textMuted} size={18} />
    </Pressable>
  );
  if (!entry.possible) return row;
  return (
    <View testID={testID} style={{ borderRadius: radius.md, backgroundColor: colors.surface }}>
      {row}
      <PossibleFooter entry={entry} title={title} testID={testID === undefined ? undefined : `${testID}-confirm`} />
    </View>
  );
}

function PossibleFooter({ entry, title, testID }: { entry: ActivityEntry; title: string; testID?: string }): ReactElement {
  const { t } = useT();
  const { saveActivity } = useAppData();
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const confirm = (): void => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    void saveActivity({ source: 'auto', detectedStart: entry.detectedStart ?? entry.start, type: 'other', start: entry.start, end: entry.end, paused: [], note: null }).finally(() => {
      saving.current = false;
      setBusy(false);
    });
  };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.md }}>
      <Chip label={t('workout.possible')} tone="warning" />
      <Button label={t('workout.confirm')} variant="secondary" compact disabled={busy} onPress={confirm} accessibilityLabel={t('workout.confirmA11y', { name: title })} testID={testID} />
    </View>
  );
}

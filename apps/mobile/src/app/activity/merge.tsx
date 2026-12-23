import { router } from 'expo-router';
import { useState, type ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import { ACTIVITY_TYPES, type ActivityType } from '@/data/activityDerived';
import { mergeCandidates, mergePreview, mergeTarget, type ActivityEntry, type MergeTarget } from '@/data/activities';
import { useAppData } from '@/data/context';
import { formatHm, formatLongDay } from '@/data/dailyDerived';
import { routeStats } from '@/data/route';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { unixToIsoDate } from '@/lib/dates';
import { formatClock, formatDuration } from '@/lib/format';
import { ActivityGlyph } from '@/ui/activity/ActivityGlyph';
import { entryTitle, useResolvedEntry } from '@/ui/activity/entries';
import { MergedRouteMap, useDistanceText, useRoutes } from '@/ui/activity/MergeCard';
import { NoDataScreen } from '@/ui/activity/parts';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Pill } from '@/ui/Chip';
import { Button } from '@/ui/controls';
import { Divider, Page } from '@/ui/daily/bits';
import { Icon } from '@/ui/Icon';
import { Sheet } from '@/ui/Sheet';
import { radius, spacing, useTheme } from '@/ui/theme';

interface Pickable {
  entry: ActivityEntry;
  target: MergeTarget;
}

export default function MergeActivitiesScreen() {
  const { t } = useT();
  const resolved = useResolvedEntry();
  const { days, activities } = useAppData();
  const [merging, setMerging] = useState(false);
  if (resolved === null) return merging ? null : <NoDataScreen title={t('activity.merge.title')} notFound />;
  const { entry, workout, tzOffsetS } = resolved;
  const self = workout !== null && entry.id === null ? ({ kind: 'detected', workout } as const) : mergeTarget(entry, []);
  if (self === null) return <NoDataScreen title={t('activity.merge.title')} notFound />;
  const all: Pickable[] = [{ entry, target: self }, ...mergeCandidates(days, activities, entry).map((c) => ({ entry: c.entry, target: c.target }))].sort((a, b) => a.entry.start - b.entry.start);
  return <MergePicker key={entry.key} start={entry.key} all={all} tzOffsetS={tzOffsetS} onMerging={setMerging} />;
}

function MergePicker({ start, all, tzOffsetS, onMerging }: { start: string; all: readonly Pickable[]; tzOffsetS: number; onMerging: (on: boolean) => void }): ReactElement {
  const { mergeEntries } = useAppData();
  const { t, language } = useT();
  const { colors } = useTheme();
  const distance = useDistanceText();
  const [picked, setPicked] = useState<readonly string[]>([start]);
  const [type, setType] = useState<ActivityType | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const routes = useRoutes(all.map((p) => p.entry.id));
  const chosen = all.filter((p) => picked.includes(p.entry.key));
  const preview = mergePreview(chosen.map((p) => p.entry));
  const mergedType = type ?? preview?.type ?? null;
  const chosenRoutes = all.flatMap((p, i) => (picked.includes(p.entry.key) ? [routes[i] ?? []] : []));
  const meters = chosenRoutes.reduce((sum, r) => sum + (r.length >= 2 ? routeStats(r).distanceM : 0), 0);
  const hasRoute = chosenRoutes.some((r) => r.length >= 2);
  const clock = (s: number): string => formatClock(s, tzOffsetS);
  const dayOf = (s: number): string => unixToIsoDate(s, tzOffsetS);
  const groups = all.reduce<{ day: string; items: { pickable: Pickable; index: number }[] }[]>((out, pickable, index) => {
    const day = dayOf(pickable.entry.start);
    const last = out[out.length - 1];
    if (last !== undefined && last.day === day) last.items.push({ pickable, index });
    else out.push({ day, items: [{ pickable, index }] });
    return out;
  }, []);

  const toggle = (key: string): void => {
    setProblem(null);
    setPicked((current) => (current.includes(key) ? current.filter((k) => k !== key) : [...current, key]));
  };

  const merge = async (): Promise<void> => {
    if (chosen.length < 2 || busy) return;
    setBusy(true);
    onMerging(true);
    const outcome = await mergeEntries(
      chosen.map((p) => p.target),
      type ?? undefined,
    );
    if (outcome.ok) {
      router.replace({ pathname: '/activity/details', params: { id: String(outcome.id), merged: String(chosen.length) } });
      return;
    }
    setBusy(false);
    onMerging(false);
    setProblem(`activity.merge.problem.${outcome.problem}`);
  };

  const summary = (): string => {
    if (preview === null) return '';
    const total = formatHm(preview.end - preview.start);
    const parts = [meters > 0 ? t('activity.merge.totalDistance', { time: total, distance: distance(meters) }) : t('activity.merge.total', { time: total })];
    const gap = preview.gaps[0];
    if (preview.gaps.length === 1 && gap !== undefined) parts.push(t('activity.merge.gapOne', { minutes: formatDuration(t, gap.end - gap.start), start: clock(gap.start), end: clock(gap.end) }));
    else if (preview.gaps.length > 1) parts.push(t('activity.merge.gapMany', { count: preview.gaps.length, minutes: formatDuration(t, preview.gaps.reduce((s, g) => s + g.end - g.start, 0)) }));
    parts.push(t(hasRoute ? 'activity.merge.oneLoad' : 'activity.merge.oneLoadNoRoute'));
    return parts.join(' ');
  };

  return (
    <Page
      title={t('activity.merge.selected', { count: chosen.length })}
      tint="load"
      close
      testID="activity-merge"
      hero={
        <AppText variant="lead" soft>
          {t('activity.merge.pickIntro')}
        </AppText>
      }>
      {groups.map((group) => (
        <View key={group.day} style={{ gap: spacing.md }}>
          <AppText variant="cardTitle" accessibilityRole="header">
            {formatLongDay(group.day, language)}
          </AppText>
          <Card style={{ gap: 0, paddingVertical: spacing.xs }}>
            {group.items.map(({ pickable, index }, i) => {
              const on = picked.includes(pickable.entry.key);
              const route = routes[index] ?? [];
              const span = `${clock(pickable.entry.start)} – ${clock(pickable.entry.end)}`;
              const subtitle = route.length >= 2 ? `${span} · ${distance(routeStats(route).distanceM)}` : span;
              return (
                <View key={pickable.entry.key}>
                  {i > 0 ? <Divider /> : null}
                  <Pressable
                    testID={`merge-pick-${pickable.entry.key}`}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    onPress={() => toggle(pickable.entry.key)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 76, paddingVertical: spacing.md }}>
                    <View
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 6,
                        borderWidth: on ? 0 : 2,
                        borderColor: colors.textMuted,
                        backgroundColor: on ? colors.accent : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}>
                      {on ? <Icon name="check" color={colors.accentOn} size={16} strokeWidth={3} /> : null}
                    </View>
                    <ActivityGlyph type={pickable.entry.type} size={40} />
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <AppText variant="body" style={{ fontWeight: '500' }}>
                        {entryTitle(t, pickable.entry)}
                      </AppText>
                      <AppText variant="label" muted>
                        {subtitle}
                      </AppText>
                    </View>
                  </Pressable>
                </View>
              );
            })}
          </Card>
        </View>
      ))}

      {preview !== null ? (
        <Card testID="merge-preview" style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Icon name="merge" color={colors.accent} size={22} strokeWidth={2} />
            <AppText variant="label" muted style={{ fontWeight: '600' }}>
              {t('activity.merge.becomes')}
            </AppText>
          </View>
          <AppText variant="cardTitle" testID="merge-preview-title">
            {t('activity.merge.result', { type: mergedType === null ? t('workout.default') : t(`activity.type.${mergedType}`), start: clock(preview.start), end: clock(preview.end) })}
          </AppText>
          <AppText variant="label" soft testID="merge-preview-summary">
            {summary()}
          </AppText>
          <View style={{ borderRadius: radius.sm, overflow: 'hidden' }}>
            <MergedRouteMap routes={chosenRoutes} height={140} testID="merge-preview-map" />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <AppText variant="label" muted style={{ flex: 1 }}>
              {t('activity.merge.type')}
            </AppText>
            <Pressable
              testID="merge-type"
              accessibilityRole="button"
              accessibilityLabel={`${t('activity.merge.type')}: ${mergedType === null ? t('workout.default') : t(`activity.type.${mergedType}`)}`}
              onPress={() => setChoosing(true)}
              style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <AppText variant="label" style={{ fontWeight: '600' }}>
                {mergedType === null ? t('workout.default') : t(`activity.type.${mergedType}`)}
              </AppText>
              <Icon name="chevronDown" color={colors.textMuted} size={16} strokeWidth={2} />
            </Pressable>
          </View>
        </Card>
      ) : null}

      {problem !== null ? (
        <AppText variant="label" color={colors.negative} testID="merge-problem" accessibilityLiveRegion="polite">
          {t(problem)}
        </AppText>
      ) : null}
      <Button
        testID="merge-confirm"
        label={t('activity.merge.confirm', { count: chosen.length })}
        icon="merge"
        busy={busy}
        disabled={chosen.length < 2}
        reason={chosen.length < 2 ? t('activity.merge.needsTwo') : null}
        onPress={() => void merge()}
      />
      <AppText variant="label" muted>
        {t('activity.merge.undoNote')}
      </AppText>

      <Sheet visible={choosing} onClose={() => setChoosing(false)} title={t('activity.merge.type')} testID="merge-type-sheet">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {ACTIVITY_TYPES.map((option) => (
            <Pill
              key={option}
              label={t(`activity.type.${option}`)}
              selected={mergedType === option}
              testID={`merge-type-${option}`}
              onPress={() => {
                setType(option);
                setChoosing(false);
              }}
            />
          ))}
        </View>
      </Sheet>
    </Page>
  );
}

import { mergeRoutes } from '@openhoop/core/activity-merge';
import { router } from 'expo-router';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';

import { madeFromParts, mergeCandidates, mergedSources, routeWithin, toActivityType, type ActivityEntry } from '@/data/activities';
import { useAppData } from '@/data/context';
import { HIDDEN_ZONE_M, markerStepM, routeStats, visibleRoute, type RoutePoint } from '@/data/route';
import { useT } from '@/i18n/useT';
import { formatClock, formatDuration } from '@/lib/format';
import { formatDistance, useUnits } from '@/lib/units';
import { currentNetworkPrefs } from '@/net';
import { featureEnabled, strictestPrefs } from '@/net/features';
import { RouteMap } from '@/ui/activity/RouteMap';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button } from '@/ui/controls';
import { Divider } from '@/ui/daily/bits';
import { spacing, useTheme } from '@/ui/theme';

const PART_COLORS = 2;

export function useDistanceText(): (meters: number) => string {
  const { language } = useT();
  const units = useUnits();
  return (meters: number): string => {
    const d = formatDistance(meters, units, language, 1);
    return `${d.value} ${d.unit}`;
  };
}

/** Both routes on one small map, with the hidden ends and the map setting the activity screen uses. */
export function MergedRouteMap({ routes, height, testID }: { routes: readonly (readonly RoutePoint[])[]; height: number; testID?: string }): ReactElement | null {
  const { userData } = useAppData();
  const { t } = useT();
  const units = useUnits();
  const shown = useMemo(() => {
    const merged = mergeRoutes(routes.filter((r) => r.length > 0));
    if (merged === null || merged.length < 2) return null;
    const hide = userData.hideRouteEnds ? HIDDEN_ZONE_M : 0;
    return visibleRoute(merged, hide, hide, markerStepM(routeStats(merged).distanceM, units));
  }, [routes, userData.hideRouteEnds, units]);
  if (shown === null) return null;
  const network = strictestPrefs(userData.network, currentNetworkPrefs());
  return (
    <RouteMap
      points={shown.points}
      markers={[]}
      markerLabel={() => ''}
      network={featureEnabled(network, 'maps') ? network : null}
      label={t('activity.merge.mapLabel')}
      height={height}
      testID={testID}
    />
  );
}

/** For an activity made by a merge: what it was made from, and the way back. */
export function MadeFromCard({ entry, route, tzOffsetS }: { entry: ActivityEntry; route: readonly RoutePoint[] | null; tzOffsetS: number }): ReactElement | null {
  const { activities, splitMerged } = useAppData();
  const { t } = useT();
  const { colors } = useTheme();
  const distance = useDistanceText();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const sources = mergedSources(activities, entry.id);
  if (sources.length === 0 || entry.id === null) return null;
  const id = entry.id;
  const parts = madeFromParts(sources);
  const swatch = [colors.metric.load, colors.accent];

  const split = async (): Promise<void> => {
    setBusy(true);
    setFailed(false);
    const firstPart = sources[0];
    const ok = await splitMerged(id);
    setBusy(false);
    if (!ok) {
      setFailed(true);
      return;
    }
    if (firstPart !== undefined) router.replace({ pathname: '/activity/details', params: { id: String(firstPart.id) } });
  };

  return (
    <View style={{ gap: spacing.md }} testID="detail-merged">
      <AppText variant="label" muted style={{ fontWeight: '600', marginTop: spacing.sm }}>
        {t('activity.merge.madeFrom')}
      </AppText>
      <Card style={{ gap: 0, paddingVertical: spacing.xs }}>
        {parts.map((part, i) => {
          const start = part.kind === 'part' ? part.row.start : part.start;
          const end = part.kind === 'part' ? part.row.end : part.end;
          const meters = part.kind === 'part' && route !== null ? routeStats(routeWithin(route, start, end)).distanceM : 0;
          const detail =
            part.kind === 'pause'
              ? t('activity.merge.pause', { minutes: formatDuration(t, end - start) })
              : [t('activity.merge.part', { n: part.index + 1, type: t(`activity.type.${toActivityType(part.row.type)}`) }), meters > 0 ? distance(meters) : null]
                  .filter((s): s is string => s !== null)
                  .join(' · ');
          return (
            <View key={part.kind === 'part' ? `p${part.row.id}` : `g${start}`}>
              {i > 0 ? <Divider /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 68, paddingVertical: spacing.md }} testID={`detail-merged-${part.kind}-${i}`}>
                {part.kind === 'part' ? (
                  <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: swatch[part.index % PART_COLORS] }} />
                ) : (
                  <View style={{ width: 12, height: 0, borderTopWidth: 3, borderStyle: 'dashed', borderColor: colors.textMuted }} />
                )}
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <AppText variant="body" style={{ fontWeight: '500' }}>
                    {`${formatClock(start, tzOffsetS)} – ${formatClock(end, tzOffsetS)}`}
                  </AppText>
                  <AppText variant="label" muted>
                    {detail}
                  </AppText>
                </View>
              </View>
            </View>
          );
        })}
      </Card>
      {failed ? (
        <AppText variant="label" color={colors.negative} testID="detail-merge-problem" accessibilityLiveRegion="polite">
          {t('activity.merge.problem.error')}
        </AppText>
      ) : null}
      <Button testID="detail-unmerge" label={t('activity.merge.split', { count: sources.length })} icon="split" variant="tertiary" disabled={busy} onPress={() => void split()} />
    </View>
  );
}

/** The way into merging, shown only when another activity close enough can be merged with this one. */
export function MergeButton({ entry, query }: { entry: ActivityEntry; query: Record<string, string> }): ReactElement | null {
  const { days, activities } = useAppData();
  const { t } = useT();
  if (mergedSources(activities, entry.id).length > 0 || mergeCandidates(days, activities, entry).length === 0) return null;
  return <Button testID="detail-merge-open" label={t('activity.merge.open')} icon="merge" variant="secondary" onPress={() => router.push({ pathname: '/activity/merge', params: query })} />;
}

export function useRoutes(ids: readonly (number | null)[]): (readonly RoutePoint[])[] {
  const { routeFor } = useAppData();
  const key = ids.join(',');
  const [routes, setRoutes] = useState<(readonly RoutePoint[])[]>([]);
  useEffect(() => {
    let alive = true;
    const wanted = key === '' ? [] : key.split(',');
    Promise.all(wanted.map((id) => (id === '' || id === 'null' ? Promise.resolve([]) : routeFor(Number(id)).catch((): RoutePoint[] => [])))).then((loaded) => {
      if (alive) setRoutes(loaded);
    });
    return () => {
      alive = false;
    };
  }, [key, routeFor]);
  return routes;
}

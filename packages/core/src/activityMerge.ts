import type { Interval } from '@openhoop/analytics';

import { ROUTE_MAX_POINTS, ROUTE_MAX_SEGMENTS } from './routes';
import type { RoutePoint } from './routes';

/** The stretches inside the merged span that no source covers: the time between two activities. */
export function mergeGaps(sources: readonly { start: number; end: number }[]): Interval[] {
  const ordered = [...sources].sort((a, b) => a.start - b.start);
  const gaps: Interval[] = [];
  let reach: number | null = null;
  for (const s of ordered) {
    if (reach !== null && s.start > reach) gaps.push({ start: reach, end: s.start });
    reach = reach === null ? s.end : Math.max(reach, s.end);
  }
  return gaps;
}

export function mergeRoutes(routes: readonly (readonly RoutePoint[])[]): RoutePoint[] | null {
  const tagged = routes.flatMap((points, source) => points.map((point) => ({ point, source })));
  if (tagged.length > ROUTE_MAX_POINTS) return null;
  tagged.sort((a, b) => a.point.tMs - b.point.tMs || a.source - b.source);
  const out: RoutePoint[] = [];
  let segment = -1;
  let key = '';
  for (const { point, source } of tagged) {
    const next = `${source}:${point.segment}`;
    if (next !== key) {
      segment++;
      key = next;
    }
    if (segment > ROUTE_MAX_SEGMENTS) return null;
    out.push({ ...point, segment });
  }
  return out;
}

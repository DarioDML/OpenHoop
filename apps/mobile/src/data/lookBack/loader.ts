import { routeStats, type RoutePoint } from '../route';
import { storySessions } from './sessions';
import { mergeStoryDays } from './storyDays';
import type { LookBackInput, LookBackSources } from './types';

type RouteReader = (id: number) => Promise<RoutePoint[]>;
type BatchRouteReader = (ids: readonly number[]) => Promise<Map<number, RoutePoint[]>>;

const routeDistances = new Map<number, { updatedAt: number; distance: number | null }>();
let cached: { sources: LookBackSources; promise: Promise<LookBackInput> } | null = null;

async function distancesOf(sources: LookBackSources, routeFor: RouteReader, routesFor?: BatchRouteReader): Promise<Map<number, number>> {
  const distances = new Map<number, number>();
  const missing: { id: number; updatedAt: number }[] = [];
  for (const row of sources.activities) {
    if (row.deletedAt !== null) continue;
    const known = routeDistances.get(row.id);
    if (known !== undefined && known.updatedAt === row.updatedAt) {
      if (known.distance !== null) distances.set(row.id, known.distance);
    } else {
      missing.push({ id: row.id, updatedAt: row.updatedAt });
    }
  }
  if (missing.length > 0 && routesFor !== undefined) {
    try {
      const byId = await routesFor(missing.map((m) => m.id));
      for (const m of missing) {
        const points = byId.get(m.id) ?? [];
        const distance = points.length === 0 ? null : routeStats(points).distanceM;
        routeDistances.set(m.id, { updatedAt: m.updatedAt, distance });
        if (distance !== null) distances.set(m.id, distance);
      }
      return distances;
    } catch {
      // Fall back to per-activity reads if the batch call fails.
    }
  }
  for (const m of missing) {
    let distance: number | null;
    try {
      const points = await routeFor(m.id);
      distance = points.length === 0 ? null : routeStats(points).distanceM;
      routeDistances.set(m.id, { updatedAt: m.updatedAt, distance });
    } catch {
      distance = null;
    }
    if (distance !== null) distances.set(m.id, distance);
  }
  return distances;
}

export async function loadLookBackInput(sources: LookBackSources, routeFor: RouteReader, routesFor?: BatchRouteReader): Promise<LookBackInput> {
  const distances = await distancesOf(sources, routeFor, routesFor);
  const days = mergeStoryDays(sources);
  return { days, sessions: storySessions(sources, days, distances), strength: sources.strength };
}

function sameSources(a: LookBackSources, b: LookBackSources): boolean {
  return a.days === b.days && a.activities === b.activities && a.strength === b.strength && a.vendor === b.vendor && a.hcSteps === b.hcSteps;
}

export function lookBackInput(sources: LookBackSources, routeFor: RouteReader, routesFor?: BatchRouteReader): Promise<LookBackInput> {
  if (cached !== null && sameSources(cached.sources, sources)) return cached.promise;
  const promise = loadLookBackInput(sources, routeFor, routesFor);
  const entry = { sources, promise };
  cached = entry;
  promise.catch(() => {
    if (cached === entry) cached = null;
  });
  return promise;
}

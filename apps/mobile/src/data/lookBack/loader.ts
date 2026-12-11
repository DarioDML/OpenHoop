import { routeStats, type RoutePoint } from '../route';
import { storySessions } from './sessions';
import { mergeStoryDays } from './storyDays';
import type { LookBackInput, LookBackSources } from './types';

type RouteReader = (id: number) => Promise<RoutePoint[]>;

const routeDistances = new Map<number, { updatedAt: number; distance: number | null }>();
let cached: { sources: LookBackSources; promise: Promise<LookBackInput> } | null = null;

async function distancesOf(sources: LookBackSources, routeFor: RouteReader): Promise<Map<number, number>> {
  const distances = new Map<number, number>();
  for (const row of sources.activities) {
    if (row.deletedAt !== null) continue;
    const known = routeDistances.get(row.id);
    let distance = known !== undefined && known.updatedAt === row.updatedAt ? known.distance : undefined;
    if (distance === undefined) {
      try {
        const points = await routeFor(row.id);
        distance = points.length === 0 ? null : routeStats(points).distanceM;
        routeDistances.set(row.id, { updatedAt: row.updatedAt, distance });
      } catch {
        distance = null;
      }
    }
    if (distance !== null) distances.set(row.id, distance);
  }
  return distances;
}

export async function loadLookBackInput(sources: LookBackSources, routeFor: RouteReader): Promise<LookBackInput> {
  const distances = await distancesOf(sources, routeFor);
  const days = mergeStoryDays(sources);
  return { days, sessions: storySessions(sources, days, distances), strength: sources.strength };
}

function sameSources(a: LookBackSources, b: LookBackSources): boolean {
  return a.days === b.days && a.activities === b.activities && a.strength === b.strength && a.vendor === b.vendor && a.hcSteps === b.hcSteps;
}

export function lookBackInput(sources: LookBackSources, routeFor: RouteReader): Promise<LookBackInput> {
  if (cached !== null && sameSources(cached.sources, sources)) return cached.promise;
  const promise = loadLookBackInput(sources, routeFor);
  const entry = { sources, promise };
  cached = entry;
  promise.catch(() => {
    if (cached === entry) cached = null;
  });
  return promise;
}

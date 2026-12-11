import { routeStats, type RoutePoint } from '@/data/route';
import { loadLookBackInput, lookBackInput } from '@/data/lookBack/loader';

import { activityRow, bandDays, localEpoch, sourcesOf } from './support/lookBackData';

const DAY = '2026-03-10';

function trackOf(rows: number): RoutePoint[] {
  return Array.from({ length: rows }, (_, index) => ({ tMs: index * 10_000, lat: 52 + index * 0.0001, lon: 5, altM: null, accuracyM: 5, segment: 0 }));
}

function ride(id: number, updatedAt = 1) {
  return activityRow(id, localEpoch(DAY, 7 * 60 + id), localEpoch(DAY, 8 * 60 + id), { type: 'cycling', updatedAt });
}

describe('look back loader', () => {
  it('reads each route once and turns it into a distance', async () => {
    const routeFor = jest.fn(async (id: number): Promise<RoutePoint[]> => (id === 101 ? trackOf(30) : []));
    const sources = sourcesOf({ days: bandDays(DAY, DAY), activities: [ride(101), ride(102), { ...ride(103), deletedAt: 5 }] });
    const input = await loadLookBackInput(sources, routeFor);
    expect(routeFor).toHaveBeenCalledTimes(2);
    expect(routeFor.mock.calls.map(([id]) => id)).toEqual([101, 102]);
    const expected = routeStats(trackOf(30)).distanceM;
    expect(expected).toBeGreaterThan(0);
    expect(input.sessions.map((s) => s.distanceM)).toEqual([expected, null]);
    expect(input.days).toHaveLength(1);
    expect(input.strength).toBe(sources.strength);
  });

  it('keeps no distance for a route that cannot be read', async () => {
    const routeFor = jest.fn(async (id: number): Promise<RoutePoint[]> => {
      if (id === 111) throw new Error('unreadable');
      return trackOf(30);
    });
    const sources = sourcesOf({ days: bandDays(DAY, DAY), activities: [ride(111), ride(112)] });
    const input = await loadLookBackInput(sources, routeFor);
    expect(input.sessions.map((s) => s.distanceM)).toEqual([null, routeStats(trackOf(30)).distanceM]);
  });

  it('reuses the result while the data is the same', async () => {
    const routeFor = jest.fn(async (): Promise<RoutePoint[]> => trackOf(10));
    const sources = sourcesOf({ days: bandDays(DAY, DAY), activities: [ride(201)] });
    const first = lookBackInput(sources, routeFor);
    const second = lookBackInput(sources, routeFor);
    expect(second).toBe(first);
    await first;
    expect(lookBackInput(sources, routeFor)).toBe(first);
    expect(routeFor).toHaveBeenCalledTimes(1);
  });

  it('works the story out again after new days, without reading routes again', async () => {
    const routeFor = jest.fn(async (): Promise<RoutePoint[]> => trackOf(10));
    const activities = [ride(301)];
    const before = sourcesOf({ days: bandDays(DAY, DAY), activities });
    const first = await lookBackInput(before, routeFor);
    const after = sourcesOf({ days: bandDays(DAY, '2026-03-11'), activities });
    const second = await lookBackInput(after, routeFor);
    expect(second).not.toBe(first);
    expect(second.days).toHaveLength(2);
    expect(routeFor).toHaveBeenCalledTimes(1);
    expect(second.sessions[0]?.distanceM).toBe(first.sessions[0]?.distanceM);
  });

  it('reads a route again after the activity was edited', async () => {
    const routeFor = jest.fn(async (): Promise<RoutePoint[]> => trackOf(10));
    await lookBackInput(sourcesOf({ days: bandDays(DAY, DAY), activities: [ride(401, 1)] }), routeFor);
    await lookBackInput(sourcesOf({ days: bandDays(DAY, DAY), activities: [ride(401, 2)] }), routeFor);
    expect(routeFor).toHaveBeenCalledTimes(2);
  });
});

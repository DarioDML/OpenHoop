import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ActivityInputError,
  bindActivityStore,
  checkActivityInput,
  computeActivityMetrics,
  exportCsv,
  ROUTE_MAX_POINTS,
  heartRatePoints,
  listRoute,
  loadReference,
  mergeActivities,
  mergeRoutes,
  mergedFrom,
  metricsFromPoints,
  openStore,
  parsePaused,
  mergeGaps,
  planMerge,
  saveRoute,
  sleepSpans,
  unmergeActivity,
} from '../src/index';
import type { ActivityInput, ActivityMetricsRecord, ActivityStore, DayRecord, DeviceRow, RoutePoint, SampleRow, Store } from '../src/index';
import { openStrictDriver } from './strictDriver';

const T0 = 1_800_000_000;

const EMPTY: ActivityMetricsRecord = { activeS: 0, load: null, loadReason: 'no-data', zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: null, maxHr: null, hrSeconds: 0, activeMinutes: null };

function input(deviceId: number, over: Partial<ActivityInput> = {}): ActivityInput {
  return { deviceId, source: 'manual', detectedStart: null, type: 'running', start: T0, end: T0 + 1800, paused: [], note: null, ...over };
}

function row(deviceId: number, t: number, hr: number | null, source: SampleRow['source'] = 'history'): SampleRow {
  return { deviceId, t, source, hr, rr: [], steps: null, skinTempC: null, spo2Raw: null, state: null, motionG: null, chunkId: null };
}

describe('activity store', () => {
  let store: Store;
  let activities: ActivityStore;
  let device: DeviceRow;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    activities = bindActivityStore(store.driver);
    device = await store.upsertDevice({ bleId: 'AA', name: null, model: null, firmware: null, serial: null, ownerSince: null, configSnapshot: null });
  });
  afterEach(async () => {
    await store.driver.close();
  });

  it('saves, lists, edits and exports an activity', async () => {
    const saved = await activities.save(input(device.id, { note: '  easy run  ', paused: [{ start: T0 + 600, end: T0 + 700 }] }), EMPTY, 10);
    expect(saved).toMatchObject({ source: 'manual', type: 'running', note: 'easy run', deletedAt: null, createdAt: 10, updatedAt: 10 });
    expect(saved.paused).toEqual([{ start: T0 + 600, end: T0 + 700 }]);
    const edited = await activities.save(input(device.id, { type: 'cycling', end: T0 + 3600 }), { ...EMPTY, load: 5.5, loadReason: null }, 20, saved.id);
    expect(edited).toMatchObject({ id: saved.id, type: 'cycling', end: T0 + 3600, createdAt: 10, updatedAt: 20 });
    expect(edited.metrics.load).toBe(5.5);
    expect(await activities.list(device.id)).toHaveLength(1);
    const csv = await exportCsv(store, 'activities');
    expect(csv.split('\r\n')[0]).toContain('id,device_id,source,detected_start,type,start,end,paused');
    expect(csv).toContain(',cycling,');
  });

  it('rejects invalid input', async () => {
    await expect(activities.save(input(device.id, { end: T0 }), EMPTY, 1)).rejects.toBeInstanceOf(ActivityInputError);
    await expect(activities.save(input(device.id, { end: T0 + 25 * 3600 }), EMPTY, 1)).rejects.toThrow('too long');
    await expect(activities.save(input(device.id, { type: 'DROP TABLE' }), EMPTY, 1)).rejects.toThrow('bad type');
    await expect(activities.save(input(device.id, { source: 'auto' }), EMPTY, 1)).rejects.toThrow('detected start');
    await expect(activities.save(input(device.id), EMPTY, 1, 999)).rejects.toThrow('does not exist');
    expect(checkActivityInput(input(device.id, { paused: [{ start: T0 - 100, end: T0 + 10 }, { start: T0 + 5, end: T0 + 20 }] })).paused).toEqual([
      { start: T0, end: T0 + 20 },
    ]);
    expect(checkActivityInput(input(device.id, { note: 'x'.repeat(900) })).note).toHaveLength(500);
  });

  it('keeps a deleted detected workout as a stored override but purges deleted own activities', async () => {
    const own = await activities.save(input(device.id), EMPTY, 1);
    const override = await activities.save(input(device.id, { source: 'auto', detectedStart: T0 + 5000, start: T0 + 5000, end: T0 + 6000 }), EMPTY, 1);
    await activities.setDeleted(own.id, 50, 50);
    await activities.setDeleted(override.id, 50, 50);
    expect((await activities.get(own.id))?.deletedAt).toBe(50);
    await activities.setDeleted(own.id, null, 51);
    expect((await activities.get(own.id))?.deletedAt).toBeNull();
    await activities.setDeleted(own.id, 52, 52);
    expect(await activities.purgeDeleted(device.id)).toBe(1);
    expect(await activities.get(own.id)).toBeNull();
    expect((await activities.findDetected(device.id, T0 + 5000))?.deletedAt).toBe(50);
    await expect(activities.save(input(device.id, { source: 'auto', detectedStart: T0 + 5000 }), EMPTY, 2)).rejects.toThrow();
    await activities.remove(override.id);
    expect(await activities.findDetected(device.id, T0 + 5000)).toBeNull();
  });

  it('computes metrics from stored samples, one source per second', async () => {
    const rows: SampleRow[] = [];
    for (let t = T0; t < T0 + 1800; t++) rows.push(row(device.id, t, 150));
    for (let t = T0; t < T0 + 600; t++) rows.push(row(device.id, t, 199, 'hrm'));
    await store.insertSamples(rows);
    const m = await computeActivityMetrics(store, device.id, { start: T0, end: T0 + 1800 }, [], { rest: 60, max: 190 }, []);
    expect(m.hrSeconds).toBe(1800);
    expect(m.avgHr).toBe(150);
    expect(m.load).toBeGreaterThan(0);
    expect(m.loadReason).toBeNull();
    const saved = await activities.save(input(device.id), m, 5);
    expect(saved.metrics.activeMinutes).toEqual(m.activeMinutes);
    expect(saved.metrics.activeMinutes?.measuredMinutes).toBe(30);
    const empty = await computeActivityMetrics(store, device.id, { start: T0 + 9000, end: T0 + 9600 }, [], { rest: 60, max: 190 }, []);
    expect(empty).toMatchObject({ load: null, loadReason: 'no-data', hrSeconds: 0 });
  });
});

describe('movement during sleep', () => {
  const REST = { rest: 60, max: 190 };
  let store: Store;
  let device: DeviceRow;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    device = await store.upsertDevice({ bleId: 'AA', name: null, model: null, firmware: null, serial: null, ownerSince: null, configSnapshot: null });
    await store.insertSamples(Array.from({ length: 1800 }, (_, i) => ({ ...row(device.id, T0 + i, 65), motionG: 0.13 })));
  });
  afterEach(async () => {
    await store.driver.close();
  });

  const moved = async (asleep: { start: number; end: number }[]): Promise<number> =>
    (await computeActivityMetrics(store, device.id, { start: T0, end: T0 + 1800 }, [], REST, asleep)).activeMinutes?.moveMlPerKg ?? 0;

  it('counts no movement energy for the minutes of an activity whose middle was slept', async () => {
    const awake = await moved([]);
    expect(awake).toBeGreaterThan(0);
    expect(await moved([{ start: T0 + 900, end: T0 + 7200 }])).toBeCloseTo(awake / 2, 5);
    expect(await moved([{ start: T0 - 600, end: T0 + 1800 }])).toBe(0);
    expect(await moved([{ start: T0 + 870, end: T0 + 7200 }])).toBeCloseTo((awake * 14) / 30, 5);
    expect(await moved([{ start: T0 + 871, end: T0 + 7200 }])).toBeCloseTo((awake * 15) / 30, 5);
    expect(await moved([{ start: T0 - 7200, end: T0 }])).toBeCloseTo(awake, 5);
  });

  it('leaves the slept part out of a merged activity too', async () => {
    const activities = bindActivityStore(store.driver);
    const first = await activities.save(input(device.id, { end: T0 + 900 }), EMPTY, 1);
    const second = await activities.save(input(device.id, { start: T0 + 900 }), EMPTY, 1);
    const asleep = [{ start: T0 + 900, end: T0 + 7200 }];
    const result = await mergeActivities(store, [first.id, second.id], { tzOffsetS: 0, now: 50, ref: REST, asleep });
    if (!result.ok) throw new Error(result.problem);
    expect(result.merged.metrics.activeMinutes?.moveMlPerKg).toBeCloseTo((await moved([])) / 2, 5);
  });

  it('takes nights and naps from the days and skips impossible periods', () => {
    const period = (onset: number, offset: number, nap: boolean): DayRecord['sleep']['periods'][number] => ({ onset, offset, asleepS: offset - onset, inBedS: offset - onset, nap, source: 'detected', editId: null });
    const sleep = (periods: DayRecord['sleep']['periods']): { sleep: Pick<DayRecord['sleep'], 'periods'> } => ({ sleep: { periods } });
    expect(sleepSpans([sleep([period(T0, T0 + 25_000, false), period(T0 + 50_000, T0 + 53_000, true)]), sleep([period(T0 + 90_000, T0 + 80_000, false)])])).toEqual([
      { start: T0, end: T0 + 25_000 },
      { start: T0 + 50_000, end: T0 + 53_000 },
    ]);
  });
});

describe('activity helpers', () => {
  it('drops broken pause data when reading', () => {
    expect(parsePaused('not json')).toEqual([]);
    expect(parsePaused('[{"start":1,"end":5},{"start":"x"},{"start":9,"end":3}]')).toEqual([{ start: 1, end: 5 }]);
  });

  it('prefers band history over live heart rate and drops impossible values', () => {
    const points = heartRatePoints([row(1, 2, 300, 'history'), row(1, 1, 80, 'hrm'), row(1, 1, 70, 'history')]);
    expect(points).toEqual([
      { t: 1, hr: 70, steps: null, motionG: null },
      { t: 2, hr: null, steps: null, motionG: null },
    ]);
  });

  it('takes rest from recent nights before the activity', () => {
    const day = (start: number, rhr: number | null): DayRecord => ({ start, restingHr: { value: rhr, reason: null, coverage: null, algo: 'x' } }) as DayRecord;
    const days = [day(0, 50), day(100, 54), day(200, 70)];
    expect(loadReference(days, { maxHr: 180, birthYear: null, restingHr: null }, 150, 2026)).toEqual({ rest: 52, max: 180 });
    expect(loadReference([], { maxHr: null, birthYear: null, restingHr: null }, 150, 2026)).toEqual({ rest: 60, max: 190 });
    expect(loadReference(days, { maxHr: null, birthYear: null, restingHr: 48 }, 150, 2026).rest).toBe(48);
  });

  it('carries valid custom zone floors and drops broken ones', () => {
    const floors = [100, 120, 140, 160, 180] as const;
    expect(loadReference([], { maxHr: 190, birthYear: null, restingHr: 50, zoneFloors: floors }, 150, 2026)).toEqual({ rest: 50, max: 190, zoneFloors: floors });
    expect(loadReference([], { maxHr: 190, birthYear: null, restingHr: 50, zoneFloors: [180, 160, 140, 120, 100] }, 150, 2026)).toEqual({ rest: 50, max: 190 });
  });

  it('counts activity zones with custom floors', () => {
    const points = [90, 110, 130, 150, 170, 190].map((hr, i) => ({ t: i, hr }));
    const m = metricsFromPoints(points, { start: 0, end: 6 }, [], { rest: 50, max: 190, zoneFloors: [100, 120, 140, 160, 180] });
    expect(m.zoneSeconds).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe('activity merge', () => {
  let store: Store;
  let activities: ActivityStore;
  let device: DeviceRow;
  const REF = { rest: 60, max: 190 };
  const HOUR = 3_600;

  function point(tS: number, segment: number, lat: number): RoutePoint {
    return { tMs: tS * 1000, lat, lon: 4, altM: null, accuracyM: 5, segment };
  }

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    activities = bindActivityStore(store.driver);
    device = await store.upsertDevice({ bleId: 'AA', name: null, model: null, firmware: null, serial: null, ownerSince: null, configSnapshot: null });
  });
  afterEach(async () => {
    await store.driver.close();
  });

  it('plans one span over the sources with their pauses, the longest type and both notes', () => {
    const a = { ...input(1, { start: T0, end: T0 + 1200, note: 'first', paused: [{ start: T0 + 100, end: T0 + 200 }] }), deletedAt: null };
    const b = { ...input(1, { type: 'cycling', start: T0 + 1800, end: T0 + 4800, note: 'second' }), deletedAt: null };
    const plan = planMerge([b, a], 0);
    expect(plan).toEqual({
      ok: true,
      input: {
        deviceId: 1,
        source: 'manual',
        detectedStart: null,
        type: 'cycling',
        start: T0,
        end: T0 + 4800,
        paused: [
          { start: T0 + 100, end: T0 + 200 },
          { start: T0 + 1200, end: T0 + 1800 },
        ],
        note: 'first\nsecond',
      },
    });
    expect(planMerge([b, a], 0, 'running')).toMatchObject({ ok: true, input: { type: 'running' } });
    expect(planMerge([b, a], 0, ' ')).toMatchObject({ ok: true, input: { type: 'cycling' } });
    expect(planMerge([{ ...a, source: 'live' }, { ...b, source: 'live' }], 0)).toMatchObject({ ok: true, input: { source: 'live' } });
  });

  it('counts only the time no source covers as the gap between them', () => {
    expect(mergeGaps([{ start: 50, end: 60 }, { start: 0, end: 10 }, { start: 5, end: 30 }])).toEqual([{ start: 30, end: 50 }]);
    expect(mergeGaps([{ start: 0, end: 10 }, { start: 10, end: 20 }])).toEqual([]);
    expect(mergeGaps([])).toEqual([]);
  });

  it('refuses fewer than two, deleted, other-device, far apart and too long sources', () => {
    const a = { ...input(1), deletedAt: null };
    expect(planMerge([a], 0)).toEqual({ ok: false, problem: 'too-few' });
    expect(planMerge([a, { ...a, deletedAt: 5 }], 0)).toEqual({ ok: false, problem: 'deleted' });
    expect(planMerge([a, { ...a, deviceId: 2 }], 0)).toEqual({ ok: false, problem: 'other-device' });
    expect(planMerge([a, { ...a, start: T0 + 50 * HOUR, end: T0 + 51 * HOUR }], 0)).toEqual({ ok: false, problem: 'days-apart' });
    expect(planMerge([a, { ...a, start: T0 + 23 * HOUR, end: T0 + 25 * HOUR }], 0)).toEqual({ ok: false, problem: 'too-long' });
    const midnight = Math.ceil(T0 / 86_400) * 86_400;
    expect(planMerge([{ ...a, start: midnight - HOUR, end: midnight - HOUR / 2 }, { ...a, start: midnight + HOUR, end: midnight + 2 * HOUR }], 0)).toMatchObject({ ok: true });
  });

  it('merges routes in time order with a new segment for each source', () => {
    const first = [point(T0, 0, 1), point(T0 + 10, 1, 2)];
    const second = [point(T0 + 5, 0, 3), point(T0 + 20, 0, 4)];
    expect(mergeRoutes([first, second])?.map((p) => [p.lat, p.segment])).toEqual([
      [1, 0],
      [3, 1],
      [2, 2],
      [4, 3],
    ]);
    expect(mergeRoutes([[point(T0, 0, 1)], [point(T0 + 60, 0, 2)]])?.map((p) => p.segment)).toEqual([0, 1]);
    expect(mergeRoutes([])).toEqual([]);
    const many = Array.from({ length: ROUTE_MAX_POINTS }, (_, i) => point(T0 + i, 0, 1));
    expect(mergeRoutes([many, [point(T0, 0, 1)]])).toBeNull();
  });

  it('supersedes the originals, recalculates the stats over the span and unmerges back', async () => {
    const samples: SampleRow[] = [];
    for (let t = T0; t < T0 + 3600; t++) samples.push(row(device.id, t, 140));
    await store.insertSamples(samples);
    const a = await activities.save(input(device.id, { start: T0, end: T0 + 1200 }), EMPTY, 1);
    const b = await activities.save(input(device.id, { start: T0 + 2400, end: T0 + 3600 }), EMPTY, 1);
    await saveRoute(store.driver, a.id, [point(T0, 0, 1), point(T0 + 60, 0, 2)]);
    await saveRoute(store.driver, b.id, [point(T0 + 2400, 0, 3)]);

    const result = await mergeActivities(store, [b.id, a.id], { tzOffsetS: 0, now: 50, ref: REF, asleep: [] });
    if (!result.ok) throw new Error(result.problem);
    expect(result.merged).toMatchObject({ start: T0, end: T0 + 3600, source: 'manual', deletedAt: null });
    expect(result.merged.paused).toEqual([{ start: T0 + 1200, end: T0 + 2400 }]);
    expect(result.merged.metrics.hrSeconds).toBe(2400);
    expect(result.merged.metrics.load).toBeGreaterThan(0);
    expect(result.superseded.sort()).toEqual([a.id, b.id].sort());
    expect((await listRoute(store.driver, result.merged.id)).map((p) => p.segment)).toEqual([0, 0, 1]);
    expect(await activities.get(a.id)).toMatchObject({ deletedAt: 50, mergedInto: result.merged.id });
    expect((await mergedFrom(store.driver, result.merged.id)).map((r) => r.id)).toEqual([a.id, b.id]);
    expect(await activities.purgeDeleted(device.id)).toBe(0);
    expect(await mergeActivities(store, [a.id, result.merged.id], { tzOffsetS: 0, now: 51, ref: REF, asleep: [] })).toEqual({ ok: false, problem: 'deleted' });

    expect(await unmergeActivity(store, result.merged.id, 60)).toEqual([a.id, b.id]);
    expect(await activities.get(result.merged.id)).toBeNull();
    expect(await listRoute(store.driver, result.merged.id)).toEqual([]);
    const restored = await activities.get(a.id);
    expect(restored).toMatchObject({ deletedAt: null, updatedAt: 60 });
    expect(restored).not.toHaveProperty('mergedInto');
    expect(await listRoute(store.driver, a.id)).toHaveLength(2);
    expect(await unmergeActivity(store, result.merged.id, 61)).toBeNull();
  });

  it('stores detected workouts only for the merge and removes them again on unmerge', async () => {
    const own = await activities.save(input(device.id, { start: T0, end: T0 + 1200 }), EMPTY, 1);
    const detected = input(device.id, { source: 'auto', detectedStart: T0 + 1500, type: 'other', start: T0 + 1500, end: T0 + 2400 });
    const result = await mergeActivities(store, [own.id], { tzOffsetS: 0, now: 50, ref: REF, asleep: [], detected: [detected] });
    if (!result.ok) throw new Error(result.problem);
    const stored = await activities.findDetected(device.id, T0 + 1500);
    expect(stored).toMatchObject({ deletedAt: 50, mergedInto: result.merged.id });
    expect(await unmergeActivity(store, result.merged.id, 60)).toEqual([own.id]);
    expect(await activities.findDetected(device.id, T0 + 1500)).toBeNull();
    expect(await activities.get(own.id)).toMatchObject({ deletedAt: null });
  });

  it('keeps nothing half done when a merge fails and refuses missing ids', async () => {
    const a = await activities.save(input(device.id), EMPTY, 1);
    expect(await mergeActivities(store, [a.id, 999], { tzOffsetS: 0, now: 50, ref: REF, asleep: [] })).toEqual({ ok: false, problem: 'missing' });
    expect(await mergeActivities(store, [a.id, a.id], { tzOffsetS: 0, now: 50, ref: REF, asleep: [] })).toEqual({ ok: false, problem: 'too-few' });
    expect(await activities.list(device.id)).toHaveLength(1);
  });

  it('purges every level of a nested merge once the top merged activity is deleted', async () => {
    const a = await activities.save(input(device.id, { start: T0, end: T0 + 600 }), EMPTY, 1);
    const b = await activities.save(input(device.id, { start: T0 + 900, end: T0 + 1500 }), EMPTY, 1);
    const c = await activities.save(input(device.id, { start: T0 + 1800, end: T0 + 2400 }), EMPTY, 1);
    const inner = await mergeActivities(store, [a.id, b.id], { tzOffsetS: 0, now: 50, ref: REF, asleep: [] });
    if (!inner.ok) throw new Error(inner.problem);
    const outer = await mergeActivities(store, [inner.merged.id, c.id], { tzOffsetS: 0, now: 60, ref: REF, asleep: [] });
    if (!outer.ok) throw new Error(outer.problem);
    await activities.setDeleted(outer.merged.id, 70, 70);
    expect(await activities.purgeDeleted(device.id)).toBe(5);
    expect(await activities.list(device.id)).toEqual([]);
  });

  it('purges the originals of a deleted merged activity but keeps a detected one as an override', async () => {
    const own = await activities.save(input(device.id, { start: T0, end: T0 + 1200 }), EMPTY, 1);
    const auto = await activities.save(input(device.id, { source: 'auto', detectedStart: T0 + 1500, start: T0 + 1500, end: T0 + 2400 }), EMPTY, 1);
    const result = await mergeActivities(store, [own.id, auto.id], { tzOffsetS: 0, now: 50, ref: REF, asleep: [] });
    if (!result.ok) throw new Error(result.problem);
    await activities.setDeleted(result.merged.id, 70, 70);
    expect(await activities.purgeDeleted(device.id)).toBe(2);
    expect(await activities.get(own.id)).toBeNull();
    const kept = await activities.get(auto.id);
    expect(kept).toMatchObject({ deletedAt: 50 });
    expect(kept).not.toHaveProperty('mergedInto');
  });
});

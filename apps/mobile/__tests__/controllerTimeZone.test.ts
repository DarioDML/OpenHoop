import { DAY_RECORD_VERSION, DAY_RECORD_VERSION_KEY, openStore, parseTzTimeline, tzTimelineKey, type DayRecord, type recomputeDays, type SampleRow, type Store } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { AppState, type AppStateStatus } from 'react-native';

import { AppController } from '@/data/controller';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

jest.mock('react-native-ble-manager', () => ({ __esModule: true, default: {}, BleScanMode: {}, BleState: {}, ConnectionPriority: {} }));

let mockOffsetS = 0;
jest.mock('@/lib/dates', () => ({ ...jest.requireActual<object>('@/lib/dates'), deviceTzOffsetS: () => mockOffsetS }));

const mockSeen: { step: string; timeline: string | null }[] = [];
jest.mock('@openhoop/core', () => {
  const actual = jest.requireActual<{
    rebuildStaleSamples: (store: Store, ...rest: unknown[]) => Promise<number[]>;
    recomputeStaleDays: (store: Store, ...rest: unknown[]) => Promise<number[]>;
    recomputeDays: (store: Store, ...rest: unknown[]) => Promise<DayRecord[]>;
  }>('@openhoop/core');
  const seen = async (step: string, store: Store): Promise<void> => {
    mockSeen.push({ step, timeline: await store.getSetting('tz.timeline.1') });
  };
  return {
    ...actual,
    rebuildStaleSamples: async (store: Store, ...rest: unknown[]) => {
      await seen('rebuild', store);
      return actual.rebuildStaleSamples(store, ...rest);
    },
    recomputeStaleDays: async (store: Store, ...rest: unknown[]) => {
      await seen('stale', store);
      return actual.recomputeStaleDays(store, ...rest);
    },
    recomputeDays: async (store: Store, ...rest: unknown[]) => {
      await seen('days', store);
      return actual.recomputeDays(store, ...rest);
    },
  };
});

const mockOpenAppStore = jest.fn<Promise<unknown>, []>();
jest.mock('@/data/appStore', () => ({
  openAppStore: () => mockOpenAppStore(),
  keptFiles: () => [],
  keptShelf: () => ({ names: () => [], bytes: () => 0, remove: () => undefined, take: async () => undefined }),
}));

const HOUR_S = 3_600;
const HOME = HOUR_S;
const AWAY = -8 * HOUR_S;
const PROFILE = { maxHr: null, birthYear: null, restingHr: null };
const core = jest.requireActual<{ recomputeDays: typeof recomputeDays }>('@openhoop/core');

function night(deviceId: number, day: number, offsetS: number): SampleRow[] {
  const start = Date.UTC(2026, 2, 1 + day) / 1000 - offsetS - HOUR_S;
  return Array.from({ length: 9 * HOUR_S }, (_, i) => ({
    deviceId,
    t: start + i,
    source: 'history' as const,
    hr: i < 8 * HOUR_S ? 52 : 80,
    rr: [],
    steps: null,
    skinTempC: 33.4,
    spo2Raw: null,
    state: i < 8 * HOUR_S ? ('SLEEP' as const) : ('WAKE' as const),
    motionG: i < 8 * HOUR_S ? 0.01 : 0.2,
    chunkId: null,
  }));
}

const allDays = (store: Store, deviceId: number): Promise<DayRecord[]> => store.listDays(deviceId, '0000-01-01', '9999-12-31');
const nightsOf = (days: readonly DayRecord[]): string[] => days.filter((d) => d.sleep.periods.some((p) => !p.nap)).map((d) => d.day);

async function phoneStore(): Promise<Store> {
  const driver = openNodeDriver(':memory:');
  const store = await openStore(driver);
  mockOpenAppStore.mockResolvedValue({ store, driver, databaseName: 'test.db', key: new Uint8Array(32), restoreUndone: false });
  await store.setSetting('ui.dataSource', 'band');
  return store;
}

async function band(store: Store, bleId: string): Promise<number> {
  return (await store.upsertDevice({ bleId, name: 'Band', model: '5.0', firmware: null, serial: null, ownerSince: null, configSnapshot: null })).id;
}

async function until(done: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 1_200; i++) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('waited too long');
}

const realSetInterval = global.setInterval;
const timers: ReturnType<typeof setInterval>[] = [];
let onAppState: ((state: AppStateStatus) => void)[] = [];

beforeEach(() => {
  mockSeen.length = 0;
  mockOffsetS = HOME;
  onAppState = [];
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'));
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    onAppState.push(listener);
    return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
  });
  jest.spyOn(global, 'setInterval').mockImplementation(((run: () => void, ms?: number) => {
    const timer = realSetInterval(run, ms);
    timers.push(timer);
    return timer;
  }) as typeof setInterval);
});

afterEach(() => {
  for (const timer of timers.splice(0)) clearInterval(timer);
  jest.restoreAllMocks();
});

describe('the first start after an update or a restored backup', () => {
  it('saves the zones of the stored days before anything is calculated, so nights abroad stay', async () => {
    const store = await phoneStore();
    const deviceId = await band(store, 'AA:BB:CC');
    const other = await band(store, 'DD:EE:FF');
    await store.setSetting('band.bleId', 'AA:BB:CC');
    for (const [days, offsetS] of [[[0, 1], HOME], [[3, 4], AWAY]] as const) {
      for (const day of days) await store.insertSamples(night(deviceId, day, offsetS));
      await core.recomputeDays(store, { deviceId, from: Date.UTC(2026, 2, 1 + (days[0] ?? 0)) / 1000 - offsetS - HOUR_S, to: Number.MAX_SAFE_INTEGER, profile: PROFILE, tzOffsetS: offsetS });
    }
    await store.insertSamples(night(other, 0, AWAY));
    await core.recomputeDays(store, { deviceId: other, from: 0, to: Number.MAX_SAFE_INTEGER, profile: PROFILE, tzOffsetS: AWAY });
    const before = await allDays(store, deviceId);
    expect(nightsOf(before)).toEqual(['2026-03-01', '2026-03-02', '2026-03-04', '2026-03-05']);
    await store.setSetting(DAY_RECORD_VERSION_KEY, String(DAY_RECORD_VERSION - 1));

    const controller = new AppController();
    await controller.start();
    await until(async () => (await store.getSetting(DAY_RECORD_VERSION_KEY)) === String(DAY_RECORD_VERSION));

    const firstAway = before.find((d) => d.tzOffsetS === AWAY);
    const timeline = parseTzTimeline(await store.getSetting(tzTimelineKey(deviceId)));
    expect(timeline).toEqual([
      { from: before[0]?.start, offsetS: HOME },
      { from: firstAway?.start, offsetS: AWAY },
      { from: expect.any(Number) as number, offsetS: HOME },
    ]);
    expect(mockSeen.map((s) => s.step)).toEqual(expect.arrayContaining(['rebuild', 'stale', 'days']));
    for (const { timeline: known } of mockSeen) expect(parseTzTimeline(known)).toEqual(timeline);
    expect(parseTzTimeline(await store.getSetting(tzTimelineKey(other)))?.map((c) => c.offsetS)).toEqual([AWAY, HOME]);
    const after = await allDays(store, deviceId);
    expect(nightsOf(after)).toEqual(nightsOf(before));
    expect(after.map((d) => d.tzOffsetS)).toEqual(before.map((d) => d.tzOffsetS));
    expect(nightsOf(await allDays(store, other))).toHaveLength(1);
  }, 180_000);
});

describe('noticing another time zone', () => {
  const offsets = async (store: Store, deviceId: number): Promise<number[] | undefined> => parseTzTimeline(await store.getSetting(tzTimelineKey(deviceId)))?.map((c) => c.offsetS);

  it('happens at the start, on coming back to the app and on a wake in the background', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 5, 1));
    const store = await phoneStore();
    const deviceId = await band(store, 'AA:BB:CC');
    const controller = new AppController();
    await controller.start();
    expect(await offsets(store, deviceId)).toEqual([HOME]);

    jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 5, 2));
    mockOffsetS = AWAY;
    for (const listener of onAppState) listener('active');
    await until(async () => (await offsets(store, deviceId))?.length === 2);

    jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 5, 3));
    mockOffsetS = 9 * HOUR_S;
    await controller.backgroundSync();
    expect(await offsets(store, deviceId)).toEqual([HOME, AWAY, 9 * HOUR_S]);
  }, 60_000);

  it('writes nothing on a new phone without a band', async () => {
    const store = await phoneStore();
    await new AppController().start();
    expect(await store.driver.all("SELECT key FROM settings WHERE key LIKE 'tz.%'")).toEqual([]);
  }, 60_000);
});

import { DAY_RECORD_VERSION, DAY_RECORD_VERSION_KEY, SAMPLE_CSV_HEADER, loadOwedRecompute, markRecomputeOwed, openStore, type recomputeDays, type DayRecord, type SampleRow, type Store } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import type { SimBand as SimBandType, SimOptions } from '@openhoop/sim';

import { AppController } from '@/data/controller';
import { deviceTzOffsetS } from '@/lib/dates';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

jest.mock('react-native-ble-manager', () => ({ __esModule: true, default: {}, BleScanMode: {}, BleState: {}, ConnectionPriority: {} }));

const mockBands: SimBandType[] = [];
jest.mock('@openhoop/sim', () => {
  const actual = jest.requireActual<{ SimBand: typeof SimBandType }>('@openhoop/sim');
  return {
    ...actual,
    SimBand: class extends actual.SimBand {
      constructor(options: SimOptions) {
        super({ ...options, historyDays: 5 });
        mockBands.push(this);
      }
    },
  };
});

let mockCalculations = 0;
let mockFailCalculation = false;
jest.mock('@openhoop/core', () => {
  const actual = jest.requireActual<{ recomputeDays: (...args: unknown[]) => Promise<DayRecord[]> }>('@openhoop/core');
  return {
    ...actual,
    recomputeDays: (...args: unknown[]) => {
      mockCalculations += 1;
      return mockFailCalculation ? Promise.reject(new Error('the app was closed')) : actual.recomputeDays(...args);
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
const DAY_S = 24 * HOUR_S;
const BLE_ID = 'AA:BB:CC';
const core = jest.requireActual<{ recomputeDays: typeof recomputeDays }>('@openhoop/core');

function night(deviceId: number, day: number): SampleRow[] {
  const midnight = Date.UTC(2026, 2, 1 + day) / 1000;
  const start = midnight - deviceTzOffsetS(new Date()) - HOUR_S;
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

async function newStore(): Promise<Store> {
  const driver = openNodeDriver(':memory:');
  const store = await openStore(driver);
  mockOpenAppStore.mockResolvedValue({ store, driver, databaseName: 'test.db', key: new Uint8Array(32), restoreUndone: false });
  return store;
}

async function storeWithNights(count: number): Promise<{ store: Store; deviceId: number }> {
  const store = await newStore();
  await store.setSetting('ui.dataSource', 'band');
  await store.setSetting('band.bleId', BLE_ID);
  const { id: deviceId } = await store.upsertDevice({ bleId: BLE_ID, name: 'Band', model: '5.0', firmware: null, serial: null, ownerSince: null, configSnapshot: null });
  for (let day = 0; day < count; day++) await store.insertSamples(night(deviceId, day));
  return { store, deviceId };
}

async function until(done: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 1_200; i++) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('waited too long');
}

const settled = async (store: Store, deviceId: number): Promise<void> => until(async () => (await loadOwedRecompute(store, deviceId)) === null);
const upToDate = (store: Store): Promise<void> => until(async () => (await store.getSetting(DAY_RECORD_VERSION_KEY)) === String(DAY_RECORD_VERSION));
const realSetInterval = global.setInterval;
const timers: ReturnType<typeof setInterval>[] = [];

beforeEach(() => {
  mockBands.length = 0;
  mockCalculations = 0;
  mockFailCalculation = false;
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'));
  jest.spyOn(global, 'setInterval').mockImplementation(((run: () => void, ms?: number) => {
    const timer = realSetInterval(run, ms);
    timers.push(timer);
    return timer;
  }) as typeof setInterval);
});

afterEach(async () => {
  for (const timer of timers.splice(0)) clearInterval(timer);
  for (const band of mockBands) await band.disconnect();
  jest.restoreAllMocks();
});

it('calculates every day after a long sync that was cut off, also the days further back than one sync looks', async () => {
  const store = await newStore();
  const controller = new AppController();
  await controller.start();
  await controller.getAppData().bandActions.readName?.();
  const deviceId = (await store.listDevices())[0]?.id;
  if (deviceId === undefined) throw new Error('no demo band');
  const old = Math.floor(Date.now() / 1000) - 12 * DAY_S;
  await store.insertSamples(night(deviceId, 0).map((row, i) => ({ ...row, t: old + i })));
  await core.recomputeDays(store, {
    deviceId,
    from: 0,
    to: Number.MAX_SAFE_INTEGER,
    profile: { maxHr: null, birthYear: null, restingHr: null },
    tzOffsetS: deviceTzOffsetS(new Date()),
  });

  const commit = store.commitHistory.bind(store);
  let batches = 0;
  const writes = jest.spyOn(store, 'commitHistory').mockImplementation((...args) => {
    batches += 1;
    return batches === 17 ? Promise.reject(new Error('the write failed')) : commit(...args);
  });
  await controller.sync().catch(() => undefined);
  expect(batches).toBe(17);
  writes.mockRestore();
  await controller.sync();
  await controller.sync();

  const withSamples = await store.driver.all<{ t: number }>('SELECT MIN(t) AS t FROM samples_1hz WHERE device_id = ? GROUP BY t / 21600', [deviceId]);
  const days = await allDays(store, deviceId);
  expect(withSamples.length).toBeGreaterThan(20);
  for (const { t } of withSamples) expect(days.some((d) => t >= d.start && t < d.end)).toBe(true);
  expect(await loadOwedRecompute(store, deviceId)).toBeNull();
}, 300_000);

it('finishes at the next start what was left to calculate', async () => {
  const { store, deviceId } = await storeWithNights(3);
  await new AppController().start();
  await upToDate(store);
  await store.driver.run('DELETE FROM daily_metrics WHERE device_id = ?', [deviceId]);
  await markRecomputeOwed(store, deviceId, 0);
  await new AppController().start();
  await settled(store, deviceId);
  expect(await allDays(store, deviceId)).toHaveLength(3);
}, 120_000);

it('still owes every day when the calculation after a profile change is cut off', async () => {
  const { store, deviceId } = await storeWithNights(2);
  const controller = new AppController();
  await controller.start();
  await upToDate(store);
  await settled(store, deviceId);
  const calculated = mockCalculations;
  mockFailCalculation = true;
  await controller.updateProfile({ maxHeartRate: 201 });
  await until(() => Promise.resolve(mockCalculations > calculated));
  expect((await loadOwedRecompute(store, deviceId))?.from).toBe(0);
  mockFailCalculation = false;
  await new AppController().start();
  await settled(store, deviceId);
}, 120_000);

it('calculates nothing when only the note or the kind of an activity changes, but does for a new end time', async () => {
  const { store, deviceId } = await storeWithNights(2);
  const controller = new AppController();
  await controller.start();
  await upToDate(store);
  await settled(store, deviceId);
  const start = Date.UTC(2026, 2, 1, 12) / 1000;
  const draft = { source: 'manual', detectedStart: null, type: 'run', start, end: start + HOUR_S, paused: [], note: null } as const;
  const id = await controller.saveActivity({ ...draft, paused: [] });
  if (id === null) throw new Error('not saved');
  const calculated = mockCalculations;

  expect(await controller.saveActivity({ ...draft, paused: [], type: 'walk', note: 'Along the river' }, id)).toBe(id);
  expect(mockCalculations).toBe(calculated);
  expect(controller.getAppData().activities.find((a) => a.id === id)).toMatchObject({ type: 'walk', note: 'Along the river' });

  await controller.saveActivity({ ...draft, paused: [], end: start + 2 * HOUR_S }, id);
  expect(mockCalculations).toBeGreaterThan(calculated);
}, 120_000);

it('calculates imported readings later when a second file fails before the calculation', async () => {
  const { store, deviceId } = await storeWithNights(1);
  const ownerSince = Date.UTC(2026, 1, 1) / 1000;
  await store.driver.run('UPDATE devices SET owner_since = ? WHERE id = ?', [ownerSince, deviceId]);
  const newest = night(deviceId, 0).at(-1)?.t ?? 0;
  await store.commitHistory([], { events: [], console: [], syncState: { deviceId, lastEndToken: null, lastSyncAt: 1, newestSampleT: newest, readPage: null, writePage: null, trimPage: null, totalPages: null } });
  const controller = new AppController();
  await controller.start();
  await upToDate(store);
  await settled(store, deviceId);
  const before = (await allDays(store, deviceId)).length;

  const first = ownerSince + 5 * DAY_S;
  const text = [SAMPLE_CSV_HEADER, ...Array.from({ length: 600 }, (_, i) => `${first + i},61,,,33.4,0.05,STILL`)].join('\n');
  const broken = { name: 'broken.csv', get text(): string { throw new Error('the file is gone'); } };
  expect(await controller.importSampleFiles([{ name: 'gap.csv', text }, broken])).toBeNull();
  expect((await loadOwedRecompute(store, deviceId))?.from).toBe(first - 2 * DAY_S);

  await new AppController().start();
  await settled(store, deviceId);
  const days = await allDays(store, deviceId);
  expect(days).toHaveLength(before + 1);
  expect(days.some((d) => first >= d.start && first < d.end)).toBe(true);
}, 120_000);

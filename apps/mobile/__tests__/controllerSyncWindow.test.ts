import { loadOwedRecompute, markRecomputeOwed, openStore, type DayRecord, type RecomputeOptions, type Store } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import type { SimBand as SimBandType, SimOptions } from '@openhoop/sim';

import { AppController } from '@/data/controller';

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

const mockRuns: { asked: RecomputeOptions; days: number }[] = [];
jest.mock('@openhoop/core', () => {
  const actual = jest.requireActual<{ recomputeDays: (store: Store, opts: RecomputeOptions, ...rest: unknown[]) => Promise<DayRecord[]> }>('@openhoop/core');
  return {
    ...actual,
    recomputeDays: async (store: Store, opts: RecomputeOptions, ...rest: unknown[]) => {
      const days = await actual.recomputeDays(store, opts, ...rest);
      mockRuns.push({ asked: opts, days: days.length });
      return days;
    },
  };
});

const mockOpenAppStore = jest.fn<Promise<unknown>, []>();
jest.mock('@/data/appStore', () => ({
  openAppStore: () => mockOpenAppStore(),
  keptFiles: () => [],
  keptShelf: () => ({ names: () => [], bytes: () => 0, remove: () => undefined, take: async () => undefined }),
}));

const DAY_S = 86_400;
const realSetInterval = global.setInterval;
const timers: ReturnType<typeof setInterval>[] = [];

beforeEach(() => {
  mockBands.length = 0;
  mockRuns.length = 0;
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

it('tells the calculation from where readings are new, unless older days are still owed', async () => {
  const driver = openNodeDriver(':memory:');
  const store = await openStore(driver);
  mockOpenAppStore.mockResolvedValue({ store, driver, databaseName: 'test.db', key: new Uint8Array(32), restoreUndone: false });
  const controller = new AppController();
  await controller.start();
  await controller.sync();
  const deviceId = (await store.listDevices())[0]?.id;
  if (deviceId === undefined) throw new Error('no demo band');
  const newest = async (): Promise<number> => (await store.getSyncState(deviceId))?.newestSampleT ?? 0;

  const first = await newest();
  mockRuns.length = 0;
  await controller.sync();
  expect(mockRuns.map((run) => run.asked)).toMatchObject([{ from: first - 2 * DAY_S, newFrom: first }]);
  expect(mockRuns[0]?.days).toBeLessThanOrEqual(2);
  const days = JSON.stringify(await store.listDays(deviceId, '0000-01-01', '9999-12-31'));

  const second = await newest();
  await markRecomputeOwed(store, deviceId, second - 3 * DAY_S);
  mockRuns.length = 0;
  await controller.sync();
  expect(mockRuns).toHaveLength(1);
  expect(mockRuns[0]?.asked.from).toBe(second - 3 * DAY_S);
  expect(mockRuns[0]?.asked.newFrom).toBeUndefined();
  expect(mockRuns[0]?.days).toBeGreaterThan(2);
  expect(await loadOwedRecompute(store, deviceId)).toBeNull();
  if ((await newest()) === second) expect(JSON.stringify(await store.listDays(deviceId, '0000-01-01', '9999-12-31'))).toBe(days);
}, 300_000);

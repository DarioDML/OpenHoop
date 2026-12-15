import { openStore } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { AppState, type AppStateStatus } from 'react-native';

import { PAIR_AGAIN_KEY } from '@/data/backup/bandIdentity';
import { BACKGROUND_INTERVAL_MIN } from '@/data/backgroundSync/policy';
import { AppController } from '@/data/controller';
import { SETTING_KEYS } from '@/data/settingsCodec';
import type { BackgroundScheduler } from '@/lib/backgroundSyncNative';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

jest.mock('react-native-ble-manager', () => ({ __esModule: true, default: {}, BleScanMode: {}, BleState: {}, ConnectionPriority: {} }));

const mockOpenAppStore = jest.fn();
jest.mock('@/data/appStore', () => ({
  openAppStore: () => mockOpenAppStore() as unknown,
  keptFiles: () => [],
  keptShelf: () => ({ names: () => [], bytes: () => 0, remove: () => undefined, take: async () => undefined }),
}));

const ADDRESS = '0A9E5C1B-7D34-4C55-9C1B-5A1D00000001';
const INTERVAL_S = BACKGROUND_INTERVAL_MIN * 60;

interface FakeIosJobs extends BackgroundScheduler {
  plans: { atS: number; bleId: string }[];
  cancels: number;
}

function iosJobs(): FakeIosJobs {
  const jobs: FakeIosJobs = {
    plans: [],
    cancels: 0,
    available: () => true,
    schedule: () => undefined,
    planNext: (atS, bleId) => {
      jobs.plans.push({ atS, bleId });
    },
    cancel: () => {
      jobs.cancels += 1;
    },
    notBefore: () => undefined,
    lastSkip: () => null,
    unrestrictedBattery: () => null,
    openBatterySettings: () => false,
    onStop: () => () => undefined,
  };
  return jobs;
}

let appStateListeners: ((state: AppStateStatus) => void)[] = [];

async function started(pairAgain = ''): Promise<{ controller: AppController; jobs: FakeIosJobs }> {
  const driver = openNodeDriver(':memory:');
  const store = await openStore(driver);
  await store.upsertDevice({ bleId: ADDRESS, name: 'band', model: null, firmware: null, serial: null, ownerSince: 1_700_000_000, configSnapshot: null });
  await store.setSetting(SETTING_KEYS.dataSource, 'band');
  await store.setSetting(SETTING_KEYS.bandBleId, ADDRESS);
  await store.setSetting(PAIR_AGAIN_KEY, pairAgain);
  mockOpenAppStore.mockResolvedValue({ store, driver, databaseName: 'test.db', key: new Uint8Array(32), restoreUndone: false });
  const jobs = iosJobs();
  const controller = new AppController(undefined, undefined, undefined, undefined, jobs);
  await controller.start();
  return { controller, jobs };
}

function nowS(): number {
  return Math.floor(Date.now() / 1000);
}

beforeEach(() => {
  appStateListeners = [];
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'));
  jest.spyOn(global, 'setInterval').mockImplementation((() => 0) as never);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListeners.push(listener);
    return { remove: () => undefined };
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('background sync on an iPhone', () => {
  it('asks iOS to wake the app about two hours on, for the paired band', async () => {
    const before = nowS();
    const { jobs } = await started();
    const last = jobs.plans.at(-1);
    expect(last?.bleId).toBe(ADDRESS);
    expect(last?.atS).toBeGreaterThanOrEqual(before + INTERVAL_S);
    expect(last?.atS).toBeLessThanOrEqual(nowS() + INTERVAL_S);
  });

  it('asks again after a sync, also one that failed', async () => {
    const { controller, jobs } = await started();
    const count = jobs.plans.length;
    await controller.sync().catch(() => undefined);
    expect(jobs.plans.length).toBeGreaterThan(count);
  });

  it('asks again when the app goes to the background', async () => {
    const { jobs } = await started();
    const count = jobs.plans.length;
    for (const listener of appStateListeners) listener('background');
    expect(jobs.plans.length).toBeGreaterThan(count);
  });

  it('takes the request back when background sync is switched off, and asks no more', async () => {
    const { controller, jobs } = await started();
    await controller.getAppData().backgroundSyncActions.set(false);
    expect(jobs.cancels).toBeGreaterThan(0);
    const count = jobs.plans.length;
    for (const listener of appStateListeners) listener('background');
    expect(jobs.plans.length).toBe(count);
  });

  it('asks nothing for a band that has to be paired again', async () => {
    const { jobs } = await started('1');
    expect(jobs.plans).toEqual([]);
    expect(jobs.cancels).toBeGreaterThan(0);
  });

  it('logs a run the safety net started as its own', async () => {
    const { controller } = await started('1');
    await controller.backgroundSync('refresh');
    expect(controller.getAppData().backgroundSync.log.at(-1)).toMatchObject({ trigger: 'refresh', result: 'skipped', reason: 'pair-again' });
  });
});

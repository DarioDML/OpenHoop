import { openStore } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import type { SimBand as SimBandType, SimOptions } from '@openhoop/sim';

import { AppController } from '@/data/controller';
import type { HealthConnectApi } from '@/data/healthConnectApi';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

jest.mock('react-native-ble-manager', () => ({ __esModule: true, default: {}, BleScanMode: {}, BleState: {}, ConnectionPriority: {} }));

jest.mock('@openhoop/sim', () => {
  const actual = jest.requireActual<{ SimBand: typeof SimBandType }>('@openhoop/sim');
  return {
    ...actual,
    SimBand: class extends actual.SimBand {
      constructor(options: SimOptions) {
        super({ ...options, historyDays: 0.02 });
      }
    },
  };
});

const mockOpenAppStore = jest.fn<Promise<unknown>, []>();
jest.mock('@/data/appStore', () => ({
  openAppStore: () => mockOpenAppStore(),
  keptFiles: () => [],
  keptShelf: () => ({ names: () => [], bytes: () => 0, remove: () => undefined, take: async () => undefined }),
}));

const DEVICE = { bleId: 'AA:BB:CC:DD:EE:FF', name: 'Band', model: 'MG', firmware: null, serial: null, ownerSince: 1_795_000_000, configSnapshot: null } as const;

interface Held {
  api: HealthConnectApi;
  reading: Promise<void>;
  answer: (weights: unknown[]) => void;
}

function heldImport(): Held {
  let answer: Held['answer'] = () => undefined;
  let started: () => void = () => undefined;
  const reading = new Promise<void>((resolve) => (started = resolve));
  const weights = new Promise<unknown[]>((resolve) => (answer = resolve));
  const granted = new Set(['read:Weight']);
  const api: HealthConnectApi = {
    availability: async () => 'available',
    grantedPermissions: async () => granted,
    requestPermissions: async () => granted,
    insert: async (records) => records.length,
    deleteOwn: async () => undefined,
    readAll: (type) => {
      if (type !== 'Weight') return Promise.resolve([]);
      started();
      return weights;
    },
    stepsByDay: async () => [],
    openSettings: () => undefined,
    openStore: async () => undefined,
  };
  return { api, reading, answer: (rows) => answer(rows) };
}

function scaleReading(): unknown[] {
  return [{ metadata: { id: 'w1', dataOrigin: 'com.scale' }, time: new Date(Date.now() - 86_400_000).toISOString(), weight: { inKilograms: 80 } }];
}

async function started(api?: HealthConnectApi, prepare: (store: Awaited<ReturnType<typeof openStore>>) => Promise<void> = async () => undefined) {
  const driver = openNodeDriver(':memory:');
  const store = await openStore(driver);
  await prepare(store);
  mockOpenAppStore.mockResolvedValue({ store, driver, databaseName: 'test.db', key: new Uint8Array(32), restoreUndone: false });
  const controller = new AppController(undefined, api);
  await controller.start();
  const count = async (table: 'body_measurements' | 'settings' | 'devices'): Promise<number> => (await driver.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0]?.n ?? -1;
  return { controller, driver, store, count };
}

describe('deleting all data in the running app', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'));
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('waits for a running health import, so nothing is written back afterwards', async () => {
    const held = heldImport();
    const { controller, count, store } = await started(held.api);
    await controller.refreshHealthConnect();
    expect(await controller.setHealthConnectType('weight', true)).toBe(true);
    const sync = controller.syncHealthConnect();
    await held.reading;
    const wipe = controller.deleteAllData();
    setTimeout(() => held.answer(scaleReading()), 50);
    expect(await wipe).toBe(true);
    await sync;
    expect(await count('body_measurements')).toBe(0);
    expect(await store.getSetting('healthConnect.state')).toBeNull();
    expect(controller.getSnapshot().bodyMeasurements).toEqual([]);
    expect(controller.getSnapshot().healthConnect.state.import.weight).toBe(false);
  }, 30_000);

  it('deletes nothing and says so when the import does not end in time', async () => {
    const held = heldImport();
    const { controller, count } = await started(held.api);
    await controller.refreshHealthConnect();
    await controller.setHealthConnectType('weight', true);
    await controller.getAppData().saveBodyMeasurement(null, { day: '2026-12-01', weightKg: 70, bodyFatPct: null });
    const sync = controller.syncHealthConnect();
    await held.reading;
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    const wipe = controller.deleteAllData();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(await wipe).toBe(false);
    jest.useRealTimers();
    expect(controller.getSnapshot().notice?.key).toBe('error.wipeWaits');
    expect(await count('body_measurements')).toBe(1);

    held.answer(scaleReading());
    await sync;
    expect(await count('body_measurements')).toBe(2);
    expect(await controller.updateUserData({ stepsGoal: 9_000 })).toBe(true);
    expect(await controller.deleteAllData()).toBe(true);
    expect(await count('body_measurements')).toBe(0);
  }, 30_000);

  it('refuses a change that is made while the data is being deleted, and takes the next one', async () => {
    const { controller, driver, store } = await started();
    await controller.updateUserData({ stepsGoal: 9_000 });
    let during: Promise<boolean> | null = null;
    const exec = driver.exec.bind(driver);
    jest.spyOn(driver, 'exec').mockImplementation(async (sql) => {
      if (sql === 'VACUUM') during = controller.updateUserData({ weightGoalKg: 70 });
      await exec(sql);
    });
    expect(await controller.deleteAllData()).toBe(true);
    expect(await during).toBe(false);
    expect(await store.getSetting('user.data')).toBeNull();
    expect(controller.getSnapshot().userData.weightGoalKg).toBeNull();
    expect(controller.getSnapshot().notice).toBeNull();
    expect(await controller.updateUserData({ stepsGoal: 8_000 })).toBe(true);
    expect(controller.getSnapshot().userData.stepsGoal).toBe(8_000);
  }, 30_000);

  it('leaves no personal value in memory', async () => {
    const { controller } = await started(undefined, async (store) => {
      await store.upsertDevice(DEVICE);
      await store.setSetting('ecg.wrist', 'right');
    });
    expect(controller.getSnapshot().ecgWrist).toBe('right');
    expect(await controller.deleteAllData()).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({ ecgWrist: 'left', observedMaxHr: null, algoChoices: {}, vendorImportedAt: null, motion: { highRate: false, autoSets: false, bandRecording: false, sets: {} } });
  }, 30_000);
});

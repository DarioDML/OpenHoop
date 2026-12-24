import { openStore } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import type { SimBand as SimBandType, SimOptions } from '@openhoop/sim';

import { ALARM_PLAN_KEY, DEFAULT_ALARM_PLAN, serializeAlarmPlan } from '@/data/alarm';
import { AppController } from '@/data/controller';
import { hrBroadcastKey, parseHrBroadcast } from '@/data/hrBroadcast';
import { USER_DATA_KEY, defaultUserData, serializeUserData } from '@/data/userData';
import type { SmartWakeScheduler } from '@/lib/smartWakeNative';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

jest.mock('react-native-ble-manager', () => ({ __esModule: true, default: {}, BleScanMode: {}, BleState: {}, ConnectionPriority: {} }));

const mockBands: SimBandType[] = [];
const mockOptions: Partial<SimOptions> = {};

jest.mock('@openhoop/sim', () => {
  const actual = jest.requireActual<{ SimBand: typeof SimBandType }>('@openhoop/sim');
  return {
    ...actual,
    SimBand: class extends actual.SimBand {
      constructor(options: SimOptions) {
        super({ ...options, historyDays: 0.02, ...mockOptions });
        mockBands.push(this);
      }
    },
  };
});

const mockOpenAppStore = jest.fn();
jest.mock('@/data/appStore', () => ({
  openAppStore: () => mockOpenAppStore() as unknown,
  keptFiles: () => [],
  keptShelf: () => ({ names: () => [], bytes: () => 0, remove: () => undefined, take: async () => undefined }),
}));

const PHONE_WITH_ALARMS: SmartWakeScheduler = {
  available: () => true,
  schedule: () => true,
  rearm: () => undefined,
  cancel: () => undefined,
  batteryOptimised: () => false,
  openBatterySettings: () => true,
};

async function connected(): Promise<{ controller: AppController; band: SimBandType; store: Awaited<ReturnType<typeof openStore>> }> {
  const driver = openNodeDriver(':memory:');
  const store = await openStore(driver);
  mockOpenAppStore.mockResolvedValue({ store, driver, databaseName: 'test.db', key: new Uint8Array(32), restoreUndone: false });
  const controller = new AppController(undefined, undefined, undefined, PHONE_WITH_ALARMS);
  await controller.start();
  expect(await controller.getAppData().bandActions.readName?.()).toBe(true);
  const band = mockBands.at(-1);
  if (band === undefined) throw new Error('no demo band');
  return { controller, band, store };
}

const realSetInterval = global.setInterval;
const timers: ReturnType<typeof setInterval>[] = [];

beforeEach(() => {
  mockBands.length = 0;
  for (const key of Object.keys(mockOptions)) delete mockOptions[key as keyof SimOptions];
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

describe('what the app takes from the hello reply at a connection', () => {
  it('shows the state and follows a broadcast switch that was changed elsewhere', async () => {
    const { controller, band, store } = await connected();
    const device = () => controller.getSnapshot().device;
    expect(device().hello).toMatchObject({ onWrist: true, charging: false, hrBroadcast: true, sigprocVersion: '12.0.6' });
    expect(device().hrBroadcast).toMatchObject({ on: true, reported: true });

    expect(await controller.getAppData().bandActions.setHeartRateBroadcast(false)).toBe(true);
    expect(device().hrBroadcast).toEqual({ on: false, at: expect.any(Number) as number });

    await band.disconnect();
    band.hrProfileOn = true;
    band.onWrist = false;
    await controller.getAppData().bandActions.readName?.();
    expect(device().hrBroadcast).toMatchObject({ on: true, reported: true });
    expect(device().hello).toMatchObject({ onWrist: false, hrBroadcast: true });
    const row = (await store.listDevices())[0];
    expect(parseHrBroadcast(await store.getSetting(hrBroadcastKey(row?.id ?? 0)))).toMatchObject({ on: true, reported: true });
  }, 60_000);

  it('keeps an uninitialised lock apart from locked and unlocked', async () => {
    Object.assign(mockOptions, { locked: true, lockUninitialized: true, firmware: '50.43.2.0' });
    const { controller } = await connected();
    expect(controller.getSnapshot().device).toMatchObject({ lockState: 'no-data', lockDetail: { helloSupported: true, helloLocked: null, lockUninitialized: true } });
  }, 60_000);
});

describe('the band clock before a sync', () => {
  it('is measured before it is set when it had restarted', async () => {
    Object.assign(mockOptions, { clockOffsetS: 5_000 - Math.floor(Date.now() / 1000) });
    const { controller, band, store } = await connected();
    const order: string[] = [];
    const setSetting = store.setSetting.bind(store);
    jest.spyOn(store, 'setSetting').mockImplementation(async (key, value) => {
      if (key.startsWith('clock.restart.') && value !== '') order.push(`remembered with ${band.clockSets.length} clock sets`);
      await setSetting(key, value);
    });
    await controller.sync();
    expect(order[0]).toBe('remembered with 0 clock sets');
    expect(band.clockSets).toHaveLength(1);
  }, 60_000);

  it('is read again on a link that stayed open, so a corrected phone date reaches the band', async () => {
    const { controller, band } = await connected();
    await controller.sync();
    expect(band.clockSets).toHaveLength(0);
    const now = Date.now();
    const spy = jest.spyOn(Date, 'now').mockReturnValue(now - 30 * 86_400_000);
    Object.defineProperty(band, 'now', { value: () => now / 1000 });
    await controller.sync();
    spy.mockRestore();
    expect(band.clockSets.length).toBeGreaterThan(0);
  }, 60_000);
});

describe('days in the future', () => {
  it('are left out, so the app opens on the newest real day', async () => {
    const { controller, store } = await connected();
    await controller.sync();
    const deviceId = (await store.listDevices())[0]?.id ?? 0;
    const newest = controller.getSnapshot().days.at(-1);
    if (newest === undefined) throw new Error('no day');
    const ahead = 30 * 86_400;
    const day = new Date((newest.start + ahead) * 1000).toISOString().slice(0, 10);
    await store.replaceDay({ ...newest, day, start: newest.start + ahead, end: newest.end + ahead });
    await controller.sync();
    expect(await store.getDay(deviceId, day)).not.toBeNull();
    expect(controller.getSnapshot().days.at(-1)?.day).toBe(newest.day);
  }, 60_000);

  it('do not stop new days: the first sync puts the newest second right and calculates again', async () => {
    const { controller, store } = await connected();
    await controller.sync();
    const deviceId = (await store.listDevices())[0]?.id ?? 0;
    const state = await store.getSyncState(deviceId);
    if (state === null) throw new Error('no sync state');
    const nowS = Math.floor(Date.now() / 1000);
    await store.setSyncState({ ...state, newestSampleT: nowS + 30 * 86_400 });
    await store.clearDerived(deviceId);
    await controller.sync();
    expect(controller.getSnapshot().days.length).toBeGreaterThan(0);
    expect((await store.getSyncState(deviceId))?.newestSampleT ?? 0).toBeLessThanOrEqual(nowS + 120);
  }, 60_000);
});

describe('smart wake on the band', () => {
  it('asks for a sync every 5 minutes for 2 hours, in a body the band accepts', async () => {
    const { controller, band } = await connected();
    const wake = new Date(Date.now() + 60 * 60_000);
    const plan = { enabled: true, minutes: wake.getHours() * 60 + wake.getMinutes(), mode: 'window', windowMin: 30, days: [], skip: null, oneDay: null } as const;
    expect(await controller.getAppData().alarmActions.save(plan)).toBe('on-band');
    expect(band.highFreqSync).toBeNull();
    await controller.smartWakeCheck();
    expect(band.highFreqEnters).toBe(1);
    expect(band.highFreqSync).toEqual({ periodS: 300, durationS: 7200 });
  }, 60_000);
});

describe('removing old raw data after a sync', () => {
  it('sets the alarm on the band first, so a long or failing clean-up cannot cost the next alarm', async () => {
    const driver = openNodeDriver(':memory:');
    const store = await openStore(driver);
    await store.setSetting(USER_DATA_KEY, serializeUserData({ ...defaultUserData(), rawRetentionDays: 7 }));
    await store.setSetting(ALARM_PLAN_KEY, serializeAlarmPlan({ ...DEFAULT_ALARM_PLAN, enabled: true }));
    const all = driver.all.bind(driver);
    const alarmsAtCleanUp: number[] = [];
    jest.spyOn(store.driver, 'all').mockImplementation(async (sql, params) => {
      if (/SELECT( DISTINCT)? chunk_id.* FROM samples_1hz/.test(sql)) {
        const band = mockBands.at(-1);
        if (band !== undefined) alarmsAtCleanUp.push(band.alarms.size);
        throw new Error('stopped during the clean-up');
      }
      return all(sql, params);
    });
    mockOpenAppStore.mockResolvedValue({ store, driver, databaseName: 'test.db', key: new Uint8Array(32), restoreUndone: false });
    const controller = new AppController(undefined, undefined, undefined, PHONE_WITH_ALARMS);
    await controller.start();
    await controller.sync();
    expect(alarmsAtCleanUp).toEqual([1]);
    expect(mockBands.at(-1)?.alarms.size).toBe(1);
  }, 60_000);
});

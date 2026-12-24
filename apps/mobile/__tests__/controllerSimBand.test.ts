import { noteSkippedHistory, openStore } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { Command } from '@openhoop/protocol';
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

describe('a part of the history that was passed over because it stayed damaged', () => {
  it('is told once after a sync', async () => {
    const { controller, store } = await connected();
    const deviceId = (await store.listDevices())[0]?.id ?? 0;
    await noteSkippedHistory(store, deviceId, Math.floor(Date.now() / 1000));
    await controller.sync();
    expect(controller.getSnapshot().notice).toMatchObject({ key: 'sync.skippedDamaged' });
    controller.clearNotice();
    await controller.sync();
    expect(controller.getSnapshot().notice).toBeNull();
    expect(await controller.getAppData().syncDiagnostics()).toMatchObject({ skippedParts: 1 });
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

async function until(done: () => boolean | Promise<boolean>, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await done())) {
    if (Date.now() > end) throw new Error('waited too long');
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  }
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('live heart rate that goes on until the wearer stops it', () => {
  const beating = (controller: AppController): boolean => controller.getSnapshot().live.active && controller.getSnapshot().live.heartRate !== null;

  async function live(): Promise<Awaited<ReturnType<typeof connected>>> {
    const started = await connected();
    await started.controller.startLive();
    await until(() => beating(started.controller));
    return started;
  }

  it('comes back after the link dropped, without a notice, and stores the new seconds', async () => {
    const { controller, band, store } = await live();
    controller.clearNotice();
    await band.disconnect();
    await until(() => !controller.getSnapshot().live.active);
    expect(controller.getSnapshot().live.waiting).toBe(true);
    const back = Math.floor(Date.now() / 1000);
    await until(() => beating(controller));
    await wait(1_500);
    await controller.stopLive();
    expect(controller.getSnapshot().notice).toBeNull();
    expect(controller.getSnapshot().live).toMatchObject({ active: false });
    expect(controller.getSnapshot().live.waiting).toBeUndefined();
    const rows = await store.samplesBetween((await store.listDevices())[0]?.id ?? 0, back, back + 60);
    expect(rows.filter((row) => row.source === 'hrm').length).toBeGreaterThan(0);
  }, 60_000);

  it('goes on after a sync', async () => {
    const { controller } = await live();
    await controller.sync();
    await until(() => beating(controller), 3_000);
    await controller.stopLive();
  }, 60_000);

  it('waits for a sync that is already running', async () => {
    const { controller } = await connected();
    const sync = controller.sync();
    await controller.startLive();
    expect(controller.getSnapshot().live).toMatchObject({ active: false, waiting: true });
    await sync;
    await until(() => beating(controller), 3_000);
    expect(controller.getSnapshot().notice).toBeNull();
    await controller.stopLive();
  }, 60_000);

  it('keeps trying a band that is out of reach and tells the wearer once', async () => {
    const { controller, band } = await connected();
    await band.disconnect();
    const connect = jest.spyOn(band, 'connect').mockRejectedValue(new Error('out of range'));
    await controller.startLive();
    expect(controller.getSnapshot().notice).not.toBeNull();
    expect(controller.getSnapshot().live.waiting).toBe(true);
    controller.clearNotice();
    await until(() => connect.mock.calls.length >= 2);
    await until(() => controller.getSnapshot().live.waiting === true);
    expect(controller.getSnapshot().notice).toBeNull();
    connect.mockRestore();
    await until(() => beating(controller));
    await controller.stopLive();
  }, 60_000);

  const endings: readonly [string, (controller: AppController) => Promise<unknown>][] = [
    ['stop', (controller) => controller.stopLive()],
    ['pairing', (controller) => controller.pair('sim-band', '2026-01-01').catch(() => undefined)],
    ['another data source', (controller) => controller.updateSettings({ dataSource: 'band' })],
    ['deleting all data', (controller) => controller.deleteAllData()],
  ];

  it.each(endings)('ends with %s, also while it waits for the band', async (_name, end) => {
    const { controller, band } = await live();
    const connect = jest.spyOn(band, 'connect').mockRejectedValue(new Error('out of range'));
    await band.disconnect();
    await until(() => controller.getSnapshot().live.waiting === true);
    await end(controller);
    connect.mockClear();
    await wait(6_000);
    expect(connect).not.toHaveBeenCalled();
    expect(controller.getSnapshot().live.waiting).toBeUndefined();
    expect(controller.getSnapshot().live.active).toBe(false);
  }, 60_000);
});

describe('the speed of the link', () => {
  it('is fast while live or history runs and slow in between', async () => {
    const { controller, band } = await connected();
    let fast: boolean | null = null;
    const during: (boolean | null)[] = [];
    Object.assign(band, {
      setTransferSpeed: async (on: boolean) => {
        fast = on;
      },
    });
    const write = band.write.bind(band);
    jest.spyOn(band, 'write').mockImplementation((service, characteristic, data) => {
      if (data[10] === Command.SEND_HISTORICAL_DATA || data[10] === Command.HISTORICAL_DATA_RESULT) during.push(fast);
      return write(service, characteristic, data);
    });

    await controller.startLive();
    expect(fast).toBe(true);
    await controller.stopLive();
    await until(() => fast === false);

    await controller.sync();
    expect(during.length).toBeGreaterThan(1);
    expect(during.every((speed) => speed === true)).toBe(true);
    await until(() => fast === false);

    expect(await controller.getAppData().bandActions.buzz('test')).toBe(true);
    expect(fast).toBe(false);
  }, 60_000);
});

import { openStore } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import type { SimBand as SimBandType, SimOptions } from '@openhoop/sim';

import { AppController } from '@/data/controller';
import { hrBroadcastKey, parseHrBroadcast } from '@/data/hrBroadcast';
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

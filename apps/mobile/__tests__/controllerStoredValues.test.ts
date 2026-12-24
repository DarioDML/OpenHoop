import { openStore } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';

import { AppController } from '@/data/controller';
import { ALARM_PLAN_KEY } from '@/data/alarm';
import { HEALTH_CONNECT_STATE_KEY } from '@/data/healthConnectState';
import { UNREADABLE_USER_DATA_KEY } from '@/data/homeLayout';
import { NOTIFICATION_STATE_KEY } from '@/data/notificationState';
import { SMART_WAKE_LOG_KEY } from '@/data/smartWakeLog';
import { UPDATE_STATE_KEY } from '@/data/updateCheck';
import { USER_DATA_KEY } from '@/data/userData';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));
jest.mock('react-native-ble-manager', () => ({ __esModule: true, default: {}, BleScanMode: {}, BleState: {}, ConnectionPriority: {} }));

const mockOpenAppStore = jest.fn<Promise<unknown>, []>();
jest.mock('@/data/appStore', () => ({
  openAppStore: () => mockOpenAppStore(),
  keptFiles: () => [],
  keptShelf: () => ({ names: () => [], bytes: () => 0, remove: () => undefined, take: async () => undefined }),
}));

const CUT_SHORT = '{"name":"Test","journal":{"2026-01-01":{"alcohol":tr';

describe('starting with damaged settings', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'));
    jest.spyOn(global, 'setInterval').mockImplementation(() => setTimeout(() => undefined, 0));
  });
  afterEach(() => jest.restoreAllMocks());

  it('starts, and keeps the unreadable user data when something is saved over it', async () => {
    const driver = openNodeDriver(':memory:');
    const store = await openStore(driver);
    for (const key of [ALARM_PLAN_KEY, HEALTH_CONNECT_STATE_KEY, NOTIFICATION_STATE_KEY, SMART_WAKE_LOG_KEY, UPDATE_STATE_KEY]) await store.setSetting(key, '{"half":');
    await store.setSetting(USER_DATA_KEY, CUT_SHORT);
    mockOpenAppStore.mockResolvedValue({ store, driver, databaseName: 'test.db', key: new Uint8Array(32), restoreUndone: false });

    const controller = new AppController();
    await controller.start();
    expect(controller.getSnapshot().ready).toBe(true);
    expect(controller.getSnapshot().storageProblem).toBeNull();

    expect(await controller.getAppData().updateUserData({ name: 'New' })).toBe(true);
    expect(controller.getSnapshot().userData.name).toBe('New');
    expect(await store.getSetting(UNREADABLE_USER_DATA_KEY)).toBe(CUT_SHORT);
  });
});

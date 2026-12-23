import { openStore } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';

import { PAIR_AGAIN_KEY } from '@/data/backup/bandIdentity';
import { AppController } from '@/data/controller';
import { defaultPhoneBuzzPrefs } from '@/data/phoneBuzz';
import { SETTING_KEYS } from '@/data/settingsCodec';
import type { PhoneBuzzNative } from '@/lib/phoneBuzzNative';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));
jest.mock('react-native-ble-manager', () => ({ __esModule: true, default: {}, BleScanMode: {}, BleState: {}, ConnectionPriority: {} }));

const mockOpenAppStore = jest.fn();
jest.mock('@/data/appStore', () => ({
  openAppStore: () => mockOpenAppStore() as unknown,
  keptFiles: () => [],
  keptShelf: () => ({ names: () => [], bytes: () => 0, remove: () => undefined, take: async () => undefined }),
}));

const ADDRESS = '02:00:00:00:00:01';

function fakeNative() {
  const configured: string[] = [];
  let cleared = 0;
  const native: PhoneBuzzNative = {
    available: () => true,
    configure: (json) => {
      configured.push(json);
      return true;
    },
    clear: () => {
      cleared += 1;
    },
    setHeld: () => undefined,
    sendRules: () => undefined,
    apps: async () => [],
    test: async () => 'played',
  };
  return { native, configured, cleared: () => cleared };
}

async function started(pairAgain: string): Promise<{ controller: AppController; fake: ReturnType<typeof fakeNative> }> {
  const driver = openNodeDriver(':memory:');
  const store = await openStore(driver);
  await store.upsertDevice({ bleId: ADDRESS, name: 'band', model: null, firmware: null, serial: null, ownerSince: 1_700_000_000, configSnapshot: null });
  await store.setSetting(SETTING_KEYS.dataSource, 'band');
  await store.setSetting(SETTING_KEYS.bandBleId, ADDRESS);
  await store.setSetting(PAIR_AGAIN_KEY, pairAgain);
  mockOpenAppStore.mockResolvedValue({ store, driver, databaseName: 'test.db', key: new Uint8Array(32), restoreUndone: false });
  const fake = fakeNative();
  const controller = new AppController(undefined, undefined, undefined, undefined, undefined, fake.native);
  await controller.start();
  return { controller, fake };
}

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'));
  jest.spyOn(global, 'setInterval').mockImplementation((() => 0) as never);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the band that phone buzzes go to', () => {
  it('is handed to Android when phone buzzes are switched on', async () => {
    const { controller, fake } = await started('');
    expect(fake.configured).toEqual([]);
    await controller.getAppData().updateUserData({ phoneBuzz: { ...defaultPhoneBuzzPrefs(), on: true } });
    expect(fake.configured).toHaveLength(1);
    expect(JSON.parse(fake.configured[0] ?? '{}')).toMatchObject({ address: ADDRESS });
  });

  it('keeps a choice that is still being saved when the add-on is removed', async () => {
    const { controller } = await started('');
    const app = controller.getAppData();
    const on = { ...defaultPhoneBuzzPrefs(), on: true };
    await app.updateUserData({ phoneBuzz: on });
    const choice = app.updateUserData({ phoneBuzz: { ...on, calls: false } });
    const removal = app.reviseUserData((current) => ({ phoneBuzz: { ...current.phoneBuzz, on: false } }));
    expect(await Promise.all([choice, removal])).toEqual([true, true]);
    expect(controller.getAppData().userData.phoneBuzz).toEqual({ ...on, calls: false, on: false });
  });

  it('is never one that was unpaired', async () => {
    const { controller, fake } = await started('1');
    const before = fake.cleared();
    await controller.getAppData().updateUserData({ phoneBuzz: { ...defaultPhoneBuzzPrefs(), on: true } });
    expect(fake.configured).toEqual([]);
    expect(fake.cleared()).toBe(before + 1);
  });
});

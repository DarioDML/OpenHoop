import { openStore } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import type { SimBand as SimBandType, SimOptions } from '@openhoop/sim';

import { AppController } from '@/data/controller';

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

const mockOpenAppStore = jest.fn();
jest.mock('@/data/appStore', () => ({
  openAppStore: () => mockOpenAppStore() as unknown,
  keptFiles: () => [],
  keptShelf: () => ({ names: () => [], bytes: () => 0, remove: () => undefined, take: async () => undefined }),
}));

describe('taking back a deletion in the app data', () => {
  async function started(): Promise<AppController> {
    const driver = openNodeDriver(':memory:');
    mockOpenAppStore.mockResolvedValue({ store: await openStore(driver), driver, databaseName: 'test.db', key: new Uint8Array(32), restoreUndone: false });
    const controller = new AppController();
    await controller.start();
    return controller;
  }

  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'));
  });
  afterEach(() => jest.restoreAllMocks());

  it('brings a deleted note back, but never a period after all cycle data was deleted', async () => {
    const controller = await started();
    const data = () => controller.getAppData();
    await data().saveJournalNote(null, { day: '2026-11-10', body: 'Long walk', tags: [] });
    const [note] = data().journalNotes;
    if (note === undefined) throw new Error('no note');
    expect(await data().removeJournalNote(note.id)).toBe(true);
    expect(data().journalNotes).toEqual([]);
    expect(controller.getSnapshot().undoOffer?.kind).toBe('journal_notes');
    await data().undoRemoval();
    expect(data().journalNotes).toEqual([note]);
    expect(controller.getSnapshot().undoOffer).toBeNull();

    await data().savePeriod(null, { startDay: '2026-11-10', endDay: null, flow: 2 });
    await data().removePeriod(data().cycle.periods[0]?.id ?? 0);
    expect(controller.getSnapshot().undoOffer?.kind).toBe('cycle_periods');
    await data().removeAllCycleData();
    expect(controller.getSnapshot().undoOffer).toBeNull();
    await data().undoRemoval();
    expect(data().cycle.periods).toEqual([]);
  });
});

type Listener = (event: { reason?: string }) => void;

interface MockSync {
  canScheduleExact: jest.Mock<boolean, []>;
  scheduleSync: jest.Mock<boolean, [number, string]>;
  cancelSync: jest.Mock<void, []>;
  finishSync: jest.Mock<void, []>;
  addListener: jest.Mock<{ remove: () => void }, [string, Listener]>;
  remove: jest.Mock<void, []>;
}

jest.mock('expo', () => {
  const remove = jest.fn();
  const mockSync: MockSync = {
    canScheduleExact: jest.fn(() => true),
    scheduleSync: jest.fn((_atMs: number, _bandId: string) => true),
    cancelSync: jest.fn(),
    finishSync: jest.fn(),
    addListener: jest.fn((_name: string, _listener: Listener) => ({ remove })),
    remove,
  };
  return {
    ...jest.requireActual<object>('expo'),
    mockSync,
    requireOptionalNativeModule: (name: string): MockSync | null => (name === 'SmartWake' ? mockSync : null),
  };
});

import { backgroundScheduler, onIosSyncWake } from '@/lib/backgroundSyncNative';

const { mockSync } = jest.requireMock<{ mockSync: MockSync }>('expo');
const BAND = '0A9E5C1B-7D34-4C55-9C1B-5A1D00000001';

function listenerFor(name: string): Listener {
  const call = mockSync.addListener.mock.calls.find(([event]) => event === name);
  if (call === undefined) throw new Error(`no listener for ${name}`);
  return call[1];
}

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('background sync on iOS', () => {
  it('asks iOS to wake the app at the time of the next sync', () => {
    backgroundScheduler.planNext(1_900_000_000, BAND);
    expect(mockSync.scheduleSync).toHaveBeenCalledWith(1_900_000_000_000, BAND);
  });

  it('takes the request back when it is cancelled', () => {
    backgroundScheduler.cancel();
    expect(mockSync.cancelSync).toHaveBeenCalledTimes(1);
  });

  it('is available once Bluetooth is allowed', () => {
    expect(backgroundScheduler.available()).toBe(true);
    mockSync.canScheduleExact.mockReturnValueOnce(false);
    expect(backgroundScheduler.available()).toBe(false);
  });

  it('has no battery setting, no skip of its own and no Android timing', () => {
    expect(backgroundScheduler.unrestrictedBattery()).toBeNull();
    expect(backgroundScheduler.openBatterySettings()).toBe(false);
    expect(backgroundScheduler.lastSkip()).toBeNull();
    backgroundScheduler.schedule(120);
    backgroundScheduler.notBefore(1_900_000_000);
    expect(mockSync.scheduleSync).not.toHaveBeenCalled();
  });

  it('runs a sync for a band wake and for the safety net, and always gives the phone back', async () => {
    const task = jest.fn(async (_trigger: 'background' | 'refresh') => undefined);
    onIosSyncWake(task);
    const wake = listenerFor('onSyncWake');
    wake({ reason: 'band' });
    await settle();
    expect(task).toHaveBeenLastCalledWith('background');
    wake({ reason: 'refresh' });
    await settle();
    expect(task).toHaveBeenLastCalledWith('refresh');
    expect(mockSync.finishSync).toHaveBeenCalledTimes(2);
  });

  it('gives the phone back when the sync failed', async () => {
    onIosSyncWake(async () => {
      throw new Error('band away');
    });
    listenerFor('onSyncWake')({ reason: 'band' });
    await settle();
    expect(mockSync.finishSync).toHaveBeenCalledTimes(1);
  });

  it('stops a run when iOS ends its time', () => {
    const stop = jest.fn();
    const detach = backgroundScheduler.onStop(stop);
    listenerFor('onSyncStop')({});
    expect(stop).toHaveBeenCalledTimes(1);
    detach();
    expect(mockSync.remove).toHaveBeenCalledTimes(1);
  });
});

interface MockWake {
  canScheduleExact: jest.Mock<boolean, []>;
  schedule: jest.Mock<boolean, [number, string]>;
  rearm: jest.Mock<void, []>;
  cancel: jest.Mock<void, []>;
  finish: jest.Mock<void, []>;
  addListener: jest.Mock<{ remove: () => void }, [string, () => void]>;
}

jest.mock('expo', () => {
  const mockWake: MockWake = {
    canScheduleExact: jest.fn(() => true),
    schedule: jest.fn((_atMs: number, _bandId: string) => true),
    rearm: jest.fn(),
    cancel: jest.fn(),
    finish: jest.fn(),
    addListener: jest.fn((_name: string, _listener: () => void) => ({ remove: () => undefined })),
  };
  return {
    ...jest.requireActual<object>('expo'),
    mockWake,
    requireOptionalNativeModule: (name: string): MockWake | null => (name === 'SmartWake' ? mockWake : null),
  };
});

import { onIosWake, smartWakeScheduler } from '@/lib/smartWakeNative';

const { mockWake } = jest.requireMock<{ mockWake: MockWake }>('expo');
const BAND = '0A9E5C1B-7D34-4C55-9C1B-5A1D00000001';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('smart wake on iOS', () => {
  it('asks for a connection to the band at the time of the check', () => {
    expect(smartWakeScheduler.schedule({ atS: 1_900_000_000, title: 'Smart wake', text: 'Checking', bandId: BAND })).toBe(true);
    expect(mockWake.schedule).toHaveBeenCalledWith(1_900_000_000_000, BAND);
  });

  it('schedules nothing without a band to connect to', () => {
    expect(smartWakeScheduler.schedule({ atS: 1_900_000_000, title: 'Smart wake', text: 'Checking', bandId: null })).toBe(false);
    expect(mockWake.schedule).not.toHaveBeenCalled();
  });

  it('waits for the band again after the app let go of it', () => {
    smartWakeScheduler.rearm();
    expect(mockWake.rearm).toHaveBeenCalledTimes(1);
  });

  it('gives the phone back to iOS when the check is done, also when it failed', async () => {
    const task = jest.fn(async () => undefined);
    onIosWake(task);
    const wake = mockWake.addListener.mock.calls[0]?.[1];
    if (wake === undefined) throw new Error('no listener');
    wake();
    await Promise.resolve();
    await Promise.resolve();
    expect(task).toHaveBeenCalledTimes(1);
    expect(mockWake.finish).toHaveBeenCalledTimes(1);
  });

  it('is available once Bluetooth is allowed', () => {
    expect(smartWakeScheduler.available()).toBe(true);
    mockWake.canScheduleExact.mockReturnValueOnce(false);
    expect(smartWakeScheduler.available()).toBe(false);
  });

  it('never reports battery optimisation and opens no setting', () => {
    expect(smartWakeScheduler.batteryOptimised()).toBeNull();
    expect(smartWakeScheduler.openBatterySettings()).toBe(false);
  });
});

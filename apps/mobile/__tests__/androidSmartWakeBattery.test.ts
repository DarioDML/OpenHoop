interface MockWake {
  canScheduleExact: jest.Mock<boolean, []>;
  schedule: jest.Mock<boolean, [number, string, string]>;
  cancel: jest.Mock<void, []>;
  ignoresBatteryOptimisation: jest.Mock<boolean, []>;
  openBatterySettings: jest.Mock<boolean, []>;
}

jest.mock('@/lib/platform', () => ({ isIos: () => false }));

jest.mock('expo', () => {
  const mockWake: MockWake = {
    canScheduleExact: jest.fn(() => true),
    schedule: jest.fn((_atMs: number, _title: string, _text: string) => true),
    cancel: jest.fn(),
    ignoresBatteryOptimisation: jest.fn(() => false),
    openBatterySettings: jest.fn(() => true),
  };
  return {
    ...jest.requireActual<object>('expo'),
    mockWake,
    requireOptionalNativeModule: (name: string): MockWake | null => (name === 'SmartWake' ? mockWake : null),
  };
});

import { smartWakeScheduler } from '@/lib/smartWakeNative';

const { mockWake } = jest.requireMock<{ mockWake: MockWake }>('expo');

describe('battery optimisation on Android', () => {
  it('reports optimisation when the app is not exempt', () => {
    mockWake.ignoresBatteryOptimisation.mockReturnValueOnce(false);
    expect(smartWakeScheduler.batteryOptimised()).toBe(true);
    mockWake.ignoresBatteryOptimisation.mockReturnValueOnce(true);
    expect(smartWakeScheduler.batteryOptimised()).toBe(false);
  });

  it('fails open when the native call throws', () => {
    mockWake.ignoresBatteryOptimisation.mockImplementationOnce(() => {
      throw new Error('no context');
    });
    expect(smartWakeScheduler.batteryOptimised()).toBeNull();
    mockWake.openBatterySettings.mockImplementationOnce(() => {
      throw new Error('no context');
    });
    expect(smartWakeScheduler.openBatterySettings()).toBe(false);
  });

  it('opens the system setting', () => {
    expect(smartWakeScheduler.openBatterySettings()).toBe(true);
    expect(mockWake.openBatterySettings).toHaveBeenCalled();
  });
});

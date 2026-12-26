import { PermissionsAndroid, Platform } from 'react-native';
import BleManager, { BleState } from 'react-native-ble-manager';
import { GATT, WHOOP4_SERVICE } from '@openhoop/protocol';

import { BleManagerTransport } from '@/ble/bleManagerTransport';
import { BleError } from '@/ble/errors';

type StateListener = (event: { state: BleState }) => void;

type NotifyListener = (event: { peripheral: string; characteristic: string; isNotifying: boolean; domain: string; code: number }) => void;

const mockStateListeners = new Set<StateListener>();
const mockNotifyListeners = new Set<NotifyListener>();

jest.mock('react-native-ble-manager', () => {
  const subscription = () => ({ remove: jest.fn() });
  return {
    __esModule: true,
    BleState: {
      Unknown: 'unknown',
      Resetting: 'resetting',
      Unsupported: 'unsupported',
      Unauthorized: 'unauthorized',
      On: 'on',
      Off: 'off',
      TurningOn: 'turning_on',
      TurningOff: 'turning_off',
    },
    BleScanMode: { LowLatency: 2 },
    ConnectionPriority: { balanced: 0, high: 1 },
    default: {
      start: jest.fn(() => Promise.resolve()),
      checkState: jest.fn(() => Promise.resolve('on')),
      connect: jest.fn(() => Promise.resolve()),
      retrieveServices: jest.fn(() => Promise.resolve({ services: [], characteristics: [] })),
      requestMTU: jest.fn(() => Promise.resolve(247)),
      requestConnectionPriority: jest.fn(() => Promise.resolve(true)),
      getMaximumWriteValueLengthForWithResponse: jest.fn(() => Promise.resolve(182)),
      write: jest.fn(() => Promise.resolve()),
      readRSSI: jest.fn(() => Promise.resolve(-61)),
      getBondedPeripherals: jest.fn(() => Promise.reject(new Error('not supported'))),
      createBond: jest.fn(() => Promise.reject(new Error('not supported'))),
      removeBond: jest.fn(() => Promise.resolve()),
      onDidUpdateState: jest.fn((listener: StateListener) => {
        mockStateListeners.add(listener);
        return { remove: () => mockStateListeners.delete(listener) };
      }),
      onDidUpdateValueForCharacteristic: jest.fn(subscription),
      onDisconnectPeripheral: jest.fn(subscription),
      disconnect: jest.fn(() => Promise.resolve()),
      startNotification: jest.fn(() => Promise.resolve()),
      onDidUpdateNotificationStateFor: jest.fn((listener: NotifyListener) => {
        mockNotifyListeners.add(listener);
        return { remove: () => mockNotifyListeners.delete(listener) };
      }),
    },
  };
});

const ble = jest.mocked(BleManager);

function setPlatform(os: 'ios' | 'android'): void {
  jest.replaceProperty(Platform, 'OS', os);
}

function grantAndroidPermissions(): void {
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(34);
  type Granted = Awaited<ReturnType<typeof PermissionsAndroid.requestMultiple>>;
  const allGranted = Object.fromEntries(
    Object.values(PermissionsAndroid.PERMISSIONS).map((permission) => [permission, PermissionsAndroid.RESULTS.GRANTED]),
  ) as Granted;
  jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue(allGranted);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStateListeners.clear();
  mockNotifyListeners.clear();
  setPlatform('ios');
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('BleManagerTransport on iOS', () => {
  it('leaves pairing to the system instead of calling the Android-only bond API', async () => {
    const transport = new BleManagerTransport();
    await transport.connect('peripheral-uuid');

    await expect(transport.bond()).resolves.toBe('unsupported');
    expect(ble.getBondedPeripherals).not.toHaveBeenCalled();
    expect(ble.createBond).not.toHaveBeenCalled();
  });

  it('sizes write chunks from the length iOS negotiated', async () => {
    const transport = new BleManagerTransport();
    await transport.connect('peripheral-uuid');
    await transport.write('fd4b0001', 'fd4b0002', new Uint8Array(4));

    expect(ble.requestMTU).not.toHaveBeenCalled();
    expect(ble.requestConnectionPriority).not.toHaveBeenCalled();
    expect(ble.write).toHaveBeenCalledWith('peripheral-uuid', 'fd4b0001', 'fd4b0002', [0, 0, 0, 0], 182);
  });

  it('waits for the radio to report its state after start-up', async () => {
    ble.checkState.mockResolvedValueOnce(BleState.Unknown);
    const transport = new BleManagerTransport();
    const prepared = transport.prepare();
    for (let tick = 0; tick < 20 && mockStateListeners.size === 0; tick++) await Promise.resolve();
    expect(mockStateListeners.size).toBe(1);
    for (const listener of mockStateListeners) listener({ state: BleState.On });

    await expect(prepared).resolves.toBeUndefined();
  });

  it('reports a refused Bluetooth permission as a permission failure', async () => {
    ble.checkState.mockResolvedValueOnce(BleState.Unauthorized);
    const transport = new BleManagerTransport();

    const failure = await transport.prepare().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(BleError);
    expect((failure as BleError).failure).toBe('permission');
  });

  it('gives up waiting when the radio never reports a state', async () => {
    jest.useFakeTimers();
    ble.checkState.mockResolvedValueOnce(BleState.Unknown).mockResolvedValueOnce(BleState.Off);
    const transport = new BleManagerTransport();
    const prepared = transport.prepare().catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(5000);

    const failure = await prepared;
    expect(failure).toBeInstanceOf(BleError);
    expect((failure as BleError).failure).toBe('off');
    expect(ble.checkState).toHaveBeenCalledTimes(2);
  });
});

describe('whether the band can be tried without asking for anything', () => {
  const BAND = 'AA:00:00:00:00:01';

  it('never asks for a permission on Android, it only looks', async () => {
    setPlatform('android');
    const check = jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    const request = jest.spyOn(PermissionsAndroid, 'requestMultiple');
    expect(await new BleManagerTransport().reach(BAND)).toBe('no-permission');
    expect(check).toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(ble.start).not.toHaveBeenCalled();
  });

  it('says when Bluetooth is off', async () => {
    setPlatform('android');
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    ble.checkState.mockResolvedValueOnce(BleState.Off);
    expect(await new BleManagerTransport().reach(BAND)).toBe('bluetooth-off');
  });

  it('does not connect to a band the phone has no pairing with, which would open a dialog', async () => {
    setPlatform('android');
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    ble.getBondedPeripherals.mockResolvedValueOnce([]);
    const transport = new BleManagerTransport();
    expect(await transport.reach(BAND)).toBe('not-bonded');
    ble.getBondedPeripherals.mockResolvedValueOnce([{ id: BAND, rssi: -60, advertising: {} }]);
    expect(await transport.reach(BAND)).toBeNull();
    expect(ble.connect).not.toHaveBeenCalled();
    expect(ble.createBond).not.toHaveBeenCalled();
    expect(ble.start).toHaveBeenCalledTimes(1);
  });

  it('tells a screen each check apart', async () => {
    setPlatform('android');
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    ble.getBondedPeripherals.mockResolvedValueOnce([]);
    expect(await new BleManagerTransport().checks(BAND)).toEqual({ permission: true, bluetoothOn: true, paired: false });
    ble.checkState.mockResolvedValueOnce(BleState.Off);
    expect(await new BleManagerTransport().checks(BAND)).toEqual({ permission: true, bluetoothOn: false, paired: null });
    expect(await new BleManagerTransport().checks(null)).toEqual({ permission: true, bluetoothOn: true, paired: null });
  });

  it('leaves pairing to the system on iOS', async () => {
    expect(await new BleManagerTransport().reach(BAND)).toBeNull();
    ble.checkState.mockResolvedValueOnce(BleState.Unauthorized);
    expect(await new BleManagerTransport().reach(BAND)).toBe('no-permission');
    expect(ble.getBondedPeripherals).not.toHaveBeenCalled();
  });
});

describe('BleManagerTransport connecting on iOS', () => {
  it('gives up on a band that never answers, because CoreBluetooth would wait for ever', async () => {
    jest.useFakeTimers();
    ble.connect.mockReturnValueOnce(new Promise(() => undefined));
    const transport = new BleManagerTransport();
    const connecting = transport.connect('peripheral-uuid').catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(25_000);

    const failure = await connecting;
    expect((failure as BleError).failure).toBe('connect');
    expect(ble.disconnect).toHaveBeenCalledWith('peripheral-uuid');
    await expect(transport.write('a', 'b', new Uint8Array(1))).rejects.toThrow('not connected');
  });

  it('says the pairing is gone when the band forgot this phone', async () => {
    ble.connect.mockRejectedValueOnce({ domain: 'CBErrorDomain', code: 14, message: 'Peer removed pairing information' });
    const failure = await new BleManagerTransport().connect('peripheral-uuid').catch((error: unknown) => error);
    expect((failure as BleError).failure).toBe('bond-refused');
  });
});

describe('BleManagerTransport subscribing on iOS', () => {
  const CHARACTERISTIC = 'fd4b0003-0000-1000-8000-00805f9b34fb';

  function refuse(times: number, code: number): void {
    let left = times;
    ble.startNotification.mockImplementation(() => {
      if (left > 0) {
        left -= 1;
        for (const listener of mockNotifyListeners) listener({ peripheral: 'peripheral-uuid', characteristic: CHARACTERISTIC.toUpperCase(), isNotifying: false, domain: 'CBATTErrorDomain', code });
      }
      return Promise.resolve();
    });
  }

  afterEach(() => {
    ble.startNotification.mockImplementation(() => Promise.resolve());
  });

  it('tries again while the user still has to accept the pairing dialog', async () => {
    jest.useFakeTimers();
    refuse(2, 5);
    const transport = new BleManagerTransport();
    await transport.connect('peripheral-uuid');
    const subscribed = transport.subscribe('fd4b0001', CHARACTERISTIC, () => undefined);
    await jest.advanceTimersByTimeAsync(10_000);

    await expect(subscribed).resolves.toEqual(expect.any(Function));
    expect(ble.startNotification).toHaveBeenCalledTimes(3);
  });

  it('reports a refused pairing when the dialog is never accepted', async () => {
    jest.useFakeTimers();
    refuse(1000, 15);
    const transport = new BleManagerTransport();
    await transport.connect('peripheral-uuid');
    const subscribed = transport.subscribe('fd4b0001', CHARACTERISTIC, () => undefined).catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(120_000);

    expect(((await subscribed) as BleError).failure).toBe('bond-refused');
  });

  it('fails at once on any other refusal, which the library reports only as an event', async () => {
    refuse(1, 6);
    const transport = new BleManagerTransport();
    await transport.connect('peripheral-uuid');
    const failure = await transport.subscribe('fd4b0001', CHARACTERISTIC, () => undefined).catch((error: unknown) => error);

    expect((failure as BleError).failure).toBe('connect');
    expect(ble.startNotification).toHaveBeenCalledTimes(1);
  });
});

describe('BleManagerTransport on Android', () => {
  beforeEach(() => {
    setPlatform('android');
    grantAndroidPermissions();
  });

  it('still bonds explicitly and negotiates the MTU', async () => {
    ble.getBondedPeripherals.mockResolvedValueOnce([]);
    ble.createBond.mockResolvedValueOnce(undefined);
    const transport = new BleManagerTransport();
    await transport.connect('AA:BB:CC:DD:EE:FF');
    await transport.write('fd4b0001', 'fd4b0002', new Uint8Array(1));

    await expect(transport.bond()).resolves.toBe('bonded');
    expect(ble.requestMTU).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF', 247);
    expect(ble.write).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF', 'fd4b0001', 'fd4b0002', [0], 244);
  });

  it('opens the link fast, and asks the phone only when the speed changes', async () => {
    const transport = new BleManagerTransport();
    await transport.connect('AA:BB:CC:DD:EE:FF');
    await transport.setTransferSpeed(true);
    await transport.setTransferSpeed(false);
    await transport.setTransferSpeed(false);
    await transport.setTransferSpeed(true);
    expect(ble.requestConnectionPriority.mock.calls.map(([, priority]) => priority)).toEqual([1, 0, 1]);
  });

  it('asks again for the fast link when the phone refused it', async () => {
    ble.requestConnectionPriority.mockRejectedValueOnce(new Error('refused'));
    const transport = new BleManagerTransport();
    await transport.connect('AA:BB:CC:DD:EE:FF');
    await transport.setTransferSpeed(true);
    expect(ble.requestConnectionPriority.mock.calls.map(([, priority]) => priority)).toEqual([1, 1]);
  });

  it('lets go of the band when it linked but its services could not be read', async () => {
    ble.retrieveServices.mockRejectedValueOnce(new Error('discovery failed'));
    const transport = new BleManagerTransport();
    const failure = await transport.connect('AA:BB:CC:DD:EE:FF').catch((error: unknown) => error);
    expect(failure).toMatchObject({ failure: 'connect' });
    expect(ble.disconnect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF');
  });
});

describe('a WHOOP 4.0', () => {
  it.each(['ios', 'android'] as const)('is let go before pairing on %s, with its own failure', async (os) => {
    setPlatform(os);
    if (os === 'android') grantAndroidPermissions();
    ble.retrieveServices.mockResolvedValueOnce({ id: 'AA:BB', rssi: -60, advertising: {}, services: [{ uuid: '180d' }, { uuid: WHOOP4_SERVICE.toUpperCase() }] });
    const failure = await new BleManagerTransport().connect('AA:BB').catch((error: unknown) => error);
    expect(failure).toMatchObject({ failure: 'unsupported-band' });
    expect(ble.disconnect).toHaveBeenCalledWith('AA:BB');
    expect(ble.createBond).not.toHaveBeenCalled();
    expect(ble.startNotification).not.toHaveBeenCalled();
    expect(ble.write).not.toHaveBeenCalled();
  });

  it('does not stand in the way of a 5.0 or MG', async () => {
    ble.retrieveServices.mockResolvedValueOnce({ id: 'AA:BB', rssi: -60, advertising: {}, services: [{ uuid: '180d' }, { uuid: GATT.service }] });
    await expect(new BleManagerTransport().connect('AA:BB')).resolves.toBeUndefined();
    expect(ble.disconnect).not.toHaveBeenCalled();
  });
});

describe('forgetting the band', () => {
  it('drops the pairing on Android', async () => {
    setPlatform('android');
    ble.getBondedPeripherals.mockResolvedValueOnce([{ id: 'AA:BB', rssi: -60, advertising: {} }]);
    await expect(new BleManagerTransport().forgetBond('AA:BB')).resolves.toBe('forgotten');
    expect(ble.removeBond).toHaveBeenCalledWith('AA:BB');
  });

  it('has nothing to drop when Android no longer holds the pairing', async () => {
    setPlatform('android');
    ble.getBondedPeripherals.mockResolvedValueOnce([]);
    await expect(new BleManagerTransport().forgetBond('AA:BB')).resolves.toBe('forgotten');
    expect(ble.removeBond).not.toHaveBeenCalled();
  });

  it('sends the wearer to the Bluetooth settings when Android refuses', async () => {
    setPlatform('android');
    ble.getBondedPeripherals.mockResolvedValueOnce([{ id: 'AA:BB', rssi: -60, advertising: {} }]);
    ble.removeBond.mockRejectedValueOnce(new Error('refused'));
    await expect(new BleManagerTransport().forgetBond('AA:BB')).resolves.toBe('settings');
  });

  it('leaves forgetting to the Bluetooth settings on iOS', async () => {
    await expect(new BleManagerTransport().forgetBond('uuid-1')).resolves.toBe('settings');
    expect(ble.removeBond).not.toHaveBeenCalled();
  });
});

describe('BleManagerTransport signal strength', () => {
  it('reads the signal strength of the connected band', async () => {
    const transport = new BleManagerTransport();
    await expect(transport.readRssi()).resolves.toBeNull();
    await transport.connect('peripheral-uuid');
    await expect(transport.readRssi()).resolves.toBe(-61);
    expect(ble.readRSSI).toHaveBeenCalledWith('peripheral-uuid');
  });

  it('returns null for a positive, zero or NaN reading and for a failed read', async () => {
    const transport = new BleManagerTransport();
    await transport.connect('peripheral-uuid');
    for (const value of [12, 0, Number.NaN]) {
      ble.readRSSI.mockResolvedValueOnce(value);
      await expect(transport.readRssi()).resolves.toBeNull();
    }
    ble.readRSSI.mockRejectedValueOnce(new Error('gone'));
    await expect(transport.readRssi()).resolves.toBeNull();
  });
});

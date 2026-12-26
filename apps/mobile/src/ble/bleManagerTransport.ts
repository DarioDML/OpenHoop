/*
 * Tested with one MG band (firmware 50.43.2.0) on Android. On iOS it ran only against a mocked CoreBluetooth; there
 * the system pairs on demand when an encrypted characteristic is first used, so bond() leaves it to the system and
 * the write length comes from CoreBluetooth instead of an MTU request. Scanning accepts the band's service UUID or a
 * name that starts with WHOOP; characteristic UUIDs are normalised to the long form.
 */
import type { BondResult, DiscoveredDevice, GattService, Transport } from '@openhoop/core';
import { GATT, WHOOP4_SERVICE, bandGeneration } from '@openhoop/protocol';
import { PermissionsAndroid, Platform, type EventSubscription, type Permission } from 'react-native';
import BleManager, { BleScanMode, BleState, ConnectionPriority, type Peripheral } from 'react-native-ble-manager';

import { BleError, describeBleRejection, needsPairing, pairingLost } from './errors';
import {
  advertisesService,
  bytesFromNumbers,
  chunkSizeForMtu,
  isBandName,
  normalizeUuid,
  numbersFromBytes,
} from './helpers';

const REQUESTED_MTU = 247;
const DEFAULT_MTU = 23;
const ANDROID_12 = 31;
const ATT_HEADER = 3;
const STATE_SETTLE_MS = 3000;
const IOS_CONNECT_TIMEOUT_MS = 20_000;
const PAIRING_RETRY_MS = 2_000;
const PAIRING_ATTEMPTS = 20;

type Listener = (data: Uint8Array) => void;

function subscriptionKey(service: string, characteristic: string): string {
  return `${normalizeUuid(service)}/${normalizeUuid(characteristic)}`;
}

function peripheralName(peripheral: Peripheral): string | null {
  return peripheral.name ?? peripheral.advertising.localName ?? null;
}

function isBand(peripheral: Peripheral): boolean {
  const { serviceUUIDs } = peripheral.advertising;
  return isBandName(peripheralName(peripheral)) || advertisesService(serviceUUIDs, GATT.service) || advertisesService(serviceUUIDs, WHOOP4_SERVICE);
}

function androidPermissions(): Permission[] {
  if (Platform.OS !== 'android') return [];
  return Number(Platform.Version) >= ANDROID_12
    ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
}

async function hasAndroidPermissions(): Promise<boolean> {
  for (const permission of androidPermissions()) {
    if (!(await PermissionsAndroid.check(permission))) return false;
  }
  return true;
}

async function requestAndroidPermissions(): Promise<void> {
  const needed = androidPermissions();
  if (needed.length === 0) return;
  const result = await PermissionsAndroid.requestMultiple(needed);
  for (const permission of needed) {
    if (result[permission] !== PermissionsAndroid.RESULTS.GRANTED) throw new BleError('permission', permission);
  }
}

async function negotiatedMtu(id: string): Promise<number> {
  try {
    if (Platform.OS === 'android') return await BleManager.requestMTU(id, REQUESTED_MTU);
    return (await BleManager.getMaximumWriteValueLengthForWithResponse(id)) + ATT_HEADER;
  } catch {
    return DEFAULT_MTU;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** CoreBluetooth keeps a connection request open for ever, so a band out of range would never fail by itself. */
async function connectInTime(id: string): Promise<void> {
  if (Platform.OS !== 'ios') {
    await BleManager.connect(id);
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new BleError('connect', 'timed out')), IOS_CONNECT_TIMEOUT_MS);
  });
  try {
    await Promise.race([BleManager.connect(id), expired]);
  } catch (error) {
    await BleManager.disconnect(id).catch(() => undefined);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function connectFailure(error: unknown): BleError {
  if (error instanceof BleError) return error;
  return new BleError(pairingLost(error) ? 'bond-refused' : 'connect', describeBleRejection(error));
}

function isSettling(state: BleState): boolean {
  return state === BleState.Unknown || state === BleState.Resetting;
}

async function settledState(): Promise<BleState> {
  const initial = await BleManager.checkState();
  if (!isSettling(initial)) return initial;
  return new Promise<BleState>((resolve) => {
    const timer = setTimeout(() => {
      subscription.remove();
      BleManager.checkState().then(resolve, () => resolve(initial));
    }, STATE_SETTLE_MS);
    const subscription = BleManager.onDidUpdateState(({ state }) => {
      if (isSettling(state)) return;
      clearTimeout(timer);
      subscription.remove();
      resolve(state);
    });
  });
}

export class BleManagerTransport implements Transport {
  private peripheralId: string | null = null;
  private mtu = DEFAULT_MTU;
  private fast: boolean | null = null;
  private started = false;
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly disconnectCallbacks = new Set<() => void>();
  private readonly refusedNotifications = new Map<string, { domain: string; code: number }>();
  private eventSubscriptions: EventSubscription[] = [];

  private async radioState(): Promise<BleState> {
    try {
      if (!this.started) await BleManager.start({ showAlert: false });
      this.started = true;
      return await settledState();
    } catch (error) {
      throw new BleError('unavailable', describeBleRejection(error));
    }
  }

  /** Why the band cannot be tried without asking the wearer for something; null when it can. */
  async reach(id: string): Promise<'no-permission' | 'bluetooth-off' | 'not-bonded' | null> {
    const checks = await this.checks(id);
    if (!checks.permission) return 'no-permission';
    if (checks.bluetoothOn === false) return 'bluetooth-off';
    return checks.paired === false ? 'not-bonded' : null;
  }

  /** Looks at permission, radio and pairing without asking for any of them. Null where it cannot be told. */
  async checks(id: string | null): Promise<{ permission: boolean; bluetoothOn: boolean | null; paired: boolean | null }> {
    if (!(await hasAndroidPermissions())) return { permission: false, bluetoothOn: null, paired: null };
    const state = await this.radioState();
    if (state === BleState.Unauthorized) return { permission: false, bluetoothOn: null, paired: null };
    const bluetoothOn = state === BleState.On;
    if (Platform.OS !== 'android' || id === null || !bluetoothOn) return { permission: true, bluetoothOn, paired: null };
    const bonded = await BleManager.getBondedPeripherals();
    return { permission: true, bluetoothOn, paired: bonded.some((peripheral) => peripheral.id === id) };
  }

  async prepare(): Promise<void> {
    await requestAndroidPermissions();
    const state = await this.radioState();
    if (state === BleState.Unsupported) throw new BleError('unavailable', state);
    if (state === BleState.Unauthorized) throw new BleError('permission', state);
    if (state !== BleState.On) throw new BleError('off', state);
    this.attachEvents();
  }

  async scan(timeoutMs: number): Promise<DiscoveredDevice[]> {
    await this.prepare();
    const found = new Map<string, DiscoveredDevice>();
    const discover = BleManager.onDiscoverPeripheral((peripheral) => {
      if (!isBand(peripheral)) return;
      found.set(peripheral.id, { id: peripheral.id, name: peripheralName(peripheral), rssi: peripheral.rssi });
    });
    const stop: { subscription: EventSubscription | null } = { subscription: null };
    const stopped = new Promise<void>((resolve) => {
      stop.subscription = BleManager.onStopScan(() => resolve());
    });
    try {
      await BleManager.scan({
        serviceUUIDs: [],
        seconds: Math.max(1, Math.round(timeoutMs / 1000)),
        allowDuplicates: false,
        scanMode: BleScanMode.LowLatency,
      });
      await stopped;
    } catch (error) {
      throw new BleError('unavailable', describeBleRejection(error));
    } finally {
      discover.remove();
      stop.subscription?.remove();
    }
    return [...found.values()];
  }

  async connect(id: string): Promise<void> {
    await this.prepare();
    this.fast = null;
    let linked = false;
    try {
      await connectInTime(id);
      linked = true;
      this.peripheralId = id;
      const { services } = await BleManager.retrieveServices(id);
      // Before pairing: a band keeps one bond at a time, so pairing could cost a 4.0 its link with an app that can read it.
      if (bandGeneration((services ?? []).map(({ uuid }) => normalizeUuid(uuid))) === '4.0') throw new BleError('unsupported-band');
    } catch (error) {
      this.peripheralId = null;
      if (linked) await BleManager.disconnect(id).catch(() => undefined);
      throw connectFailure(error);
    }
    this.mtu = await negotiatedMtu(id);
    await this.setTransferSpeed(true);
  }

  async setTransferSpeed(fast: boolean): Promise<void> {
    const id = this.peripheralId;
    if (Platform.OS !== 'android' || id === null || this.fast === fast) return;
    try {
      await BleManager.requestConnectionPriority(id, fast ? ConnectionPriority.high : ConnectionPriority.balanced);
      this.fast = fast;
    } catch {
      this.fast = null;
    }
  }

  async readRssi(): Promise<number | null> {
    const id = this.peripheralId;
    if (id === null) return null;
    try {
      const rssi = await BleManager.readRSSI(id);
      return Number.isFinite(rssi) && rssi < 0 ? rssi : null;
    } catch {
      return null;
    }
  }

  async disconnect(): Promise<void> {
    const id = this.peripheralId;
    this.peripheralId = null;
    this.listeners.clear();
    if (id === null) return;
    try {
      await BleManager.disconnect(id);
    } catch {
      // already gone
    }
  }

  async services(): Promise<GattService[]> {
    const info = await BleManager.retrieveServices(this.requireId());
    const byService = new Map<string, GattService>();
    for (const service of info.services ?? []) {
      const uuid = normalizeUuid(service.uuid);
      byService.set(uuid, { uuid, characteristics: [] });
    }
    for (const characteristic of info.characteristics ?? []) {
      const key = normalizeUuid(characteristic.service);
      const service = byService.get(key) ?? { uuid: key, characteristics: [] };
      byService.set(key, service);
      service.characteristics.push({
        uuid: normalizeUuid(characteristic.characteristic),
        properties: Object.keys(characteristic.properties).map((property) => property.toLowerCase()),
      });
    }
    return [...byService.values()];
  }

  async read(service: string, characteristic: string): Promise<Uint8Array> {
    return bytesFromNumbers(await BleManager.read(this.requireId(), service, characteristic));
  }

  async write(service: string, characteristic: string, data: Uint8Array): Promise<void> {
    await BleManager.write(this.requireId(), service, characteristic, numbersFromBytes(data), chunkSizeForMtu(this.mtu));
  }

  async subscribe(service: string, characteristic: string, onData: Listener): Promise<() => Promise<void>> {
    const id = this.requireId();
    const key = subscriptionKey(service, characteristic);
    const set = this.listeners.get(key) ?? new Set<Listener>();
    const first = set.size === 0;
    set.add(onData);
    this.listeners.set(key, set);
    if (first) {
      try {
        await this.startNotification(id, service, characteristic);
      } catch (error) {
        set.delete(onData);
        throw connectFailure(error);
      }
    }
    return async () => {
      set.delete(onData);
      if (set.size === 0 && this.peripheralId === id) {
        this.listeners.delete(key);
        try {
          await BleManager.stopNotification(id, service, characteristic);
        } catch {
          // the link is already down
        }
      }
    };
  }

  /**
   * On iOS the first use of an encrypted characteristic starts pairing, and the subscription fails until the user has
   * accepted the dialog. The library reports that failure only through the state event, not through the promise.
   */
  private async startNotification(id: string, service: string, characteristic: string): Promise<void> {
    const key = normalizeUuid(characteristic);
    for (let attempt = 1; ; attempt += 1) {
      this.refusedNotifications.delete(key);
      await BleManager.startNotification(id, service, characteristic);
      const refused = this.refusedNotifications.get(key);
      if (refused === undefined) return;
      if (!needsPairing(refused)) throw new BleError('connect', `${refused.domain} ${refused.code}`);
      if (attempt >= PAIRING_ATTEMPTS || this.peripheralId !== id) throw new BleError('bond-refused');
      await delay(PAIRING_RETRY_MS);
    }
  }

  async bond(): Promise<BondResult> {
    const id = this.requireId();
    if (Platform.OS !== 'android') return 'unsupported';
    try {
      const bonded = await BleManager.getBondedPeripherals();
      if (bonded.some((peripheral) => peripheral.id === id)) return 'already-bonded';
      await BleManager.createBond(id);
      return 'bonded';
    } catch {
      return 'refused';
    }
  }

  /** iOS gives apps no way to drop a pairing, so there the wearer has to choose Forget in the Bluetooth settings. */
  async forgetBond(id: string): Promise<'forgotten' | 'settings'> {
    if (Platform.OS !== 'android') return 'settings';
    try {
      const bonded = await BleManager.getBondedPeripherals();
      if (bonded.some((peripheral) => peripheral.id === id)) await BleManager.removeBond(id);
      return 'forgotten';
    } catch {
      return 'settings';
    }
  }

  onDisconnect(callback: () => void): () => void {
    this.disconnectCallbacks.add(callback);
    return () => {
      this.disconnectCallbacks.delete(callback);
    };
  }

  private requireId(): string {
    if (this.peripheralId === null) throw new BleError('connect', 'not connected');
    return this.peripheralId;
  }

  private attachEvents(): void {
    if (this.eventSubscriptions.length > 0) return;
    const update = BleManager.onDidUpdateValueForCharacteristic((event) => {
      const set = this.listeners.get(subscriptionKey(event.service, event.characteristic));
      if (set === undefined) return;
      const data = bytesFromNumbers(event.value);
      for (const listener of [...set]) listener(data);
    });
    const drop = BleManager.onDisconnectPeripheral((event) => {
      if (event.peripheral !== this.peripheralId) return;
      this.peripheralId = null;
      this.listeners.clear();
      for (const callback of [...this.disconnectCallbacks]) callback();
    });
    const notifying = BleManager.onDidUpdateNotificationStateFor((event) => {
      if (event.isNotifying || event.peripheral !== this.peripheralId) return;
      if (event.domain === undefined || event.code === undefined) return;
      this.refusedNotifications.set(normalizeUuid(event.characteristic), { domain: event.domain, code: event.code });
    });
    this.eventSubscriptions = [update, drop, notifying];
  }
}

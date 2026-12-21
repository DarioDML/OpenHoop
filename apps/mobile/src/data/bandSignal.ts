import type { DiscoveredDevice, Transport } from '@openhoop/core';

import { knownRssi } from './onboarding';
import type { SignalSeen } from './types';

export function signalKey(bleId: string): string {
  return `band.signal.${bleId}`;
}

export function serializeSignal(seen: SignalSeen): string {
  return JSON.stringify(seen);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function parseSignal(raw: string | null): SignalSeen | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const { rssi, at, source } = parsed;
  if (typeof rssi !== 'number' || !Number.isFinite(rssi) || rssi >= 0 || rssi < -127) return null;
  if (typeof at !== 'number' || !Number.isFinite(at)) return null;
  if (source !== 'pairing' && source !== 'connection') return null;
  return { rssi, at, source };
}

export interface SignalSettings {
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
}

export class SignalMemory {
  private readonly scanned = new Map<string, number>();
  private seen: SignalSeen | null = null;

  constructor(private readonly nowS: () => number) {}

  current(): SignalSeen | null {
    return this.seen;
  }

  async load(settings: SignalSettings, bleId: string | null): Promise<void> {
    this.seen = bleId === null ? null : parseSignal(await settings.getSetting(signalKey(bleId)));
  }

  loadRaw(raw: string | null): void {
    this.seen = parseSignal(raw);
  }

  noteScan(found: readonly DiscoveredDevice[]): void {
    for (const device of found) {
      const rssi = knownRssi(device.rssi);
      if (rssi !== null) this.scanned.set(device.id, rssi);
    }
  }

  async atPairing(settings: SignalSettings, bleId: string): Promise<void> {
    const rssi = this.scanned.get(bleId);
    if (rssi !== undefined) await this.remember(settings, bleId, rssi, 'pairing');
  }

  async atConnection(settings: SignalSettings, bleId: string, transport: Pick<Transport, 'readRssi'>): Promise<void> {
    if (transport.readRssi === undefined) return;
    const rssi = await transport.readRssi().catch(() => null);
    if (rssi !== null) await this.remember(settings, bleId, rssi, 'connection');
  }

  clear(): void {
    this.scanned.clear();
    this.seen = null;
  }

  private async remember(settings: SignalSettings, bleId: string, rssi: number, source: SignalSeen['source']): Promise<void> {
    const stored = parseSignal(serializeSignal({ rssi, at: this.nowS(), source }));
    if (stored === null) return;
    await settings.setSetting(signalKey(bleId), serializeSignal(stored));
    this.seen = stored;
  }
}

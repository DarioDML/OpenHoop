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

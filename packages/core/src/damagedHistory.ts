import { toHex } from '@openhoop/protocol';
import { bindStore } from './store/store';
import type { Store } from './store/types';

type Settings = Pick<Store, 'getSetting' | 'setSetting'>;

/** A bad radio link damages a chunk for minutes. Only damage in the memory of the band lasts for days. */
export const DAMAGED_SYNCS_BEFORE_SKIP = 4;
export const DAMAGED_DAYS_BEFORE_SKIP = 3;

const DAY_S = 86_400;

interface DamagedPart {
  token: string;
  syncs: number;
  days: number[];
}

/** Parts of the history that stayed unreadable, so that only their intact records were stored. */
export interface SkippedHistory {
  parts: number;
  lastAt: number;
  told: boolean;
}

const damagedKey = (deviceId: number): string => `history.damaged.${deviceId}`;
const skippedKey = (deviceId: number): string => `history.skipped.${deviceId}`;

function wholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

async function readObject(settings: Settings, key: string): Promise<object | null> {
  const text = await settings.getSetting(key);
  if (text === null || text === '') return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

async function loadDamaged(settings: Settings, deviceId: number): Promise<DamagedPart | null> {
  const value = await readObject(settings, damagedKey(deviceId));
  if (value === null || !('token' in value && 'syncs' in value && 'days' in value)) return null;
  const { token, syncs, days } = value;
  if (typeof token !== 'string' || !wholeNumber(syncs) || !Array.isArray(days) || !days.every(wholeNumber)) return null;
  return { token, syncs, days };
}

/** Counts a sync that stopped on this chunk. True once it failed often enough, on enough days, to go on without it. */
export async function noteDamagedPart(settings: Settings, deviceId: number, endToken: Uint8Array, nowS: number): Promise<boolean> {
  const token = toHex(endToken);
  const earlier = await loadDamaged(settings, deviceId);
  const day = Math.floor(nowS / DAY_S);
  const same = earlier !== null && earlier.token === token ? earlier : { token, syncs: 0, days: [] };
  const next: DamagedPart = { token, syncs: same.syncs + 1, days: same.days.includes(day) ? same.days : [...same.days, day] };
  await settings.setSetting(damagedKey(deviceId), JSON.stringify(next));
  return next.syncs >= DAMAGED_SYNCS_BEFORE_SKIP && next.days.length >= DAMAGED_DAYS_BEFORE_SKIP;
}

export async function forgetDamagedPart(settings: Settings, deviceId: number): Promise<void> {
  if ((await settings.getSetting(damagedKey(deviceId))) !== null) await settings.setSetting(damagedKey(deviceId), '');
}

export async function loadSkippedHistory(settings: Settings, deviceId: number): Promise<SkippedHistory | null> {
  const value = await readObject(settings, skippedKey(deviceId));
  if (value === null || !('parts' in value && 'lastAt' in value && 'told' in value)) return null;
  const { parts, lastAt, told } = value;
  return wholeNumber(parts) && wholeNumber(lastAt) && typeof told === 'boolean' ? { parts, lastAt, told } : null;
}

export async function noteSkippedHistory(settings: Settings, deviceId: number, nowS: number): Promise<void> {
  const earlier = await loadSkippedHistory(settings, deviceId);
  const next: SkippedHistory = { parts: (earlier?.parts ?? 0) + 1, lastAt: nowS, told: false };
  await settings.setSetting(skippedKey(deviceId), JSON.stringify(next));
}

/** True the first time it is asked after a part was skipped. */
export function takeSkippedNews(store: Store, deviceId: number): Promise<boolean> {
  return store.driver.transaction(async (tx) => {
    const settings = bindStore(tx);
    const skipped = await loadSkippedHistory(settings, deviceId);
    if (skipped === null || skipped.told) return false;
    await settings.setSetting(skippedKey(deviceId), JSON.stringify({ ...skipped, told: true }));
    return true;
  });
}

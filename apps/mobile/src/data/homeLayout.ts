import { isRecord, type Json } from '@/lib/json';

import type { AppStore } from './appStore';
import { USER_DATA_KEY, layoutVersionOf, parseUserData, serializeUserData } from './userData';

type Settings = Pick<AppStore['store'], 'getSetting' | 'setSetting'>;

function readRecord(raw: string | null): Readonly<Record<string, Json>> | null {
  if (raw === null || raw === '') return null;
  try {
    const parsed = JSON.parse(raw) as Json;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function persistHomeLayoutVersion(store: Settings, preloadedRaw?: string | null): Promise<boolean> {
  const raw = preloadedRaw !== undefined ? preloadedRaw : await store.getSetting(USER_DATA_KEY);
  const record = readRecord(raw);
  if (record === null || layoutVersionOf(record) !== null) return false;
  await store.setSetting(USER_DATA_KEY, serializeUserData(parseUserData(raw)));
  return true;
}

import { isRecord, parseJson, type Json } from '@/lib/json';

import type { AppStore } from './appStore';
import { USER_DATA_KEY, layoutVersionOf, parseUserData, serializeUserData } from './userData';

type Settings = Pick<AppStore['store'], 'getSetting' | 'setSetting'>;

function readRecord(raw: string | null): Readonly<Record<string, Json>> | null {
  const parsed = raw === null ? undefined : parseJson(raw);
  return isRecord(parsed) ? parsed : null;
}

export const UNREADABLE_USER_DATA_KEY = 'user.data.unreadable';

/** Sets saved data that cannot be read aside, before the defaults shown in its place are saved over it. */
export async function keepUnreadableUserData(store: Pick<Settings, 'setSetting'>, raw: string | null): Promise<boolean> {
  if (raw === null || raw === '' || readRecord(raw) !== null) return false;
  await store.setSetting(UNREADABLE_USER_DATA_KEY, raw);
  return true;
}

export async function persistHomeLayoutVersion(store: Settings, preloadedRaw?: string | null): Promise<boolean> {
  const raw = preloadedRaw !== undefined ? preloadedRaw : await store.getSetting(USER_DATA_KEY);
  const record = readRecord(raw);
  if (record === null || layoutVersionOf(record) !== null) return false;
  await store.setSetting(USER_DATA_KEY, serializeUserData(parseUserData(raw)));
  return true;
}

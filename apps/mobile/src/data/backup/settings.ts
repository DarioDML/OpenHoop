import { BACKUP_INSTALL_KEY, BACKUP_MADE_AT_KEY, type BackupContents } from '@openhoop/core';

import { isRecord, parseJson, type Json } from '@/lib/json';

import { ARMED_ALARM_PREFIX } from '../alarm';
import { SYNC_LOG_KEY } from '../backgroundSync/log';
import { BACKGROUND_SYNC_KEY } from '../backgroundSync/policy';
import { HEALTH_CONNECT_STATE_KEY, parseHealthConnectState, serializeHealthConnectState } from '../healthConnectState';
import { NOTIFICATION_STATE_KEY, SYNC_BATTERY_PREFIX } from '../notificationState';
import { USER_DATA_KEY, parseUserData, serializeUserData } from '../userData';
import { PAIR_AGAIN_KEY } from './bandIdentity';
import type { SettingsChanges } from './restore';
import type { CopySummary, RestoredNote } from './state';

export const RESTORED_KEY = 'backup.restored';
export const LAST_COPY_KEY = 'backup.last';
export const REMINDER_KEY = 'backup.reminder';
export const DONATION_FOLDER_KEY = 'donation.folderUri';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function wholeNumber(value: Json | undefined): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function dayOrNull(value: Json | undefined): string | null {
  return typeof value === 'string' && DAY.test(value) ? value : null;
}

function recordOf(raw: string | null): { [key: string]: Json } | null {
  if (raw === null || raw === '') return null;
  const value = parseJson(raw);
  return isRecord(value) ? value : null;
}

export function parseRestoredNote(raw: string | null): RestoredNote | null {
  const value = recordOf(raw);
  if (value === null) return null;
  const at = wholeNumber(value.at);
  const days = wholeNumber(value.days);
  return at === null || days === null ? null : { at, days, firstDay: dayOrNull(value.firstDay), lastDay: dayOrNull(value.lastDay) };
}

export function parseCopySummary(raw: string | null): CopySummary | null {
  const value = recordOf(raw);
  if (value === null) return null;
  const madeAt = wholeNumber(value.madeAt);
  const days = wholeNumber(value.days);
  if (madeAt === null || madeAt === 0 || days === null) return null;
  return { madeAt, bytes: wholeNumber(value.bytes), days, firstDay: dayOrNull(value.firstDay), lastDay: dayOrNull(value.lastDay) };
}

export function serializeCopySummary(copy: CopySummary): string {
  return JSON.stringify(copy);
}

export function parseReminder(raw: string | null): boolean | null {
  return raw === '1' ? true : raw === '0' ? false : null;
}

interface RestoreFacts {
  at: number;
  contents: BackupContents;
  pairAgain: boolean;
  /** The copy was made by another install, or is a plain export that cannot say. */
  otherPhone: boolean;
}

/** What a restored database may not take over as it stands: permissions, schedules and progress that belong to one phone. */
export async function phoneBoundSettings(read: (key: string) => Promise<string | null>, { at, contents, pairAgain, otherPhone }: RestoreFacts): Promise<SettingsChanges> {
  const { days, firstDay, lastDay, madeAt } = contents;
  const set: Record<string, string> = {
    [RESTORED_KEY]: JSON.stringify({ at, days, firstDay, lastDay }),
    [LAST_COPY_KEY]: madeAt === null ? '' : serializeCopySummary({ madeAt, bytes: null, days, firstDay, lastDay }),
    [PAIR_AGAIN_KEY]: pairAgain ? '1' : '',
    [DONATION_FOLDER_KEY]: '',
    [BACKUP_MADE_AT_KEY]: '',
    [BACKUP_INSTALL_KEY]: '',
    [BACKGROUND_SYNC_KEY]: '',
    [SYNC_LOG_KEY]: '',
  };
  if (!otherPhone) return { set, clearPrefixes: [] };
  set[NOTIFICATION_STATE_KEY] = '';
  const userData = await read(USER_DATA_KEY);
  if (recordOf(userData) !== null) set[USER_DATA_KEY] = serializeUserData({ ...parseUserData(userData), backgroundSync: false });
  const health = await read(HEALTH_CONNECT_STATE_KEY);
  if (health !== null) {
    set[HEALTH_CONNECT_STATE_KEY] = serializeHealthConnectState({ ...parseHealthConnectState(health), heartRateCursorS: null, heartRateRewrite: false, lastSync: null });
  }
  return { set, clearPrefixes: [ARMED_ALARM_PREFIX, SYNC_BATTERY_PREFIX] };
}

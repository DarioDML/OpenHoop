import type { BackupContents } from '@openhoop/core';

import { isRecord, parseJson, type Json } from '@/lib/json';

import { SYNC_LOG_KEY } from '../backgroundSync/log';
import { BACKGROUND_SYNC_KEY } from '../backgroundSync/policy';
import { HEALTH_CONNECT_STATE_KEY, parseHealthConnectState, serializeHealthConnectState } from '../healthConnectState';
import { PAIR_AGAIN_KEY } from './bandIdentity';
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
}

/** What a restored database may not take over as it stands: permissions and progress that belong to one phone. */
export async function phoneBoundSettings(read: (key: string) => Promise<string | null>, { at, contents, pairAgain }: RestoreFacts): Promise<Readonly<Record<string, string>>> {
  const { days, firstDay, lastDay, madeAt } = contents;
  const changes: Record<string, string> = {
    [RESTORED_KEY]: JSON.stringify({ at, days, firstDay, lastDay }),
    [LAST_COPY_KEY]: madeAt === null ? '' : serializeCopySummary({ madeAt, bytes: null, days, firstDay, lastDay }),
    [PAIR_AGAIN_KEY]: pairAgain ? '1' : '',
    [DONATION_FOLDER_KEY]: '',
    [BACKGROUND_SYNC_KEY]: '',
    [SYNC_LOG_KEY]: '',
  };
  const health = await read(HEALTH_CONNECT_STATE_KEY);
  if (pairAgain && health !== null) {
    changes[HEALTH_CONNECT_STATE_KEY] = serializeHealthConnectState({ ...parseHealthConnectState(health), heartRateCursorS: null, heartRateRewrite: false, lastSync: null });
  }
  return changes;
}

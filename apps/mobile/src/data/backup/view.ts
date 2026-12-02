import type { Store } from '@openhoop/core';

import { PAIR_AGAIN_KEY } from './bandIdentity';
import { LAST_COPY_KEY, REMINDER_KEY, RESTORED_KEY, parseCopySummary, parseReminder, parseRestoredNote } from './settings';
import type { BackupView } from './state';

export const COPY_REMINDER_DAYS = 30;
const DAY_S = 86_400;

export async function loadBackupFacts(store: Pick<Store, 'getSetting'>): Promise<Pick<BackupView, 'lastCopy' | 'pairAgain' | 'restored' | 'reminder'>> {
  return {
    lastCopy: parseCopySummary(await store.getSetting(LAST_COPY_KEY)),
    pairAgain: (await store.getSetting(PAIR_AGAIN_KEY)) === '1',
    restored: parseRestoredNote(await store.getSetting(RESTORED_KEY)),
    reminder: parseReminder(await store.getSetting(REMINDER_KEY)),
  };
}

/** Whole days since the newest copy; null when there is none. */
export function copyAgeDays(lastCopyAt: number | null, nowS: number): number | null {
  return lastCopyAt === null ? null : Math.max(0, Math.floor((nowS - lastCopyAt) / DAY_S));
}

/** Days with data that came after the newest copy, which only this phone holds. */
export function daysOnlyHere(days: readonly string[], lastCopyDay: string | null): number {
  return lastCopyDay === null ? days.length : days.filter((day) => day > lastCopyDay).length;
}

/** The reminder stays off until the wearer turns it on, and asks again only once a month. */
export function copyReminderDue(reminder: boolean | null, lastCopyAt: number | null, hasData: boolean, nowS: number): boolean {
  if (reminder !== true || !hasData) return false;
  const age = copyAgeDays(lastCopyAt, nowS);
  return age === null || age >= COPY_REMINDER_DAYS;
}

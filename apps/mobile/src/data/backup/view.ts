import type { Store } from '@openhoop/core';

import { PAIR_AGAIN_KEY } from './bandIdentity';
import { LAST_COPY_KEY, REMINDER_KEY, RESTORED_KEY, parseCopySummary, parseReminder, parseRestoredNote } from './settings';
import { COPY_REMINDER_DAYS } from '@/lib/notificationPlan';

import type { BackupView } from './state';

const DAY_S = 86_400;

export async function loadBackupFacts(
  store: Pick<Store, 'getSetting'> & Partial<Pick<Store, 'getSettings'>>,
): Promise<Pick<BackupView, 'lastCopy' | 'pairAgain' | 'restored' | 'reminder'>> {
  if (store.getSettings !== undefined) {
    const map = await store.getSettings([LAST_COPY_KEY, PAIR_AGAIN_KEY, RESTORED_KEY, REMINDER_KEY]);
    return {
      lastCopy: parseCopySummary(map[LAST_COPY_KEY] ?? null),
      pairAgain: map[PAIR_AGAIN_KEY] === '1',
      restored: parseRestoredNote(map[RESTORED_KEY] ?? null),
      reminder: parseReminder(map[REMINDER_KEY] ?? null),
    };
  }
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

/** The reminder is on once there is a copy, unless the wearer turned it off, and is due once the copy is a month old. */
export function copyReminderDue(reminder: boolean | null, lastCopyAt: number | null, nowS: number): boolean {
  const age = copyAgeDays(lastCopyAt, nowS);
  return reminder !== false && age !== null && age >= COPY_REMINDER_DAYS;
}

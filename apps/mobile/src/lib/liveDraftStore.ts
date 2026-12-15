import { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY, getItem, setItem, type SecureStoreOptions } from 'expo-secure-store';

import { parseLiveDraft, serializeLiveDraft, type LiveDraft } from '@/data/liveDraft';

export const LIVE_DRAFT_ITEM = 'openhoop.liveWorkout';
const CLEARED = 'none';
const OPTIONS: SecureStoreOptions = { keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export function readLiveDraft(nowS: number): LiveDraft | null {
  try {
    return parseLiveDraft(getItem(LIVE_DRAFT_ITEM, OPTIONS), nowS);
  } catch {
    return null;
  }
}

export function writeLiveDraft(draft: LiveDraft): void {
  try {
    setItem(LIVE_DRAFT_ITEM, serializeLiveDraft(draft), OPTIONS);
  } catch {
    // the workout still records; only a restart would lose it
  }
}

/** Overwritten rather than deleted, so a later write can never be overtaken by the delete. */
export function clearLiveDraft(): void {
  try {
    setItem(LIVE_DRAFT_ITEM, CLEARED, OPTIONS);
  } catch {
    // an old draft is dropped at the next start once it passes the age cap
  }
}

import { BACKUP_MADE_AT_KEY, type Store } from '@openhoop/core';

import { PAIR_AGAIN_KEY } from './bandIdentity';
import { IDLE_BACKUP, type BackupState } from './flow';
import { RESTORED_KEY, parseMadeAt, parseRestoredNote, type RestoredNote } from './settings';

export interface BackupView {
  state: BackupState;
  /** When the newest backup file was saved or shared. */
  lastAt: number | null;
  /** The history was restored from another phone and the band has not been paired on this one. */
  pairAgain: boolean;
  restored: RestoredNote | null;
  /** A restored database could not be opened, so the one from before the restore is in use. */
  restoreUndone: boolean;
}

export const NO_BACKUP: BackupView = { state: IDLE_BACKUP, lastAt: null, pairAgain: false, restored: null, restoreUndone: false };

export async function loadBackupFacts(store: Pick<Store, 'getSetting'>): Promise<Pick<BackupView, 'lastAt' | 'pairAgain' | 'restored'>> {
  return {
    lastAt: parseMadeAt(await store.getSetting(BACKUP_MADE_AT_KEY)),
    pairAgain: (await store.getSetting(PAIR_AGAIN_KEY)) === '1',
    restored: parseRestoredNote(await store.getSetting(RESTORED_KEY)),
  };
}

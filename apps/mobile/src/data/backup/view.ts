import { BACKUP_MADE_AT_KEY, type Store } from '@openhoop/core';

import { PAIR_AGAIN_KEY } from './bandIdentity';
import { RESTORED_KEY, parseMadeAt, parseRestoredNote } from './settings';
import type { BackupView } from './state';

export async function loadBackupFacts(store: Pick<Store, 'getSetting'>): Promise<Pick<BackupView, 'lastAt' | 'pairAgain' | 'restored'>> {
  return {
    lastAt: parseMadeAt(await store.getSetting(BACKUP_MADE_AT_KEY)),
    pairAgain: (await store.getSetting(PAIR_AGAIN_KEY)) === '1',
    restored: parseRestoredNote(await store.getSetting(RESTORED_KEY)),
  };
}

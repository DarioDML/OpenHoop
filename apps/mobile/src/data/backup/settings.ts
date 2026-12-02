import { isRecord, parseJson, type Json } from '@/lib/json';

import { BACKGROUND_SYNC_KEY } from '../backgroundSync/policy';
import { HEALTH_CONNECT_STATE_KEY, parseHealthConnectState, serializeHealthConnectState } from '../healthConnectState';
import { PAIR_AGAIN_KEY } from './bandIdentity';

export const RESTORED_KEY = 'backup.restored';
export const DONATION_FOLDER_KEY = 'donation.folderUri';

export interface RestoredNote {
  at: number;
  days: number;
}

function wholeNumber(value: Json | undefined): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function parseRestoredNote(raw: string | null): RestoredNote | null {
  if (raw === null || raw === '') return null;
  const value = parseJson(raw);
  if (!isRecord(value)) return null;
  const at = wholeNumber(value.at);
  const days = wholeNumber(value.days);
  return at === null || days === null ? null : { at, days };
}

export function parseMadeAt(raw: string | null): number | null {
  if (raw === null || !/^\d{1,12}$/.test(raw)) return null;
  const value = Number(raw);
  return value > 0 ? value : null;
}

interface RestoreFacts {
  note: RestoredNote;
  pairAgain: boolean;
}

/** What a restored database may not take over as it stands: permissions and progress that belong to one phone. */
export async function phoneBoundSettings(read: (key: string) => Promise<string | null>, { note, pairAgain }: RestoreFacts): Promise<Readonly<Record<string, string>>> {
  const changes: Record<string, string> = {
    [RESTORED_KEY]: JSON.stringify({ at: note.at, days: note.days }),
    [PAIR_AGAIN_KEY]: pairAgain ? '1' : '',
    [DONATION_FOLDER_KEY]: '',
    [BACKGROUND_SYNC_KEY]: '',
  };
  const health = await read(HEALTH_CONNECT_STATE_KEY);
  if (pairAgain && health !== null) {
    changes[HEALTH_CONNECT_STATE_KEY] = serializeHealthConnectState({ ...parseHealthConnectState(health), heartRateCursorS: null, heartRateRewrite: false, lastSync: null });
  }
  return changes;
}

import { openStore, type Store } from '@openhoop/core';
import { getRandomBytes } from 'expo-crypto';
import { Directory, File } from 'expo-file-system';
import { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY, deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store';
import { defaultDatabaseDirectory } from 'expo-sqlite';

import { COACH_KEY_ITEM } from '@/coach/keyStore';
import { keepOutOfBackups } from '@/lib/deviceSupport';
import { toFileUri } from '@/lib/paths';
import { isIos } from '@/lib/platform';
import { THEME_ITEM } from '@/lib/themePreference';
import { STRAVA_ITEMS } from '@/strava/vault';

import { openExpoDriver, type ExpoDriver } from './expoSqliteDriver';
import { keyToHex, parseKeyHex } from './keyHex';

const DATABASE_NAME = 'openhoop.db';
const KEY_ITEM = 'openhoop.database.key';
const KEY_BYTES = 32;
/** A smart wake opens the database while the phone is locked; the key never leaves this phone. */
const KEY_OPTIONS = { keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export interface AppStore {
  store: Store;
  driver: ExpoDriver;
  databaseName: string;
  key: Uint8Array;
}

async function loadOrCreateKey(): Promise<Uint8Array> {
  const existing = parseKeyHex(await getItemAsync(KEY_ITEM, KEY_OPTIONS));
  if (existing !== null) return existing;
  const fresh = getRandomBytes(KEY_BYTES);
  await setItemAsync(KEY_ITEM, keyToHex(fresh), KEY_OPTIONS);
  return fresh;
}

function databaseFolder(): Directory {
  return new Directory(toFileUri(defaultDatabaseDirectory));
}

/** The iOS keychain outlives the app, so a reinstall would find the last owner's coach key and sign-ins. The database key stays: it opens nothing without its file. */
async function forgetPreviousInstall(): Promise<void> {
  if (!isIos() || new File(databaseFolder(), DATABASE_NAME).exists) return;
  for (const item of [COACH_KEY_ITEM, THEME_ITEM, ...STRAVA_ITEMS]) await deleteItemAsync(item).catch(() => undefined);
}

let opening: Promise<AppStore> | null = null;

export function openAppStore(): Promise<AppStore> {
  if (opening === null) {
    opening = (async () => {
      await forgetPreviousInstall();
      const key = await loadOrCreateKey();
      const driver = await openExpoDriver(DATABASE_NAME, key);
      const store = await openStore(driver);
      keepOutOfBackups(databaseFolder().uri);
      return { store, driver, databaseName: DATABASE_NAME, key };
    })();
    opening.catch(() => {
      opening = null;
    });
  }
  return opening;
}

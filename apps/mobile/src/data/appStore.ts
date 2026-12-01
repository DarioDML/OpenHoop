import { openStore, type Store } from '@openhoop/core';
import { getRandomBytes } from 'expo-crypto';
import { Directory } from 'expo-file-system';
import { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY, deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store';
import { defaultDatabaseDirectory } from 'expo-sqlite';

import { COACH_KEY_ITEM } from '@/coach/keyStore';
import { keepOutOfBackups } from '@/lib/deviceSupport';
import { toFileUri } from '@/lib/paths';
import { isIos } from '@/lib/platform';
import { THEME_ITEM } from '@/lib/themePreference';
import { STRAVA_ITEMS } from '@/strava/vault';

import { STAGING_DATABASE, newestFirst, openNewest, removeOthers, type DatabaseFolder } from './backup/databaseFiles';
import { folderOf } from './backup/files';
import { openExpoDriver, type ExpoDriver } from './expoSqliteDriver';
import { keyToHex, parseKeyHex } from './keyHex';

const KEY_ITEM = 'openhoop.database.key';
const KEY_BYTES = 32;
/** A smart wake opens the database while the phone is locked; the key never leaves this phone. */
const KEY_OPTIONS = { keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export interface AppStore {
  store: Store;
  driver: ExpoDriver;
  databaseName: string;
  key: Uint8Array;
  /** A restored database could not be opened, so the one from before the restore is in use. */
  restoreUndone: boolean;
}

async function loadOrCreateKey(): Promise<Uint8Array> {
  const existing = parseKeyHex(await getItemAsync(KEY_ITEM, KEY_OPTIONS));
  if (existing !== null) return existing;
  const fresh = getRandomBytes(KEY_BYTES);
  await setItemAsync(KEY_ITEM, keyToHex(fresh), KEY_OPTIONS);
  return fresh;
}

function databaseDirectory(): Directory {
  return new Directory(toFileUri(defaultDatabaseDirectory));
}

export function databaseFolder(): DatabaseFolder {
  return folderOf(databaseDirectory());
}

/** The iOS keychain outlives the app, so a reinstall would find the last owner's coach key and sign-ins. The database key stays: it opens nothing without its file. */
async function forgetPreviousInstall(): Promise<void> {
  if (!isIos() || newestFirst(databaseFolder().names()).length > 0) return;
  for (const item of [COACH_KEY_ITEM, THEME_ITEM, ...STRAVA_ITEMS]) await deleteItemAsync(item).catch(() => undefined);
}

async function openDatabase(name: string, key: Uint8Array): Promise<{ store: Store; driver: ExpoDriver }> {
  const driver = await openExpoDriver(name, key);
  try {
    return { store: await openStore(driver), driver };
  } catch (error) {
    await driver.close().catch(() => undefined);
    throw error;
  }
}

let stagingUses = 0;

/** A database beside the one in use, with this phone's key and all in one file. */
export async function openStagingDatabase(): Promise<ExpoDriver> {
  const driver = await openExpoDriver(STAGING_DATABASE, await loadOrCreateKey(), 'DELETE');
  keepOutOfBackups(databaseDirectory().uri);
  return driver;
}

/** While a restore is being built, opening the store must leave its file alone. */
export async function keepingStaging<T>(work: () => Promise<T>): Promise<T> {
  stagingUses += 1;
  try {
    return await work();
  } finally {
    stagingUses -= 1;
  }
}

let opening: Promise<AppStore> | null = null;

/** The next call opens the newest database again. */
export function forgetAppStore(): void {
  opening = null;
}

export function openAppStore(): Promise<AppStore> {
  if (opening === null) {
    opening = (async () => {
      await forgetPreviousInstall();
      const key = await loadOrCreateKey();
      const { name, opened, undone } = await openNewest(databaseFolder(), (file) => openDatabase(file, key));
      if (stagingUses === 0) removeOthers(databaseFolder(), name);
      keepOutOfBackups(databaseDirectory().uri);
      return { ...opened, databaseName: name, key, restoreUndone: undone };
    })();
    opening.catch(() => {
      opening = null;
    });
  }
  return opening;
}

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

import { STAGING_DATABASE, newestFirst, openNewest, parseUndone, removeNewer, serializeUndone, type DatabaseFolder } from './backup/databaseFiles';
import { folderOf } from './backup/files';
import { KEEP_KEY, KEPT_FOLDER, parseKeep, serializeKeep, settleAfterOpen, type KeptShelf } from './backup/keptDatabases';
import { loadOrCreateDatabaseKey } from './databaseKey';
import { openExpoDriver, type ExpoDriver } from './expoSqliteDriver';
import { keyToHex } from './keyHex';

const KEY_ITEM = 'openhoop.database.key';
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

function loadOrCreateKey(hasDatabase = (): boolean => newestFirst(databaseFolder().names()).length > 0): Promise<Uint8Array> {
  return loadOrCreateDatabaseKey({
    read: () => getItemAsync(KEY_ITEM, KEY_OPTIONS),
    write: (hex) => setItemAsync(KEY_ITEM, hex, KEY_OPTIONS),
    random: getRandomBytes,
    hasDatabase,
  });
}

function databaseDirectory(): Directory {
  return new Directory(toFileUri(defaultDatabaseDirectory));
}

export function databaseFolder(): DatabaseFolder {
  return folderOf(databaseDirectory());
}

/** Beside the databases, so it stays out of backups with them and a move onto it is a rename. */
export function keptDirectory(): Directory {
  return new Directory(databaseDirectory(), KEPT_FOLDER);
}

export function keptShelf(): KeptShelf {
  const shelf = keptDirectory();
  return {
    names: () => (shelf.exists ? shelf.list().flatMap((entry) => (entry instanceof File ? [entry.name] : [])) : []),
    bytes: (name) => new File(shelf, name).size ?? 0,
    remove: (name) => {
      const file = new File(shelf, name);
      if (file.exists) file.delete();
    },
    take: async (from, as) => {
      if (!shelf.exists) shelf.create({ intermediates: true });
      keepOutOfBackups(shelf.uri);
      const target = new File(shelf, as);
      if (target.exists) throw new Error('The kept name is taken');
      await new File(databaseDirectory(), from).move(target);
    },
  };
}

/** Every file on the shelf, for an export of the kept databases as they are. */
export function keptFiles(): File[] {
  const shelf = keptDirectory();
  return shelf.exists ? shelf.list().flatMap((entry) => (entry instanceof File ? [entry] : [])) : [];
}

/** The key as SQLCipher takes it when a kept database is attached; it goes to the database and nowhere else. */
export async function databaseKeyForAttach(): Promise<string> {
  return `x'${keyToHex(await loadOrCreateKey())}'`;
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

const UNDONE_KEY = 'restore.undone';

let stagingUses = 0;
let swapping = false;

/** A database beside the one in use, with this phone's key and all in one file. It is there to replace that one, so a lost key is made anew. */
export async function openStagingDatabase(): Promise<ExpoDriver> {
  const driver = await openExpoDriver(STAGING_DATABASE, await loadOrCreateKey(() => false), 'DELETE');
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

export class SwapInProgressError extends Error {
  constructor() {
    super('The database is being replaced');
    this.name = 'SwapInProgressError';
  }
}

/** Closes the way to the database in use: from here until the app restarts nothing may write to it. */
export function closeAppStore(): void {
  swapping = true;
  opening = null;
}

/** The swap did not happen, so the database in use may be opened again. */
export function reopenAppStore(): Promise<AppStore> {
  swapping = false;
  opening = null;
  return openAppStore();
}

/** The wearer gave up on a restored database that would not open. */
export async function giveUpRestore(app: AppStore): Promise<void> {
  removeNewer(databaseFolder(), app.databaseName);
  await app.store.setSetting(UNDONE_KEY, '');
}

export function openAppStore(): Promise<AppStore> {
  if (swapping) return Promise.reject(new SwapInProgressError());
  if (opening === null) {
    opening = (async () => {
      await forgetPreviousInstall();
      const key = await loadOrCreateKey();
      const { name, opened, undone } = await openNewest(databaseFolder(), (file) => openDatabase(file, key));
      const plan = parseKeep(await opened.store.getSetting(KEEP_KEY));
      const before = parseUndone(await opened.store.getSetting(UNDONE_KEY));
      const { left, waiting } = await settleAfterOpen(databaseFolder(), keptShelf(), name, plan, undone, before, stagingUses === 0);
      if (plan.length > 0) await opened.store.setSetting(KEEP_KEY, serializeKeep(left));
      await opened.store.setSetting(UNDONE_KEY, serializeUndone(waiting));
      keepOutOfBackups(databaseDirectory().uri);
      return { ...opened, databaseName: name, key, restoreUndone: undone !== null };
    })();
    opening.catch(() => {
      opening = null;
    });
  }
  return opening;
}

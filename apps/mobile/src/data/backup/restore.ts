import { SCHEMA_VERSION, attachBackup, bindStore, copyBackup, inspectBackup, type BackupContents, type SqlDriver } from '@openhoop/core';

import { commitStaging, removeStaging, type DatabaseFolder } from './databaseFiles';

const SCHEMA = 'source';
const SPARE_BYTES = 64 * 1024 ** 2;

export interface RestoreSource {
  path: string;
  /** Empty for a database that is not encrypted. */
  key: string;
}

export interface RestoreHost {
  folder: DatabaseFolder;
  openScratch(): Promise<SqlDriver>;
  openStaging(): Promise<SqlDriver>;
  /** Stops everything that writes to the database in use. */
  quiesce(): Promise<void>;
  closeCurrent(): Promise<void>;
  restart(): Promise<void>;
}

export type SettingsPatch = (read: (key: string) => Promise<string | null>) => Promise<Readonly<Record<string, string>>>;

export interface RestorePlan {
  source: RestoreSource;
  version: number;
  patch: SettingsPatch;
  onProgress(done: number, total: number): void;
  onCommitted(): void;
}

/** A restore holds the old and the new database side by side for a moment; a backup holds one extra copy. */
export function hasRoomFor(bytes: number, freeBytes: number): boolean {
  return freeBytes >= bytes + SPARE_BYTES;
}

async function closeQuietly(driver: SqlDriver): Promise<void> {
  await driver.close().catch(() => undefined);
}

function removeStagingQuietly(folder: DatabaseFolder): void {
  try {
    removeStaging(folder);
  } catch {
    // the next start removes it
  }
}

export async function inspectSource(host: RestoreHost, source: RestoreSource): Promise<BackupContents> {
  const scratch = await host.openScratch();
  try {
    await attachBackup(scratch, SCHEMA, source.path, source.key);
    return await inspectBackup(scratch, SCHEMA);
  } finally {
    await closeQuietly(scratch);
  }
}

async function fillStaging(driver: SqlDriver, { source, version, patch, onProgress }: RestorePlan): Promise<void> {
  await attachBackup(driver, SCHEMA, source.path, source.key);
  await copyBackup(driver, SCHEMA, version, onProgress);
  await driver.exec(`DETACH DATABASE ${SCHEMA}`);
  const store = bindStore(driver);
  for (const [key, value] of Object.entries(await patch((name) => store.getSetting(name)))) await store.setSetting(key, value);
}

async function checkStaging(driver: SqlDriver): Promise<void> {
  const rows = await driver.all<{ user_version: number }>('PRAGMA user_version');
  if (rows[0]?.user_version !== SCHEMA_VERSION) throw new Error('The restored database is not complete');
}

/** Builds the new database beside the one in use, which is not touched. */
export async function stageRestore(host: RestoreHost, plan: RestorePlan): Promise<void> {
  removeStaging(host.folder);
  try {
    for (const step of [(driver: SqlDriver) => fillStaging(driver, plan), checkStaging]) {
      const driver = await host.openStaging();
      try {
        await step(driver);
      } catch (error) {
        await closeQuietly(driver);
        throw error;
      }
      await driver.close();
    }
  } catch (error) {
    removeStagingQuietly(host.folder);
    throw error;
  }
}

export type RestoreOutcome = 'restarting' | 'restart-needed';

/** The rename in commitStaging is the only moment that changes which database is in use. */
export async function restoreFrom(host: RestoreHost, plan: RestorePlan): Promise<RestoreOutcome> {
  await stageRestore(host, plan);
  try {
    await host.quiesce();
    commitStaging(host.folder);
  } catch (error) {
    removeStagingQuietly(host.folder);
    throw error;
  }
  plan.onCommitted();
  await host.closeCurrent().catch(() => undefined);
  try {
    await host.restart();
    return 'restarting';
  } catch {
    return 'restart-needed';
  }
}

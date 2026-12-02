import { copySchemaVersion } from '@openhoop/core';
import type { ExportTable, Store } from '@openhoop/core';
import { Directory, File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { strToU8, zipSync, type Zippable } from 'fflate';

import { exportFolderName, isExportFolder, isSafeSqlPath, uriToPath } from '@/lib/paths';

import { AppError } from './errors';
import type { AppStore } from './appStore';

export const EXPORT_TABLES: ReadonlyArray<ExportTable> = [
  'devices',
  'samples_1hz',
  'daily_metrics',
  'sleeps',
  'sleep_edits',
  'sleep_stages',
  'workouts',
  'activities',
  'events',
  'battery_pack_events',
  'console_log',
  'raw_chunks',
  'body_measurements',
  'lab_results',
  'coach_conversations',
  'coach_messages',
  'coach_memory',
  'cycle_periods',
  'symptom_logs',
  'pregnancy',
  'strength_exercises',
  'strength_templates',
  'strength_template_items',
  'strength_sessions',
  'strength_session_exercises',
  'strength_sets',
  'journal_notes',
  'vendor_cycles',
  'vendor_sleeps',
  'vendor_workouts',
  'vendor_journal',
  'route_points',
  'ecg_recordings',
  'cuff_readings',
];

const PLAINTEXT_NAME = 'openhoop.db';
const ZIP_NAME = 'openhoop-export.zip';

export function removeLeftoverExports(): void {
  for (const entry of new Directory(Paths.cache).list()) {
    if (entry instanceof Directory && isExportFolder(entry.name)) entry.delete();
  }
}

function removeFolder(folder: Directory): void {
  try {
    if (folder.exists) folder.delete();
  } catch {
    // removeLeftoverExports deletes it on the next start
  }
}

async function writePlaintextCopy(app: AppStore, target: File): Promise<boolean> {
  const path = uriToPath(target.uri);
  if (!isSafeSqlPath(path)) return false;
  try {
    await app.driver.exec(`ATTACH DATABASE '${path}' AS plaintext KEY ''`);
    try {
      await app.driver.exec("SELECT sqlcipher_export('plaintext')");
      await copySchemaVersion(app.driver, 'plaintext');
    } finally {
      await app.driver.exec('DETACH DATABASE plaintext');
    }
    return true;
  } catch {
    if (target.exists) target.delete();
    return false;
  }
}

/** 'kept' is a database this phone set aside, as it is: still locked with this phone's key. */
export type ExportContent = 'all' | 'csv' | 'json' | 'database' | 'sessions' | 'kept';

export interface ExportOptions {
  content?: ExportContent;
  jsonFor?: (store: Store, table: ExportTable) => Promise<string>;
  keptFiles?: readonly File[];
}

export interface ExportSummary {
  databaseIncluded: boolean;
  tables: number;
}

export async function exportAll(
  app: AppStore,
  csvFor: (store: Store, table: ExportTable) => Promise<string>,
  extraFiles: Readonly<Record<string, string>> = {},
  options: ExportOptions = {},
): Promise<ExportSummary> {
  const content = options.content ?? 'all';
  if (!(await isAvailableAsync())) throw new AppError('error.shareUnavailable');
  removeLeftoverExports();
  const folder = new Directory(Paths.cache, exportFolderName(new Date()));
  folder.create({ intermediates: true, overwrite: true });
  try {
    const archive: Zippable = {};
    if (content === 'all' || content === 'csv') {
      for (const table of EXPORT_TABLES) {
        archive[`${table}.csv`] = [strToU8(await csvFor(app.store, table)), { level: 1 }];
      }
    }
    const jsonFor = options.jsonFor;
    if (content === 'json' && jsonFor !== undefined) {
      for (const table of EXPORT_TABLES) {
        archive[`${table}.json`] = [strToU8(await jsonFor(app.store, table)), { level: 1 }];
      }
    }
    if (content === 'kept') {
      const kept = options.keptFiles ?? [];
      if (kept.length === 0) throw new AppError('error.exportDatabase');
      for (const file of kept) archive[`kept/${file.name}`] = [await file.bytes(), { level: 0 }];
    }
    if (content !== 'database' && content !== 'kept') {
      for (const [name, text] of Object.entries(extraFiles)) {
        archive[name] = [strToU8(text), { level: 1 }];
      }
    }

    let databaseIncluded = false;
    if (content === 'all' || content === 'database') {
      const plaintext = new File(folder, PLAINTEXT_NAME);
      databaseIncluded = await writePlaintextCopy(app, plaintext);
      if (databaseIncluded) {
        archive[PLAINTEXT_NAME] = [await plaintext.bytes(), { level: 0 }];
        plaintext.delete();
      }
    }
    if (content === 'database' && !databaseIncluded) throw new AppError('error.exportDatabase');

    const zip = new File(folder, ZIP_NAME);
    await zip.write(zipSync(archive));
    await shareAsync(zip.uri, { mimeType: 'application/zip', dialogTitle: 'OpenHoop' });
    return { databaseIncluded, tables: EXPORT_TABLES.length };
  } finally {
    removeFolder(folder);
  }
}

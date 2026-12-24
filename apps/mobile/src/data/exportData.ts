import { copySchemaVersion, exportFiles } from '@openhoop/core';
import type { ExportTable, SampleMonth, Store } from '@openhoop/core';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { strToU8 } from 'fflate';

import { exportFolderName, isExportFolder, isSafeSqlPath, uriToPath } from '@/lib/paths';

import { AppError } from './errors';
import type { AppStore } from './appStore';
import { nativeEntryDeflater, nativeFileChecksum, type ProbeFile } from './zipCodec';
import { zipStream, type ByteReader, type FileChecksum, type ZipStream } from './zipStream';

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

function openReader(file: File): ByteReader {
  const handle = file.open(FileMode.ReadOnly);
  return { read: (length) => handle.readBytes(length), close: () => handle.close() };
}

const PROBE_FILE_BYTES = 4_099;

function probeFileIn(folder: Directory): () => ProbeFile {
  return () => {
    const bytes = new Uint8Array(PROBE_FILE_BYTES);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + (i >>> 7)) & 0xff;
    const file = new File(folder, 'checksum-probe.bin');
    file.create({ overwrite: true });
    file.writeSync(bytes);
    return { uri: file.uri, bytes };
  };
}

function checksumOf(file: File, folder: Directory): FileChecksum {
  return () => nativeFileChecksum(file.uri, probeFileIn(folder));
}

async function addText(zip: ZipStream, name: string, parts: (onPart: TextSink) => Promise<void>, beforePart: () => void = () => undefined): Promise<void> {
  await zip.addDeflated(name, (onPart) =>
    parts((text) => {
      beforePart();
      return onPart(strToU8(text));
    }),
  );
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

export const DAYS_FILE_NAME = 'openhoop_days.json';

export async function shareTextFile(name: string, text: string, mimeType: string): Promise<void> {
  if (!(await isAvailableAsync())) throw new AppError('error.shareUnavailable');
  removeLeftoverExports();
  const folder = new Directory(Paths.cache, exportFolderName(new Date()));
  folder.create({ intermediates: true, overwrite: true });
  try {
    const file = new File(folder, name);
    file.create({ overwrite: true });
    await file.write(text);
    await shareAsync(file.uri, { mimeType, dialogTitle: 'OpenHoop' });
  } finally {
    removeFolder(folder);
  }
}

/** 'kept' is a database this phone set aside, as it is: still locked with this phone's key. */
export type ExportContent = 'all' | 'csv' | 'json' | 'database' | 'sessions' | 'kept';

export type TextSink = (text: string) => Promise<void>;
export type RowCounter = (rows: number) => void;
/** Hands a table over in parts, so no single read or write has to hold the whole of a large table. */
export type TableParts = (store: Store, table: ExportTable, onPart: TextSink, pageRows?: number, onRows?: RowCounter, month?: SampleMonth | null) => Promise<void>;
export type RowEstimate = (store: Store, table: ExportTable) => Promise<number>;

/** 'tables' moves with the rows written; the database copy is one step that cannot tell how far it is. */
export type ExportStep = 'tables' | 'database';

export interface ExportStepProgress {
  step: ExportStep;
  fraction: number | null;
}

export class ExportCancelledError extends Error {
  constructor() {
    super('The export was cancelled');
    this.name = 'ExportCancelledError';
  }
}

export interface ExportOptions {
  content?: ExportContent;
  jsonFor?: TableParts;
  keptFiles?: readonly File[];
  /** Written before everything else, so a reader finds them without going through the whole zip. */
  firstFiles?: Readonly<Record<string, string>>;
  estimate?: RowEstimate;
  /** Called when the step or the whole percentage changes, and with null once the zip is ready to share. */
  onProgress?: (progress: ExportStepProgress | null) => void;
  signal?: AbortSignal;
}

/** Passes progress on only when it would show differently, so a large table does not redraw the screen per page. */
export function progressReporter(onProgress: (progress: ExportStepProgress) => void): (progress: ExportStepProgress) => void {
  let last: { step: ExportStep; percent: number | null } | null = null;
  return (progress) => {
    const percent = progress.fraction === null ? null : Math.floor(Math.min(Math.max(progress.fraction, 0), 1) * 100);
    if (last?.step === progress.step && last.percent === percent) return;
    last = { step: progress.step, percent };
    onProgress({ step: progress.step, fraction: percent === null ? null : percent / 100 });
  };
}

function tablePartsFor(content: ExportContent, csvFor: TableParts, jsonFor: TableParts | undefined): { parts: TableParts; extension: string } | null {
  if (content === 'all' || content === 'csv') return { parts: csvFor, extension: 'csv' };
  if (content === 'json' && jsonFor !== undefined) return { parts: jsonFor, extension: 'json' };
  return null;
}

async function totalRows(app: AppStore, estimate: RowEstimate | undefined): Promise<number> {
  if (estimate === undefined) return 0;
  let total = 0;
  for (const table of EXPORT_TABLES) total += await estimate(app.store, table);
  return total;
}

export interface ExportSummary {
  databaseIncluded: boolean;
  tables: number;
}

export async function exportAll(
  app: AppStore,
  csvFor: TableParts,
  extraFiles: Readonly<Record<string, string>> = {},
  options: ExportOptions = {},
): Promise<ExportSummary> {
  const content = options.content ?? 'all';
  const stopIfCancelled = (): void => {
    if (options.signal?.aborted === true) throw new ExportCancelledError();
  };
  const report = progressReporter((progress) => options.onProgress?.(progress));
  if (!(await isAvailableAsync())) throw new AppError('error.shareUnavailable');
  removeLeftoverExports();
  const folder = new Directory(Paths.cache, exportFolderName(new Date()));
  folder.create({ intermediates: true, overwrite: true });
  try {
    const kept = content === 'kept' ? (options.keptFiles ?? []) : [];
    if (content === 'kept' && kept.length === 0) throw new AppError('error.exportDatabase');

    const zipFile = new File(folder, ZIP_NAME);
    zipFile.create({ overwrite: true });
    const output = zipFile.open(FileMode.WriteOnly);
    let databaseIncluded = false;
    try {
      const zip = zipStream((chunk) => output.writeBytes(chunk), new Date(), nativeEntryDeflater);
      for (const [name, text] of Object.entries(options.firstFiles ?? {})) await addText(zip, name, (onPart) => onPart(text));
      const tables = tablePartsFor(content, csvFor, options.jsonFor);
      if (tables !== null) {
        stopIfCancelled();
        const total = await totalRows(app, options.estimate);
        let done = 0;
        const fraction = (): number | null => (total > 0 ? Math.min(done / total, 1) : null);
        report({ step: 'tables', fraction: fraction() });
        for (const table of EXPORT_TABLES) {
          const onRows: RowCounter = (rows) => {
            done += rows;
            report({ step: 'tables', fraction: fraction() });
          };
          for (const { name, month } of await exportFiles(app.store, table)) {
            await addText(zip, `${name}.${tables.extension}`, (onPart) => tables.parts(app.store, table, onPart, undefined, onRows, month), stopIfCancelled);
          }
        }
      }
      if (kept.length > 0) report({ step: 'database', fraction: null });
      for (const file of kept) {
        stopIfCancelled();
        await zip.addStored(`kept/${file.name}`, () => openReader(file), checksumOf(file, folder));
      }
      if (content !== 'database' && content !== 'kept') {
        for (const [name, text] of Object.entries(extraFiles)) await addText(zip, name, (onPart) => onPart(text));
      }
      if (content === 'all' || content === 'database') {
        stopIfCancelled();
        report({ step: 'database', fraction: null });
        const plaintext = new File(folder, PLAINTEXT_NAME);
        databaseIncluded = await writePlaintextCopy(app, plaintext);
        stopIfCancelled();
        if (databaseIncluded) {
          await zip.addStored(PLAINTEXT_NAME, () => openReader(plaintext), checksumOf(plaintext, folder));
          plaintext.delete();
        }
      }
      if (content === 'database' && !databaseIncluded) throw new AppError('error.exportDatabase');
      await zip.finish();
    } catch (error) {
      try {
        output.close();
      } catch {
        // the error that stopped the zip is the one worth reporting
      }
      throw error;
    }
    output.close();

    stopIfCancelled();
    options.onProgress?.(null);
    await shareAsync(zipFile.uri, { mimeType: 'application/zip', dialogTitle: 'OpenHoop' });
    return { databaseIncluded, tables: EXPORT_TABLES.length };
  } finally {
    removeFolder(folder);
  }
}

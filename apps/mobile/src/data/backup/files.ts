import { getDocumentAsync } from 'expo-document-picker';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';

import { isIos } from '@/lib/platform';
import { uriToPath } from '@/lib/paths';

import { saveDonationParts } from '../donation/files';
import type { DatabaseFolder } from './databaseFiles';
import type { BackupFiles, SaveResult } from './flow';
import { EXPORTED_DATABASE, HEADER_BYTES, extractDatabase, sourceKind } from './source';
import type { BackupFile, PickedFile } from './state';

const BACKUP_PREFIX = 'openhoop-backup-';
const KEPT_COPY = 'kept.db';
const RESTORE_PREFIX = 'openhoop-restore-';
const PICKED_NAME = 'picked';
const MIME = 'application/octet-stream';

export function removeLeftoverBackups(): void {
  for (const entry of new Directory(Paths.cache).list()) {
    if (entry instanceof Directory && (entry.name.startsWith(BACKUP_PREFIX) || entry.name.startsWith(RESTORE_PREFIX))) entry.delete();
  }
}

export function folderOf(directory: Directory): DatabaseFolder {
  return {
    names: () => (directory.exists ? directory.list().flatMap((entry) => (entry instanceof File ? [entry.name] : [])) : []),
    remove: (name) => {
      const file = new File(directory, name);
      if (file.exists) file.delete();
    },
    rename: (from, to) => new File(directory, from).rename(to),
  };
}

function workspace(prefix: string): Directory {
  const folder = new Directory(Paths.cache, `${prefix}${Date.now()}`);
  folder.create({ intermediates: true, overwrite: true });
  return folder;
}

async function described(file: File, name: string, folder: Directory): Promise<PickedFile> {
  const bytes = file.size ?? 0;
  const handle = file.open(FileMode.ReadOnly);
  try {
    return { name, path: uriToPath(file.uri), folderUri: folder.uri, bytes, kind: sourceKind(await handle.readBytes(HEADER_BYTES), bytes) };
  } finally {
    handle.close();
  }
}

/** SQLite needs a file of its own, so the picked file is copied into a folder that is emptied again. */
async function pick(): Promise<PickedFile | null> {
  const result = await getDocumentAsync({ type: '*/*', multiple: false, copyToCacheDirectory: true });
  const asset = result.canceled ? undefined : result.assets[0];
  if (asset === undefined) return null;
  const copy = new File(asset.uri);
  const folder = workspace(RESTORE_PREFIX);
  try {
    const target = new File(folder, PICKED_NAME);
    await copy.move(target);
    return await described(new File(folder, PICKED_NAME), asset.name, folder);
  } catch (error) {
    if (copy.exists) copy.delete();
    folder.delete();
    throw error;
  }
}

/** The kept database and its logs, copied under one name so SQLite finds the logs; the kept files stay as they are. */
export async function copyKept(shelf: Directory, name: string): Promise<PickedFile> {
  const folder = workspace(RESTORE_PREFIX);
  try {
    let bytes = 0;
    for (const suffix of ['', '-wal', '-shm']) {
      const source = new File(shelf, `${name}${suffix}`);
      if (!source.exists) continue;
      bytes += source.size ?? 0;
      await source.copy(new File(folder, `${KEPT_COPY}${suffix}`));
    }
    const main = new File(folder, KEPT_COPY);
    if (!main.exists) throw new Error('The kept database is gone');
    return { name, path: uriToPath(main.uri), folderUri: folder.uri, bytes, kind: 'kept' };
  } catch (error) {
    folder.delete();
    throw error;
  }
}

export async function unzip(picked: PickedFile, maxBytes: number): Promise<PickedFile | null> {
  const folder = new Directory(picked.folderUri);
  const zip = new File(folder, PICKED_NAME);
  const target = new File(folder, EXPORTED_DATABASE);
  target.create({ overwrite: true });
  const input = zip.open(FileMode.ReadOnly);
  const output = target.open(FileMode.WriteOnly);
  let found = false;
  try {
    found = await extractDatabase({ read: (length) => input.readBytes(length) }, { write: (bytes) => output.writeBytes(bytes) }, maxBytes);
  } finally {
    input.close();
    output.close();
    if (!found && target.exists) target.delete();
  }
  zip.delete();
  return found ? described(target, picked.name, folder) : null;
}

async function save(file: BackupFile): Promise<SaveResult> {
  const outcome = await saveDonationParts(new Directory(file.folderUri), [file.name], null, isIos() ? 'ios' : 'android', MIME);
  return outcome.kind === 'shareEach' ? 'failed' : outcome.kind;
}

async function share(file: BackupFile): Promise<void> {
  if (!(await isAvailableAsync())) throw new Error('Sharing is not available on this device');
  await shareAsync(new File(new Directory(file.folderUri), file.name).uri, { mimeType: MIME, UTI: 'public.data', dialogTitle: file.name });
}

export const phoneBackupFiles: BackupFiles = {
  create: (name) => {
    const folder = workspace(BACKUP_PREFIX);
    return { path: uriToPath(new File(folder, name).uri), folderUri: folder.uri };
  },
  bytes: (path) => new File(`file://${path}`).size ?? 0,
  pick,
  unzip,
  save,
  share,
  remove: (folderUri) => {
    const folder = new Directory(folderUri);
    if (folder.exists) folder.delete();
  },
  freeBytes: () => Paths.availableDiskSpace,
};

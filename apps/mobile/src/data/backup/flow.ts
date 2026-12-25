import { BackupError, type SqlDriver } from '@openhoop/core';

import { DatabaseKeyNotKeptError } from '../databaseKey';
import { needsPairingAgain } from './bandIdentity';
import { KEEP_KEY, planKeeping, serializeKeep, type KeepItem } from './keptDatabases';
import { cleanPassphrase, newPassphraseProblem, openablePassphrase } from './passphrase';
import { hasRoomFor, inspectSource, restoreFrom, roomFor, type RestoreHost, type RestoreSource } from './restore';
import { phoneBoundSettings } from './settings';
import { MAX_DATABASE_BYTES, ZipLimitError, type SourceKind } from './source';
import {
  IDLE_BACKUP,
  REPLACE_ALL_DATA,
  type BackupActions,
  type BackupFile,
  type BackupState,
  type CopyFailure,
  type CopySummary,
  type CopyWork,
  type DataSummary,
  type KeptDatabase,
  type PickedFile,
  type RestoreFailure,
  type RestoreWork,
} from './state';
import { writeBackup } from './write';

export type SaveResult = 'saved' | 'cancelled' | 'failed';

export interface BackupFiles {
  create(name: string): { path: string; folderUri: string };
  bytes(path: string): number;
  pick(): Promise<PickedFile | null>;
  /** The database inside an export zip, written beside it; null when the zip holds none. Throws ZipLimitError past maxBytes, leaving nothing behind. */
  unzip(file: PickedFile, maxBytes: number): Promise<PickedFile | null>;
  save(file: BackupFile): Promise<SaveResult>;
  share(file: BackupFile): Promise<void>;
  remove(folderUri: string): void;
  freeBytes(): number;
}

export interface KeptHost {
  list(): KeptDatabase[];
  /** Every file on the shelf, to name a new kept database. */
  shelfNames(): string[];
  remove(name: string): boolean;
  /** The kept database and its logs copied into a folder of their own, so trying it never changes the kept file. */
  copy(name: string): Promise<PickedFile>;
  publish(kept: KeptDatabase[]): void;
}

export interface BackupHost {
  driver(): SqlDriver | null;
  exclusive<T>(task: () => Promise<T>): Promise<T>;
  /** Ends what may hold the band for long, before a restore waits for its turn. */
  settle(): Promise<void>;
  files: BackupFiles;
  restore: RestoreHost;
  databaseBytes(): Promise<number>;
  /** What the database in use holds; null when it cannot be read. */
  summary(): Promise<DataSummary | null>;
  currentBleId(): Promise<string | null>;
  installId(): Promise<string>;
  /** This phone's database key as SQLCipher takes it; it is only handed to the database. */
  deviceKey(): Promise<string>;
  kept: KeptHost;
  noteBackup(copy: CopySummary): Promise<void>;
  clearRestored(): Promise<void>;
  acceptRestoreUndone(): Promise<void>;
  setReminder(on: boolean): Promise<boolean>;
  nowS(): number;
  today(): string;
  publish(state: BackupState): void;
}

export function backupFileName(day: string): string {
  return `openhoop-backup-${/^\d{4}-\d{2}-\d{2}$/.test(day) ? day : 'copy'}.ohbackup`;
}

function failureOf(error: unknown, kind: SourceKind | 'kept', otherwise: RestoreFailure): RestoreFailure {
  if (error instanceof DatabaseKeyNotKeptError) return 'key-not-kept';
  if (kind === 'kept') return error instanceof BackupError && error.problem === 'too-new' ? 'too-new' : 'still-unreadable';
  if (!(error instanceof BackupError)) return otherwise;
  switch (error.problem) {
    case 'wrong-key':
      return kind === 'encrypted' ? 'wrong-passphrase' : 'not-a-backup';
    case 'not-openhoop':
      return 'not-a-backup';
    case 'too-new':
    case 'damaged':
      return error.problem;
  }
}

const NOTHING: DataSummary = { days: 0, firstDay: null, lastDay: null, lastSyncAt: null, workouts: 0 };

/** Keeps no passphrase between steps: each step that needs it is given it. */
export class BackupFlow implements BackupActions {
  private state: BackupState = IDLE_BACKUP;

  constructor(private readonly host: BackupHost) {}

  private publish(change: Partial<BackupState>): void {
    this.state = { ...this.state, ...change };
    this.host.publish(this.state);
  }

  private setCopy(copy: CopyWork, copyProblem: CopyFailure | null = null): void {
    this.publish({ copy, copyProblem });
  }

  private setRestore(restore: RestoreWork, restoreProblem: RestoreFailure | null = null): void {
    this.publish({ restore, restoreProblem });
  }

  private removeQuietly(folderUri: string): void {
    try {
      this.host.files.remove(folderUri);
    } catch {
      // the next start removes it
    }
  }

  private async sourceOf(file: PickedFile, passphrase: string | null): Promise<RestoreSource | null> {
    if (file.kind === 'plain') return { path: file.path, key: '' };
    if (file.kind === 'kept') return { path: file.path, key: await this.host.deviceKey() };
    const key = passphrase === null ? null : openablePassphrase(passphrase);
    return key === null ? null : { path: file.path, key };
  }

  private publishKept(): void {
    try {
      this.host.kept.publish(this.host.kept.list());
    } catch {
      // the list is read again on the next start
    }
  }

  /** With no database open, every database file here could not be opened, so a restore keeps them aside. */
  private keepPlan(): KeepItem[] | null | 'none' {
    if (this.host.driver() !== null) return 'none';
    try {
      return planKeeping(this.host.restore.folder.names(), this.host.kept.shelfNames(), this.host.today());
    } catch {
      return null;
    }
  }

  private restoreResting(): boolean {
    const { kind } = this.state.restore;
    return kind === 'idle' || kind === 'chosen' || kind === 'confirm';
  }

  async make(passphrase: string, repeated: string): Promise<void> {
    const before = this.state.copy;
    if (before.kind === 'making' || this.state.restore.kind === 'restoring') return;
    const problem = newPassphraseProblem(passphrase, repeated);
    if (problem !== null) return this.setCopy(before, problem);
    const driver = this.host.driver();
    if (driver === null) return this.setCopy(before, 'no-database');
    if (before.kind === 'made') this.removeQuietly(before.file.folderUri);
    this.setCopy({ kind: 'making', days: 0 });
    let folderUri: string | null = null;
    try {
      const done = await this.host.exclusive(async (): Promise<BackupFile | null> => {
        if (!hasRoomFor(await this.host.databaseBytes(), this.host.files.freeBytes())) return null;
        const contents = (await this.host.summary()) ?? NOTHING;
        this.setCopy({ kind: 'making', days: contents.days });
        const madeAt = this.host.nowS();
        const name = backupFileName(this.host.today());
        const target = this.host.files.create(name);
        folderUri = target.folderUri;
        await writeBackup(driver, target.path, cleanPassphrase(passphrase), madeAt, await this.host.installId());
        return { name, path: target.path, folderUri: target.folderUri, bytes: this.host.files.bytes(target.path), madeAt, contents };
      });
      if (done === null) this.setCopy({ kind: 'idle' }, 'no-room');
      else this.setCopy({ kind: 'made', file: done, saved: false, shared: false });
    } catch {
      if (folderUri !== null) this.removeQuietly(folderUri);
      this.setCopy({ kind: 'idle' }, 'cannot-make');
    }
  }

  private async savedAway(file: BackupFile): Promise<void> {
    const { days, firstDay, lastDay } = file.contents;
    await this.host.noteBackup({ madeAt: file.madeAt, bytes: file.bytes, days, firstDay, lastDay }).catch(() => undefined);
    const { copy } = this.state;
    if (copy.kind === 'made' && copy.file === file) this.setCopy({ ...copy, saved: true });
  }

  async save(): Promise<void> {
    const { copy } = this.state;
    if (copy.kind !== 'made') return;
    const result = await this.host.files.save(copy.file).catch((): SaveResult => 'failed');
    if (result === 'saved') await this.savedAway(copy.file);
    else if (result === 'failed') this.setCopy(copy, 'cannot-save');
  }

  async share(): Promise<void> {
    const { copy } = this.state;
    if (copy.kind !== 'made') return;
    try {
      await this.host.files.share(copy.file);
    } catch {
      return this.setCopy(copy, 'cannot-share');
    }
    const now = this.state.copy;
    if (now.kind === 'made' && now.file === copy.file) this.setCopy({ ...now, shared: true });
  }

  discardCopy(): void {
    const { copy } = this.state;
    if (copy.kind === 'making') return;
    if (copy.kind === 'made') this.removeQuietly(copy.file.folderUri);
    this.setCopy({ kind: 'idle' });
  }

  async choose(): Promise<void> {
    if (!this.restoreResting()) return;
    const before = this.state.restore;
    this.setRestore({ kind: 'picking' });
    let picked: PickedFile | null;
    try {
      picked = await this.host.files.pick();
    } catch {
      return this.setRestore(before, 'cannot-read');
    }
    if (picked === null) return this.setRestore(before);
    if ('file' in before) this.removeQuietly(before.file.folderUri);
    const file = await this.unpacked(picked);
    if (file === null) return;
    this.setRestore({ kind: 'chosen', file, needsPassphrase: file.kind === 'encrypted' });
  }

  private async unpacked(picked: PickedFile): Promise<PickedFile | null> {
    const refuse = (problem: RestoreFailure): null => {
      this.removeQuietly(picked.folderUri);
      this.setRestore({ kind: 'idle' }, problem);
      return null;
    };
    if (picked.kind === 'plain' || picked.kind === 'encrypted' || picked.kind === 'kept') return picked;
    if (picked.kind === 'other') return refuse('not-a-backup');
    const room = roomFor(this.host.files.freeBytes());
    const limit = Math.min(MAX_DATABASE_BYTES, room);
    if (limit <= 0) return refuse('no-room');
    try {
      const inside = await this.host.files.unzip(picked, limit);
      return inside !== null && inside.kind === 'plain' ? inside : refuse('not-a-backup');
    } catch (error) {
      if (error instanceof ZipLimitError) return refuse(room < MAX_DATABASE_BYTES ? 'no-room' : 'not-a-backup');
      return refuse('cannot-read');
    }
  }

  async inspect(passphrase: string | null): Promise<void> {
    const { restore } = this.state;
    if (restore.kind !== 'chosen' && restore.kind !== 'confirm') return;
    const { file } = restore;
    const chosen: RestoreWork = { kind: 'chosen', file, needsPassphrase: file.kind === 'encrypted' };
    this.setRestore({ kind: 'inspecting', file });
    try {
      const source = await this.sourceOf(file, passphrase);
      if (source === null) return this.setRestore(chosen, 'wrong-passphrase');
      const contents = await inspectSource(this.host.restore, source);
      const otherPhone = file.kind !== 'kept' && (file.kind !== 'encrypted' || contents.installId !== (await this.host.installId()));
      const pairAgain = !contents.demo && contents.bandBleId !== null && (otherPhone || needsPairingAgain(await this.host.currentBleId(), contents.bandBleId));
      const current = await this.host.summary().catch(() => null);
      this.setRestore({ kind: 'confirm', file, contents, current, pairAgain, otherPhone });
    } catch (error) {
      this.setRestore(chosen, failureOf(error, file.kind, 'cannot-read'));
    }
  }

  async restore(passphrase: string | null, confirmation: typeof REPLACE_ALL_DATA): Promise<void> {
    const { restore } = this.state;
    if (restore.kind !== 'confirm' || confirmation !== REPLACE_ALL_DATA) return;
    if (this.state.copy.kind === 'making') return this.setRestore(restore, 'busy');
    const { file, contents, pairAgain, otherPhone } = restore;
    const source = await this.sourceOf(file, passphrase).catch(() => null);
    if (source === null) return this.setRestore(restore, file.kind === 'kept' ? 'still-unreadable' : 'wrong-passphrase');
    if (!hasRoomFor(file.bytes, this.host.files.freeBytes())) return this.setRestore(restore, 'no-room');
    const keep = this.keepPlan();
    if (keep === null) return this.setRestore(restore, 'kept-full');
    const keepSetting = keep === 'none' ? '' : serializeKeep(keep);
    this.setRestore({ kind: 'restoring', done: 0, total: 0 });
    try {
      await this.host.settle();
      const outcome = await this.host.exclusive(() =>
        restoreFrom(this.host.restore, {
          source,
          version: contents.version,
          patch: async (read) => {
            const changes = await phoneBoundSettings(read, { at: this.host.nowS(), contents, pairAgain, otherPhone });
            return { ...changes, set: { ...changes.set, [KEEP_KEY]: keepSetting } };
          },
          onProgress: (done, total) => this.setRestore({ kind: 'restoring', done, total }),
          onCommitted: () => {
            this.removeQuietly(file.folderUri);
            this.setRestore({ kind: 'restarting' });
          },
        }),
      );
      this.setRestore({ kind: outcome });
    } catch (error) {
      this.setRestore(restore, failureOf(error, file.kind, 'restore-failed'));
    }
  }

  cancelRestore(): void {
    if (!this.restoreResting()) return;
    const { restore } = this.state;
    if ('file' in restore) this.removeQuietly(restore.file.folderUri);
    this.setRestore({ kind: 'idle' });
  }

  clearRestored(): Promise<void> {
    return this.host.clearRestored();
  }

  acceptRestoreUndone(): Promise<void> {
    return this.host.acceptRestoreUndone();
  }

  setReminder(on: boolean): Promise<boolean> {
    return this.host.setReminder(on);
  }

  async tryKept(name: string): Promise<void> {
    if (!this.restoreResting()) return;
    const before = this.state.restore;
    let entry: KeptDatabase | undefined;
    try {
      entry = this.host.kept.list().find((kept) => kept.name === name);
    } catch {
      entry = undefined;
    }
    if (entry === undefined) return this.setRestore(before, 'cannot-read');
    if (!hasRoomFor(entry.bytes, this.host.files.freeBytes())) return this.setRestore(before, 'no-room');
    this.setRestore({ kind: 'picking' });
    let file: PickedFile;
    try {
      file = await this.host.kept.copy(name);
    } catch {
      return this.setRestore(before, 'cannot-read');
    }
    if ('file' in before) this.removeQuietly(before.file.folderUri);
    this.setRestore({ kind: 'chosen', file, needsPassphrase: false });
    await this.inspect(null);
  }

  async deleteKept(name: string): Promise<boolean> {
    let removed: boolean;
    try {
      removed = this.host.kept.remove(name);
    } catch {
      removed = false;
    }
    this.publishKept();
    return removed;
  }
}

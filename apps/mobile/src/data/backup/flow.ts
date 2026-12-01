import { BackupError, type BackupContents, type SqlDriver } from '@openhoop/core';

import { needsPairingAgain } from './bandIdentity';
import { newPassphraseProblem, cleanPassphrase, openablePassphrase, type PassphraseProblem } from './passphrase';
import { hasRoomFor, inspectSource, restoreFrom, type RestoreHost, type RestoreSource } from './restore';
import { phoneBoundSettings } from './settings';
import type { SourceKind } from './source';
import { writeBackup } from './write';

export interface BackupFile {
  name: string;
  path: string;
  folderUri: string;
  bytes: number;
  madeAt: number;
}

export interface PickedFile {
  name: string;
  path: string;
  folderUri: string;
  bytes: number;
  kind: SourceKind;
}

export type SaveResult = 'saved' | 'cancelled' | 'failed';

export interface BackupFiles {
  create(name: string): { path: string; folderUri: string };
  bytes(path: string): number;
  pick(): Promise<PickedFile | null>;
  /** The database inside an export zip, written beside it; null when the zip holds none. */
  unzip(file: PickedFile): Promise<PickedFile | null>;
  save(file: BackupFile): Promise<SaveResult>;
  share(file: BackupFile): Promise<void>;
  remove(folderUri: string): void;
  freeBytes(): number;
}

export interface BackupHost {
  driver(): SqlDriver | null;
  exclusive<T>(task: () => Promise<T>): Promise<T>;
  /** Ends what may hold the band for long, before a restore waits for its turn. */
  settle(): Promise<void>;
  files: BackupFiles;
  restore: RestoreHost;
  databaseBytes(): Promise<number>;
  currentBleId(): Promise<string | null>;
  noteBackup(madeAt: number): Promise<void>;
  clearRestored(): Promise<void>;
  nowS(): number;
  today(): string;
  publish(state: BackupState): void;
}

export type BackupWork =
  | { kind: 'idle' }
  | { kind: 'making' }
  | { kind: 'made'; file: BackupFile; saved: boolean }
  | { kind: 'picking' }
  | { kind: 'chosen'; file: PickedFile; needsPassphrase: boolean }
  | { kind: 'inspecting'; file: PickedFile }
  | { kind: 'confirm'; file: PickedFile; contents: BackupContents; pairAgain: boolean }
  | { kind: 'restoring'; done: number; total: number }
  | { kind: 'restarting' }
  | { kind: 'restart-needed' };

export type BackupFailure =
  | PassphraseProblem
  | 'no-database'
  | 'no-room'
  | 'cannot-make'
  | 'cannot-save'
  | 'cannot-share'
  | 'cannot-read'
  | 'not-a-backup'
  | 'wrong-passphrase'
  | 'damaged'
  | 'too-new'
  | 'restore-failed';

export interface BackupState {
  work: BackupWork;
  problem: BackupFailure | null;
}

export const IDLE_BACKUP: BackupState = { work: { kind: 'idle' }, problem: null };
export const REPLACE_ALL_DATA = 'replace-all-data';

export interface BackupActions {
  make(passphrase: string, repeated: string): Promise<void>;
  save(): Promise<void>;
  share(): Promise<void>;
  choose(): Promise<void>;
  inspect(passphrase: string | null): Promise<void>;
  /** The last step: a screen asks the wearer to confirm in words before it passes the constant. */
  restore(passphrase: string | null, confirmation: typeof REPLACE_ALL_DATA): Promise<void>;
  cancel(): void;
  /** The wearer has read what a finished restore brought back. */
  clearRestored(): Promise<void>;
}

export function backupFileName(day: string): string {
  return `openhoop-backup-${/^\d{4}-\d{2}-\d{2}$/.test(day) ? day : 'copy'}.ohbackup`;
}

function failureOf(error: unknown, kind: SourceKind, otherwise: BackupFailure): BackupFailure {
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

/** Keeps no passphrase between steps: each step that needs it is given it. */
export class BackupFlow implements BackupActions {
  private state: BackupState = IDLE_BACKUP;

  constructor(private readonly host: BackupHost) {}

  private set(work: BackupWork, problem: BackupFailure | null = null): void {
    this.state = { work, problem };
    this.host.publish(this.state);
  }

  private fail(problem: BackupFailure): void {
    this.set(this.state.work, problem);
  }

  private removeFolder(): void {
    const { work } = this.state;
    if (!('file' in work)) return;
    try {
      this.host.files.remove(work.file.folderUri);
    } catch {
      // the next start removes it
    }
  }

  private sourceOf(file: PickedFile, passphrase: string | null): RestoreSource | null {
    if (file.kind === 'plain') return { path: file.path, key: '' };
    const key = passphrase === null ? null : openablePassphrase(passphrase);
    return key === null ? null : { path: file.path, key };
  }

  private restingStep(): boolean {
    return this.state.work.kind === 'idle' || this.state.work.kind === 'made' || this.state.work.kind === 'chosen' || this.state.work.kind === 'confirm';
  }

  async make(passphrase: string, repeated: string): Promise<void> {
    if (!this.restingStep()) return;
    const problem = newPassphraseProblem(passphrase, repeated);
    if (problem !== null) return this.fail(problem);
    const driver = this.host.driver();
    if (driver === null) return this.fail('no-database');
    this.removeFolder();
    this.set({ kind: 'making' });
    let folderUri: string | null = null;
    try {
      const done = await this.host.exclusive(async (): Promise<BackupFile | null> => {
        if (!hasRoomFor(await this.host.databaseBytes(), this.host.files.freeBytes())) return null;
        const madeAt = this.host.nowS();
        const name = backupFileName(this.host.today());
        const target = this.host.files.create(name);
        folderUri = target.folderUri;
        await writeBackup(driver, target.path, cleanPassphrase(passphrase), madeAt);
        return { name, path: target.path, folderUri: target.folderUri, bytes: this.host.files.bytes(target.path), madeAt };
      });
      if (done === null) this.set({ kind: 'idle' }, 'no-room');
      else this.set({ kind: 'made', file: done, saved: false });
    } catch {
      if (folderUri !== null) this.removeQuietly(folderUri);
      this.set({ kind: 'idle' }, 'cannot-make');
    }
  }

  private removeQuietly(folderUri: string): void {
    try {
      this.host.files.remove(folderUri);
    } catch {
      // the next start removes it
    }
  }

  private async handedOver(file: BackupFile): Promise<void> {
    await this.host.noteBackup(file.madeAt).catch(() => undefined);
    const { work } = this.state;
    if (work.kind === 'made' && work.file === file) this.set({ kind: 'made', file, saved: true });
  }

  async save(): Promise<void> {
    const { work } = this.state;
    if (work.kind !== 'made') return;
    const result = await this.host.files.save(work.file).catch((): SaveResult => 'failed');
    if (result === 'saved') await this.handedOver(work.file);
    else if (result === 'failed') this.fail('cannot-save');
  }

  async share(): Promise<void> {
    const { work } = this.state;
    if (work.kind !== 'made') return;
    try {
      await this.host.files.share(work.file);
    } catch {
      return this.fail('cannot-share');
    }
    await this.handedOver(work.file);
  }

  async choose(): Promise<void> {
    if (!this.restingStep()) return;
    const before = this.state.work;
    this.set({ kind: 'picking' });
    let picked: PickedFile | null;
    try {
      picked = await this.host.files.pick();
    } catch {
      return this.set(before, 'cannot-read');
    }
    if (picked === null) return this.set(before);
    if ('file' in before) this.removeQuietly(before.file.folderUri);
    const file = await this.unpacked(picked);
    if (file === null) return;
    this.set({ kind: 'chosen', file, needsPassphrase: file.kind === 'encrypted' });
  }

  private async unpacked(picked: PickedFile): Promise<PickedFile | null> {
    const refuse = (problem: BackupFailure): null => {
      this.removeQuietly(picked.folderUri);
      this.set({ kind: 'idle' }, problem);
      return null;
    };
    if (picked.kind === 'plain' || picked.kind === 'encrypted') return picked;
    if (picked.kind === 'other') return refuse('not-a-backup');
    if (!hasRoomFor(picked.bytes, this.host.files.freeBytes())) return refuse('no-room');
    try {
      const inside = await this.host.files.unzip(picked);
      return inside !== null && inside.kind === 'plain' ? inside : refuse('not-a-backup');
    } catch {
      return refuse('cannot-read');
    }
  }

  async inspect(passphrase: string | null): Promise<void> {
    const { work } = this.state;
    if (work.kind !== 'chosen' && work.kind !== 'confirm') return;
    const { file } = work;
    const chosen: BackupWork = { kind: 'chosen', file, needsPassphrase: file.kind === 'encrypted' };
    const source = this.sourceOf(file, passphrase);
    if (source === null) return this.set(chosen, 'wrong-passphrase');
    this.set({ kind: 'inspecting', file });
    try {
      const contents = await inspectSource(this.host.restore, source);
      const pairAgain = !contents.demo && needsPairingAgain(await this.host.currentBleId(), contents.bandBleId);
      this.set({ kind: 'confirm', file, contents, pairAgain });
    } catch (error) {
      this.set(chosen, failureOf(error, file.kind, 'cannot-read'));
    }
  }

  async restore(passphrase: string | null, confirmation: typeof REPLACE_ALL_DATA): Promise<void> {
    const { work } = this.state;
    if (work.kind !== 'confirm' || confirmation !== REPLACE_ALL_DATA) return;
    const { file, contents, pairAgain } = work;
    const source = this.sourceOf(file, passphrase);
    if (source === null) return this.fail('wrong-passphrase');
    if (!hasRoomFor(file.bytes, this.host.files.freeBytes())) return this.fail('no-room');
    this.set({ kind: 'restoring', done: 0, total: 0 });
    try {
      await this.host.settle();
      const outcome = await this.host.exclusive(() =>
        restoreFrom(this.host.restore, {
          source,
          version: contents.version,
          patch: (read) => phoneBoundSettings(read, { note: { at: this.host.nowS(), days: contents.days }, pairAgain }),
          onProgress: (done, total) => this.set({ kind: 'restoring', done, total }),
          onCommitted: () => {
            this.removeQuietly(file.folderUri);
            this.set({ kind: 'restarting' });
          },
        }),
      );
      this.set({ kind: outcome });
    } catch (error) {
      this.set(work, failureOf(error, file.kind, 'restore-failed'));
    }
  }

  cancel(): void {
    if (!this.restingStep()) return;
    this.removeFolder();
    this.set({ kind: 'idle' });
  }

  clearRestored(): Promise<void> {
    return this.host.clearRestored();
  }
}

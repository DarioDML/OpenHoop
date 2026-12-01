import type { BackupContents } from '@openhoop/core';

import type { PassphraseProblem } from './passphrase';
import type { RestoredNote } from './settings';
import type { SourceKind } from './source';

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

export interface BackupView {
  state: BackupState;
  /** When the newest backup file was saved or shared. */
  lastAt: number | null;
  /** The history was restored from another phone and the band has not been paired on this one. */
  pairAgain: boolean;
  restored: RestoredNote | null;
  /** A restored database could not be opened, so the one from before the restore is in use. */
  restoreUndone: boolean;
}

export const NO_BACKUP: BackupView = { state: IDLE_BACKUP, lastAt: null, pairAgain: false, restored: null, restoreUndone: false };

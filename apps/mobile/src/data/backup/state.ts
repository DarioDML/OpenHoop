import type { BackupContents } from '@openhoop/core';

import type { PassphraseProblem } from './passphrase';
import type { SourceKind } from './source';

/** What a database holds, as a screen compares it: days, their span, workouts and the newest sync. */
export type DataSummary = Pick<BackupContents, 'days' | 'firstDay' | 'lastDay' | 'lastSyncAt' | 'workouts'>;

export interface CopySummary {
  madeAt: number;
  bytes: number | null;
  days: number;
  firstDay: string | null;
  lastDay: string | null;
}

export interface BackupFile {
  name: string;
  path: string;
  folderUri: string;
  bytes: number;
  madeAt: number;
  contents: DataSummary;
}

export interface PickedFile {
  name: string;
  path: string;
  folderUri: string;
  bytes: number;
  /** 'kept' is a copy of a database this phone set aside; it opens with this phone's key. */
  kind: SourceKind | 'kept';
}

/** A database that could not be opened when a restore replaced it, kept until the wearer removes it. */
export interface KeptDatabase {
  name: string;
  day: string;
  bytes: number;
}

/** Making a copy and putting one back are separate, so a screen can copy this phone first and then restore. */
export type CopyWork =
  | { kind: 'idle' }
  /** SQLCipher copies in one step, so there is no percentage, only what is being copied. */
  | { kind: 'making'; days: number }
  /** Only a save counts: a share sheet does not say whether the file reached anywhere. */
  | { kind: 'made'; file: BackupFile; saved: boolean; shared: boolean };

export type RestoreWork =
  | { kind: 'idle' }
  | { kind: 'picking' }
  | { kind: 'chosen'; file: PickedFile; needsPassphrase: boolean }
  | { kind: 'inspecting'; file: PickedFile }
  /** The passphrase opened it; also the end of "check a copy", which then simply cancels. */
  | { kind: 'confirm'; file: PickedFile; contents: BackupContents; current: DataSummary | null; pairAgain: boolean; otherPhone: boolean }
  | { kind: 'restoring'; done: number; total: number }
  | { kind: 'restarting' }
  | { kind: 'restart-needed' };

export type CopyFailure = PassphraseProblem | 'no-database' | 'no-room' | 'cannot-make' | 'cannot-save' | 'cannot-share';

export type RestoreFailure =
  | 'no-room'
  | 'busy'
  | 'cannot-read'
  | 'not-a-backup'
  | 'wrong-passphrase'
  | 'damaged'
  | 'too-new'
  | 'restore-failed'
  /** The restore stopped, and the phone may not hold the key of the data in use any more. */
  | 'key-not-kept'
  /** A kept database still does not open. */
  | 'still-unreadable'
  /** Putting a copy back would keep a third unreadable database. */
  | 'kept-full';

export interface BackupState {
  copy: CopyWork;
  copyProblem: CopyFailure | null;
  restore: RestoreWork;
  restoreProblem: RestoreFailure | null;
}

export const IDLE_BACKUP: BackupState = { copy: { kind: 'idle' }, copyProblem: null, restore: { kind: 'idle' }, restoreProblem: null };
export const REPLACE_ALL_DATA = 'replace-all-data';

export interface BackupActions {
  make(passphrase: string, repeated: string): Promise<void>;
  save(): Promise<void>;
  share(): Promise<void>;
  /** Removes the made file from the app. */
  discardCopy(): void;
  choose(): Promise<void>;
  inspect(passphrase: string | null): Promise<void>;
  /** The last step: a screen asks the wearer to confirm in words before it passes the constant. */
  restore(passphrase: string | null, confirmation: typeof REPLACE_ALL_DATA): Promise<void>;
  cancelRestore(): void;
  /** The wearer has read what a finished restore brought back. */
  clearRestored(): Promise<void>;
  /** The wearer read that a restored database would not open; it is removed and the data in use stays. */
  acceptRestoreUndone(): Promise<void>;
  setReminder(on: boolean): Promise<boolean>;
  /** Opens a copy of a kept database the way a picked file opens; the kept file itself is never changed. */
  tryKept(name: string): Promise<void>;
  deleteKept(name: string): Promise<boolean>;
}

export interface RestoredNote {
  at: number;
  days: number;
  firstDay: string | null;
  lastDay: string | null;
}

export interface BackupView {
  state: BackupState;
  /** The newest copy that was saved or shared, with what it held. */
  lastCopy: CopySummary | null;
  /** The history was restored from another phone and the band has not been paired on this one. */
  pairAgain: boolean;
  restored: RestoredNote | null;
  /** A restored database could not be opened, so the one from before the restore is in use. */
  restoreUndone: boolean;
  /** The wearer's choice for a reminder when the last copy is old; null until chosen. */
  reminder: boolean | null;
  kept: KeptDatabase[];
}

export const NO_BACKUP: BackupView = { state: IDLE_BACKUP, lastCopy: null, pairAgain: false, restored: null, restoreUndone: false, reminder: null, kept: [] };

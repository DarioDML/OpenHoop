import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert, AppState, type AlertButton, type AppStateStatus } from 'react-native';

import type { SyncAttempt } from '@/data/backgroundSync/log';
import type { BackgroundSyncView } from '@/data/backgroundSync/view';
import { IDLE_BACKUP, NO_BACKUP, REPLACE_ALL_DATA, type BackupState, type BackupView, type KeptDatabase, type PickedFile } from '@/data/backup/state';
import type { BandEventView } from '@/data/types';
import { deviceTzOffsetS } from '@/lib/dates';
import { formatClock } from '@/lib/format';
import { isIos } from '@/lib/platform';

import { fixtureAppData, fixtureBackupActions, withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };
const mockParams: { mode?: string; then?: string } = {};

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
  Redirect: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/lib/platform', () => ({ isIos: jest.fn(() => false) }));
jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

import BackupScreen from '@/app/you/backup';
import CopyContentsScreen from '@/app/you/copy/contents';
import MakeCopyScreen from '@/app/you/copy/new';
import RestoreScreen from '@/app/you/copy/restore';
import ExportScreen from '@/app/you/export';
import { AutoSyncCard, syncLead, withOwnSyncs } from '@/ui/band/AutoSyncCard';
import { StorageProblemScreen } from '@/ui/StorageProblemScreen';

const NOW_S = Math.floor(Date.now() / 1000);
const HOUR_S = 3600;
const DAY_S = 24 * HOUR_S;

const ENCRYPTED: PickedFile = { name: 'openhoop-copy.db', path: '/cache/openhoop-copy.db', folderUri: 'content://folder', bytes: 4_000_000, kind: 'encrypted' };

function view(state: Partial<BackupState>, rest: Partial<BackupView> = {}): BackupView {
  return { ...NO_BACKUP, ...rest, state: { ...IDLE_BACKUP, ...state } };
}

function bandSettings() {
  return { ...fixtureAppData().settings, dataSource: 'band' as const };
}

function bandDevice() {
  return { ...fixtureAppData().device, name: 'Band' };
}

function daysFrom(first: number, count: number) {
  const base = fixtureAppData().days[0];
  if (base === undefined) throw new Error('the fixture has no days');
  return Array.from({ length: count }, (_, i) => ({ ...base, day: `2026-02-${String(first + i).padStart(2, '0')}` }));
}

const MADE_FILE = { name: 'openhoop-copy.db', path: '/cache/a.db', folderUri: '', bytes: 2_000_000, madeAt: NOW_S, contents: { days: 40, firstDay: '2026-01-01', lastDay: '2026-02-09', lastSyncAt: null, workouts: 5 } };

function sync(view: Partial<BackgroundSyncView>): BackgroundSyncView {
  return { available: true, on: true, lastSyncAt: null, last: null, failures: 0, nextTryAt: null, unrestrictedBattery: null, log: [], ...view };
}

beforeEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
  delete mockParams.mode;
  delete mockParams.then;
  jest.mocked(router.push).mockClear();
  jest.mocked(router.back).mockClear();
  jest.mocked(router.replace).mockClear();
  jest.mocked(isIos).mockReturnValue(false);
});

describe('copy page', () => {
  it('says there is no copy yet and opens the make page', async () => {
    await render(withAppData(<BackupScreen />));
    expect(screen.getByTestId('copy-age')).toHaveTextContent('You have no copy yet');
    expect(screen.getByTestId('backup-lead')).toHaveTextContent('Everything is on this phone only.', { exact: false });
    await fireEvent.press(screen.getByTestId('copy-make'));
    expect(router.push).toHaveBeenCalledWith('/you/copy/new');
  });

  it('shows the strip of days and what a copy holds on its own page', async () => {
    await render(withAppData(<BackupScreen />));
    expect(screen.getByTestId('copy-contents')).toHaveTextContent(/What is in a copy/);
    expect(screen.queryByTestId('copy-strip')).toBeNull();
    await screen.rerender(withAppData(<CopyContentsScreen />));
    expect(screen.getByTestId('copy-strip')).toBeTruthy();
    expect(screen.getByTestId('copy-in')).toBeTruthy();
    expect(screen.getByTestId('copy-out')).toBeTruthy();
    expect(screen.getByTestId('copy-lock')).toBeTruthy();
  });

  it('gives the age of the last copy and keeps the reminder switch', async () => {
    const setReminder = jest.fn(async () => true);
    const backup = view({}, { lastCopy: { madeAt: NOW_S - 3 * DAY_S, bytes: 1_000_000, days: 10, firstDay: '2026-01-01', lastDay: '2026-01-10' }, reminder: true });
    await render(withAppData(<BackupScreen />, 'en', { backup, backupActions: { ...fixtureBackupActions(), setReminder } }));
    expect(screen.getByTestId('copy-age')).toHaveTextContent('Your last copy is 3 days old');
    expect(screen.getByTestId('copy-make')).toHaveTextContent('Make a new copy');
    await fireEvent(screen.getByTestId('copy-remind'), 'valueChange', false);
    expect(setReminder).toHaveBeenCalledWith(false);
  });

  it('explains a restore that was undone and lets it go', async () => {
    const acceptRestoreUndone = jest.fn(async () => undefined);
    await render(withAppData(<BackupScreen />, 'en', { backup: view({}, { restoreUndone: true }), backupActions: { ...fixtureBackupActions(), acceptRestoreUndone } }));
    expect(screen.getByTestId('copy-undone')).toHaveTextContent(/could not be opened/);
    await fireEvent.press(screen.getByTestId('copy-undone-accept'));
    expect(acceptRestoreUndone).toHaveBeenCalled();
  });

  it('offers no new copy while the database cannot be read', async () => {
    await render(withAppData(<BackupScreen />, 'en', { storageProblem: { kind: 'unavailable' } }));
    expect(screen.queryByTestId('copy-make')).toBeNull();
    expect(screen.queryByTestId('copy-remind')).toBeNull();
    expect(screen.getByTestId('copy-restore')).toBeTruthy();
  });

  it('says one day in the singular on the strip', async () => {
    const backup = view({}, { lastCopy: { madeAt: NOW_S - DAY_S, bytes: 1_000_000, days: 1, firstDay: '2026-02-01', lastDay: '2026-02-01' } });
    await render(withAppData(<CopyContentsScreen />, 'en', { backup, days: daysFrom(1, 2) }));
    expect(screen.getByLabelText(/holds 1 day\. 1 day is only on this phone\.$/)).toBeTruthy();
    await screen.rerender(withAppData(<CopyContentsScreen />, 'nl', { backup, days: daysFrom(1, 2) }));
    expect(screen.getByLabelText(/bevat 1 dag\. 1 dag staat alleen op deze telefoon\.$/)).toBeTruthy();
  });

  it('says what a copy leaves out and that an unsaved copy goes at the next start', async () => {
    await render(withAppData(<CopyContentsScreen />));
    expect(screen.getByTestId('copy-out')).toHaveTextContent(/If needed, you pair it again\./);
    expect(screen.getByTestId('copy-lock')).toHaveTextContent(/A copy you do not save is deleted the next time OpenHoop starts\./);
  });

  it('holds at 360 dp with font scale 1.3 in Dutch', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<BackupScreen />, 'nl'));
    expect(screen.getByTestId('copy-age')).toHaveTextContent('Je hebt nog geen kopie');
    expect(screen.getByTestId('retention-segmented')).toBeTruthy();
    await screen.rerender(withAppData(<CopyContentsScreen />, 'nl'));
    expect(screen.getByTestId('copy-in')).toBeTruthy();
  });
});

describe('make a copy', () => {
  it('waits for a good passphrase, the same twice, and the promise it is stored', async () => {
    const make = jest.fn(async () => undefined);
    await render(withAppData(<MakeCopyScreen />, 'en', { backupActions: { ...fixtureBackupActions(), make } }));
    const go = screen.getByTestId('make-go');
    expect(go.props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('make-passphrase'), 'river lantern orbit copper');
    expect(screen.getByTestId('make-strength')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('make-repeat'), 'river lantern orbit');
    expect(screen.getByText('The two are not the same yet.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('make-repeat'), 'river lantern orbit copper');
    expect(screen.getByTestId('make-go').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('make-stored'));
    await fireEvent.press(screen.getByTestId('make-go'));
    expect(make).toHaveBeenCalledWith('river lantern orbit copper', 'river lantern orbit copper');
  });

  it('shows a day count while copying', async () => {
    await render(withAppData(<MakeCopyScreen />, 'en', { backup: view({ copy: { kind: 'making', days: 40 } }) }));
    expect(screen.getByTestId('make-busy')).toBeTruthy();
    expect(screen.getByTestId('make-days')).toHaveTextContent('Copying 40 days');
  });

  it('offers save, share and remove for a made copy', async () => {
    const save = jest.fn(async () => undefined);
    const discardCopy = jest.fn();
    await render(withAppData(<MakeCopyScreen />, 'en', { backup: view({ copy: { kind: 'made', file: MADE_FILE, saved: false, shared: false }, copyProblem: 'cannot-save' }), backupActions: { ...fixtureBackupActions(), save, discardCopy } }));
    expect(screen.getByTestId('make-file')).toHaveTextContent(/40 days/);
    expect(screen.getByTestId('make-problem')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('make-save'));
    expect(save).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('make-remove'));
    expect(discardCopy).toHaveBeenCalled();
  });

  it('says a shared copy may not have arrived and does not call it saved', async () => {
    await render(withAppData(<MakeCopyScreen />, 'en', { backup: view({ copy: { kind: 'made', file: MADE_FILE, saved: false, shared: true } }) }));
    expect(screen.getByTestId('make-ready-text')).toHaveTextContent(/^Shared\. Check that it arrived\./);
    expect(screen.queryByText('Saved. This is now your last copy.')).toBeNull();
  });

  it('goes back to the restore once the copy made for it is saved', async () => {
    mockParams.then = 'restore';
    await render(withAppData(<MakeCopyScreen />, 'en', { backup: view({ copy: { kind: 'made', file: MADE_FILE, saved: false, shared: true } }) }));
    expect(screen.queryByTestId('make-back-restore')).toBeNull();
    await screen.rerender(withAppData(<MakeCopyScreen />, 'en', { backup: view({ copy: { kind: 'made', file: MADE_FILE, saved: true, shared: true } }) }));
    await fireEvent.press(screen.getByTestId('make-back-restore'));
    expect(router.back).toHaveBeenCalled();
  });

  it('keeps password managers out and hides a shown passphrase when the app leaves the screen', async () => {
    const listeners: ((state: AppStateStatus) => void)[] = [];
    const addListener = jest.mocked(AppState.addEventListener);
    const original = addListener.getMockImplementation();
    addListener.mockImplementation((_type, listener) => {
      listeners.push(listener);
      return { remove: () => undefined };
    });
    try {
      await render(withAppData(<MakeCopyScreen />));
      const field = (): { secureTextEntry?: boolean; textContentType?: string; autoComplete?: string; importantForAutofill?: string } => screen.getByTestId('make-passphrase').props;
      expect(field()).toMatchObject({ secureTextEntry: true, textContentType: 'none', autoComplete: 'off', importantForAutofill: 'no' });
      await fireEvent.press(screen.getByTestId('make-passphrase-show'));
      expect(field().secureTextEntry).toBe(false);
      await act(async () => listeners.forEach((listener) => listener('background')));
      expect(field().secureTextEntry).toBe(true);
    } finally {
      addListener.mockImplementation(original ?? (() => ({ remove: () => undefined })));
    }
  });
});

describe('put a copy back', () => {
  const contents = { version: 1, demo: false, days: 30, workouts: 4, firstDay: '2026-01-01', lastDay: '2026-01-30', lastSyncAt: NOW_S - 2 * DAY_S, madeAt: NOW_S - DAY_S, installId: null, bandBleId: null };
  const current = { days: 2, workouts: 0, firstDay: '2026-02-01', lastDay: '2026-02-02', lastSyncAt: NOW_S - HOUR_S };

  it('asks for the passphrase and opens the chosen file', async () => {
    const inspect = jest.fn(async () => undefined);
    await render(withAppData(<RestoreScreen />, 'en', { backup: view({ restore: { kind: 'chosen', file: ENCRYPTED, needsPassphrase: true } }), backupActions: { ...fixtureBackupActions(), inspect } }));
    expect(screen.getByTestId('restore-file')).toHaveTextContent(/openhoop-copy\.db/);
    expect(screen.getByTestId('restore-open').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('restore-passphrase'), 'river lantern orbit copper');
    await fireEvent.press(screen.getByTestId('restore-open'));
    expect(inspect).toHaveBeenCalledWith('river lantern orbit copper');
  });

  it('says a wrong passphrase changed nothing', async () => {
    await render(withAppData(<RestoreScreen />, 'en', { backup: view({ restore: { kind: 'chosen', file: ENCRYPTED, needsPassphrase: true }, restoreProblem: 'wrong-passphrase' }) }));
    expect(screen.getByTestId('restore-problem-wrong-passphrase')).toHaveTextContent(/does not open it/);
    expect(screen.getByTestId('restore-open')).toHaveTextContent('Try again');
  });

  it('compares now and after and restores only after the confirmation', async () => {
    const restore = jest.fn(async () => undefined);
    const backup = view({ restore: { kind: 'confirm', file: ENCRYPTED, contents, current, pairAgain: true, otherPhone: true } });
    await render(withAppData(<RestoreScreen />, 'en', { backup, backupActions: { ...fixtureBackupActions(), restore }, days: daysFrom(1, 3) }));
    expect(within(screen.getByTestId('restore-row-days')).getByText('2')).toBeTruthy();
    expect(within(screen.getByTestId('restore-row-days')).getByText('30')).toBeTruthy();
    expect(screen.getByTestId('restore-warn')).toHaveTextContent(/The 2 days here now are replaced by what the copy holds\./);
    expect(screen.getByTestId('restore-warn-lost')).toHaveTextContent('3 days synced after this copy was made are lost. The band only gives what it has not sent yet.');
    expect(screen.getByTestId('restore-warn')).not.toHaveTextContent(/comes back/);
    expect(screen.getByTestId('restore-copy-first')).toBeTruthy();
    expect(screen.getByTestId('restore-go').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('restore-confirm'));
    expect(screen.getByTestId('restore-go').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('restore-passphrase'), 'river lantern orbit copper');
    await fireEvent.press(screen.getByTestId('restore-go'));
    expect(restore).toHaveBeenCalledWith('river lantern orbit copper', REPLACE_ALL_DATA);
  });

  it('says one lost day in the singular, and none when the copy is newest', async () => {
    const backup = view({ restore: { kind: 'confirm', file: ENCRYPTED, contents, current, pairAgain: false, otherPhone: false } });
    await render(withAppData(<RestoreScreen />, 'en', { backup, days: daysFrom(1, 1) }));
    expect(screen.getByTestId('restore-warn-lost')).toHaveTextContent(/^1 day synced after this copy was made is lost\./);
    await screen.rerender(withAppData(<RestoreScreen />, 'nl', { backup, days: [] }));
    expect(screen.getByTestId('restore-warn-lost')).toHaveTextContent(/^Geen dag hier is nieuwer dan de kopie\./);
  });

  it('says the unreadable data here is kept aside, not deleted', async () => {
    const backup = view({ restore: { kind: 'confirm', file: ENCRYPTED, contents, current: null, pairAgain: false, otherPhone: false } });
    await render(withAppData(<RestoreScreen />, 'en', { backup, storageProblem: { kind: 'unavailable' } }));
    expect(screen.getByTestId('restore-warn-unreadable')).toHaveTextContent(/does not delete it: it is kept aside/);
    expect(screen.getByTestId('restore-warn')).not.toHaveTextContent(/for good/);
    expect(screen.queryByTestId('restore-copy-first')).toBeNull();
    await screen.rerender(withAppData(<RestoreScreen />, 'nl', { backup, storageProblem: { kind: 'unavailable' } }));
    expect(screen.getByTestId('restore-warn-unreadable')).toHaveTextContent(/ze worden apart bewaard/);
  });

  it('asks for a copy when the phone did not keep the key, and does not claim that nothing changed', async () => {
    const backup = view({ restore: { kind: 'confirm', file: ENCRYPTED, contents, current, pairAgain: false, otherPhone: false }, restoreProblem: 'key-not-kept' });
    await render(withAppData(<RestoreScreen />, 'en', { backup }));
    expect(screen.getByTestId('restore-problem-key-not-kept')).toHaveTextContent(/Make a copy of this phone now/);
    expect(screen.getByTestId('restore-problem-key-not-kept')).not.toHaveTextContent(/Nothing on this phone has changed/);
    expect(screen.getByTestId('restore-copy-first')).toBeTruthy();
  });

  it('refuses a third kept database and leads to the kept ones', async () => {
    const backup = view({ restore: { kind: 'confirm', file: ENCRYPTED, contents, current: null, pairAgain: false, otherPhone: false }, restoreProblem: 'kept-full' });
    await render(withAppData(<RestoreScreen />, 'en', { backup, storageProblem: { kind: 'unavailable' } }));
    expect(screen.getByTestId('restore-problem-kept-full')).toHaveTextContent(/Two databases are already kept/);
    await fireEvent.press(screen.getByTestId('restore-kept-full-open'));
    expect(router.push).toHaveBeenCalledWith('/you/backup');
  });

  it('tries a kept database without a passphrase, and says when it still does not open', async () => {
    const kept: PickedFile = { name: 'openhoop-kept-2026-12-01.db', path: '/cache/kept.db', folderUri: 'file:///cache/kept', bytes: 4_000_000, kind: 'kept' };
    const restore = jest.fn(async () => undefined);
    await render(withAppData(<RestoreScreen />, 'en', { backup: view({ restore: { kind: 'confirm', file: kept, contents, current, pairAgain: false, otherPhone: false } }), backupActions: { ...fixtureBackupActions(), restore } }));
    expect(screen.queryByTestId('restore-passphrase')).toBeNull();
    await fireEvent.press(screen.getByTestId('restore-confirm'));
    await fireEvent.press(screen.getByTestId('restore-go'));
    expect(restore).toHaveBeenCalledWith(null, REPLACE_ALL_DATA);
    await screen.rerender(withAppData(<RestoreScreen />, 'en', { backup: view({ restore: { kind: 'chosen', file: kept, needsPassphrase: false }, restoreProblem: 'still-unreadable' }) }));
    expect(screen.getByTestId('restore-problem-still-unreadable')).toHaveTextContent(/still cannot be read\. It stays kept, and nothing changed\./);
  });

  it('makes the copy of this phone on its own page and waits until it is saved', async () => {
    const make = jest.fn(async () => undefined);
    const restore = jest.fn(async () => undefined);
    const actions = { ...fixtureBackupActions(), make, restore };
    const confirm = (copy: BackupState['copy']) => view({ copy, restore: { kind: 'confirm', file: ENCRYPTED, contents, current, pairAgain: false, otherPhone: false } });
    await render(withAppData(<RestoreScreen />, 'en', { backup: confirm({ kind: 'idle' }), backupActions: actions }));
    await fireEvent.press(screen.getByTestId('restore-copy-first'));
    await fireEvent.press(screen.getByTestId('restore-confirm'));
    await fireEvent.changeText(screen.getByTestId('restore-passphrase'), 'river lantern orbit copper');
    expect(screen.getByTestId('restore-go').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('restore-copy-make')).toHaveTextContent('Make the copy of this phone');
    await fireEvent.press(screen.getByTestId('restore-copy-make'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/you/copy/new', params: { then: 'restore' } });
    expect(make).not.toHaveBeenCalled();

    await screen.rerender(withAppData(<RestoreScreen />, 'en', { backup: confirm({ kind: 'made', file: MADE_FILE, saved: false, shared: true }), backupActions: actions }));
    expect(screen.getByTestId('restore-copy-make')).toHaveTextContent('Save the copy of this phone');
    expect(screen.getByTestId('restore-go').props.accessibilityState.disabled).toBe(true);

    await screen.rerender(withAppData(<RestoreScreen />, 'en', { backup: confirm({ kind: 'made', file: MADE_FILE, saved: true, shared: true }), backupActions: actions }));
    expect(screen.getByTestId('restore-copy-done')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('restore-go'));
    expect(restore).toHaveBeenCalledWith('river lantern orbit copper', REPLACE_ALL_DATA);
  });

  it('forgets the passphrase once the file was opened, and asks for it again to put it back', async () => {
    const actions = fixtureBackupActions();
    await render(withAppData(<RestoreScreen />, 'en', { backup: view({ restore: { kind: 'chosen', file: ENCRYPTED, needsPassphrase: true } }), backupActions: actions }));
    await fireEvent.changeText(screen.getByTestId('restore-passphrase'), 'river lantern orbit copper');
    await screen.rerender(withAppData(<RestoreScreen />, 'en', { backup: view({ restore: { kind: 'inspecting', file: ENCRYPTED } }), backupActions: actions }));
    await screen.rerender(withAppData(<RestoreScreen />, 'en', { backup: view({ restore: { kind: 'confirm', file: ENCRYPTED, contents, current, pairAgain: false, otherPhone: false } }), backupActions: actions }));
    expect(screen.getByTestId('restore-passphrase').props.value).toBe('');
    await fireEvent.changeText(screen.getByTestId('restore-passphrase'), 'river lantern orbit copper');
    await screen.rerender(withAppData(<RestoreScreen />, 'en', { backup: view({ restore: { kind: 'idle' } }), backupActions: actions }));
    await screen.rerender(withAppData(<RestoreScreen />, 'en', { backup: view({ restore: { kind: 'chosen', file: ENCRYPTED, needsPassphrase: true } }), backupActions: actions }));
    expect(screen.getByTestId('restore-passphrase').props.value).toBe('');
  });

  it('only checks a copy in check mode', async () => {
    mockParams.mode = 'check';
    const cancelRestore = jest.fn();
    await render(withAppData(<RestoreScreen />, 'en', { backup: view({ restore: { kind: 'confirm', file: ENCRYPTED, contents, current, pairAgain: false, otherPhone: false } }), backupActions: { ...fixtureBackupActions(), cancelRestore } }));
    expect(screen.queryByTestId('restore-warn')).toBeNull();
    await fireEvent.press(screen.getByTestId('restore-done'));
    expect(cancelRestore).toHaveBeenCalled();
    expect(router.back).toHaveBeenCalled();
  });

  it('shows what came back and what to do next', async () => {
    const clearRestored = jest.fn(async () => undefined);
    const backup = view({}, { restored: { at: NOW_S, days: 30, firstDay: '2026-01-01', lastDay: '2026-01-30' }, pairAgain: true });
    await render(withAppData(<RestoreScreen />, 'en', { backup, backupActions: { ...fixtureBackupActions(), clearRestored } }));
    expect(screen.getByTestId('restore-back')).toHaveTextContent(/Your data is back/);
    await fireEvent.press(screen.getByTestId('restore-todo-pair'));
    expect(router.push).toHaveBeenCalledWith('/onboarding/pair');
    await fireEvent.press(screen.getByTestId('restore-todo-strava'));
    expect(clearRestored).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('restore-today'));
    expect(clearRestored).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith('/');
  });

  it('holds at 360 dp with font scale 1.3 in Dutch while comparing', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<RestoreScreen />, 'nl', { backup: view({ restore: { kind: 'confirm', file: ENCRYPTED, contents, current, pairAgain: true, otherPhone: true } }) }));
    expect(screen.getByTestId('restore-warn')).toBeTruthy();
    expect(screen.getByTestId('restore-row-lastSync')).toBeTruthy();
  });
});

describe('a kept database', () => {
  const KEPT: KeptDatabase = { name: 'openhoop-kept-2026-12-01.db', day: '2026-12-01', bytes: 3_000_000 };

  it('shows its date and size, and tries to open it on the restore page', async () => {
    const tryKept = jest.fn(async () => undefined);
    await render(withAppData(<BackupScreen />, 'en', { backup: view({}, { kept: [KEPT] }), backupActions: { ...fixtureBackupActions(), tryKept } }));
    const card = screen.getByTestId(`copy-kept-${KEPT.name}`);
    expect(card).toHaveTextContent(/An earlier database could not be opened and is kept/);
    expect(card).toHaveTextContent(/Kept 1 Dec, 3(\.0)? MB/);
    await fireEvent.press(screen.getByTestId(`copy-kept-try-${KEPT.name}`));
    expect(tryKept).toHaveBeenCalledWith(KEPT.name);
    expect(router.push).toHaveBeenCalledWith('/you/copy/restore');
  });

  it('is deleted only after the wearer confirms', async () => {
    const deleteKept = jest.fn(async () => true);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await render(withAppData(<BackupScreen />, 'en', { backup: view({}, { kept: [KEPT] }), backupActions: { ...fixtureBackupActions(), deleteKept } }));
    await fireEvent.press(screen.getByTestId(`copy-kept-delete-${KEPT.name}`));
    expect(deleteKept).not.toHaveBeenCalled();
    const buttons: AlertButton[] = alert.mock.calls[0]?.[2] ?? [];
    expect(alert.mock.calls[0]?.[0]).toBe('Delete the kept database?');
    buttons.find((button) => button.style === 'destructive')?.onPress?.();
    expect(deleteKept).toHaveBeenCalledWith(KEPT.name);
    alert.mockRestore();
  });

  it('shows nothing when none is kept, and holds in Dutch at 360 dp', async () => {
    await render(withAppData(<BackupScreen />));
    expect(screen.queryByText('An earlier database could not be opened and is kept')).toBeNull();
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await screen.rerender(withAppData(<BackupScreen />, 'nl', { backup: view({}, { kept: [KEPT] }) }));
    expect(screen.getByTestId(`copy-kept-${KEPT.name}`)).toHaveTextContent(/Een eerdere database ging niet open en is bewaard/);
  });

  it('can be exported as it is from the export page, only while one is kept', async () => {
    const exportData = jest.fn(async () => undefined);
    await render(withAppData(<ExportScreen />, 'en', { exportData }));
    expect(screen.queryByTestId('export-kept')).toBeNull();
    await screen.rerender(withAppData(<ExportScreen />, 'en', { exportData, backup: view({}, { kept: [KEPT] }) }));
    expect(screen.getByTestId('export-kept')).toHaveTextContent(/Kept database, as it is/);
    await fireEvent.press(screen.getByTestId('export-kept'));
    expect(exportData).toHaveBeenCalledWith('kept');
  });
});

describe('backup and files', () => {
  it('brings data in from the import page and sets what the import is used for', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<BackupScreen />, 'en', { updateUserData }));
    expect(screen.getByTestId('backup-import')).toHaveTextContent(/Import the official export/);
    await fireEvent(screen.getByTestId('backup-use-accuracy'), 'valueChange', true);
    expect(updateUserData).toHaveBeenCalledWith({ vendorUse: expect.objectContaining({ accuracy: true }) });
    await fireEvent(screen.getByTestId('backup-use-history'), 'valueChange', false);
    expect(updateUserData).toHaveBeenCalledWith({ vendorUse: expect.objectContaining({ history: false }) });
  });

  it('takes data out: settings at once, days only after the privacy sheet', async () => {
    const exportSettings = jest.fn(async () => undefined);
    const exportDays = jest.fn(async () => undefined);
    await render(withAppData(<BackupScreen />, 'en', { exportSettings, exportDays }));
    expect(screen.getByTestId('backup-export')).toHaveTextContent(/CSV, JSON, the full database, or all in one zip/);
    expect(screen.getByTestId('data-donate')).toHaveTextContent(/Donate your data/);
    await fireEvent.press(screen.getByTestId('backup-export-settings'));
    await waitFor(() => expect(exportSettings).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('backup-export-days').props.accessibilityState.disabled).toBe(false));
    await fireEvent.press(screen.getByTestId('backup-export-days'));
    expect(exportDays).not.toHaveBeenCalled();
    expect(screen.getByTestId('export-days-privacy')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('export-days-write'));
    await waitFor(() => expect(exportDays).toHaveBeenCalled());
  });

  it('keeps the raw data choice and the storage tiles', async () => {
    await render(withAppData(<BackupScreen />));
    expect(screen.getByTestId('setting-row-retention')).toHaveTextContent(/Keep raw data/);
    expect(screen.getByTestId('setting-row-retention')).toHaveTextContent(/Per-second readings, scores and everything you entered stay\./);
    expect(screen.getByTestId('retention-segmented')).toBeTruthy();
    expect(screen.getByTestId('privacy-database')).toBeTruthy();
    expect(screen.getByTestId('privacy-raw')).toBeTruthy();
  });

  it('holds at 360 dp with font scale 1.3 in Dutch on every page', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<BackupScreen />, 'nl'));
    expect(screen.getByTestId('backup-import')).toHaveTextContent(/Je nachten en trainingen van voor OpenHoop/);
    await screen.rerender(withAppData(<ExportScreen />, 'nl'));
    expect(screen.getByTestId('export-button')).toBeTruthy();
    expect(screen.getByTestId('export-days')).toBeTruthy();
  });
});

describe('ways in', () => {
  it('links the copy from the export page with the last copy date', async () => {
    await render(withAppData(<ExportScreen />));
    expect(screen.getByTestId('data-copy')).toHaveTextContent(/No copy yet/);
  });

  it('offers a copy when the database cannot be read', async () => {
    await render(withAppData(<StorageProblemScreen problem={{ kind: 'unavailable' }} />));
    await fireEvent.press(within(screen.getByTestId('storage-unavailable')).getByText('Put a copy back'));
    expect(router.push).toHaveBeenCalledWith('/you/copy/restore');
  });
});

describe('sync by itself', () => {
  function attempt(at: number, result: SyncAttempt['result'], samples = 0, reason: SyncAttempt['reason'] = null): SyncAttempt {
    return { at, trigger: 'background', result, reason, samples };
  }

  it('switches background sync, checks the band and opens battery settings', async () => {
    const set = jest.fn(async () => true);
    const openBatterySettings = jest.fn(() => true);
    const checkBand = jest.fn(async () => ({ permission: true, bluetoothOn: false, paired: true, unrestrictedBattery: false, problem: null }));
    await render(
      withAppData(<AutoSyncCard />, 'en', {
        settings: bandSettings(),
        device: bandDevice(),
        backgroundSync: sync({ log: [attempt(NOW_S - HOUR_S, 'done', 120)] }),
        backgroundSyncActions: { set, openBatterySettings, checkBand },
      }),
    );
    expect(screen.getByText('Syncs by itself')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('check-bluetooth')).toHaveTextContent(/off/));
    await fireEvent.press(screen.getByTestId('auto-sync-battery-open'));
    expect(openBatterySettings).toHaveBeenCalled();
    await fireEvent(screen.getByTestId('auto-sync-toggle'), 'valueChange', false);
    expect(set).toHaveBeenCalledWith(false);
  });

  it('explains on iPhone that it syncs when opened, without a switch', async () => {
    jest.mocked(isIos).mockReturnValue(true);
    await render(withAppData(<AutoSyncCard />, 'en', { settings: bandSettings(), device: bandDevice(), backgroundSync: sync({ available: false, on: true }) }));
    expect(screen.getByTestId('auto-sync-body')).toHaveTextContent(/allow OpenHoop to use Bluetooth in the iPhone settings/);
    expect(screen.queryByTestId('auto-sync-toggle')).toBeNull();
    expect(screen.queryByTestId('auto-sync-battery')).toBeNull();
  });

  it('syncs by itself on an iPhone too, with a switch, no battery advice and a word about swiping the app away', async () => {
    jest.mocked(isIos).mockReturnValue(true);
    await render(withAppData(<AutoSyncCard />, 'en', { settings: bandSettings(), device: bandDevice(), backgroundSync: sync({ available: true, on: true }) }));
    expect(screen.getByText('Syncs by itself')).toBeTruthy();
    expect(screen.getByTestId('auto-sync-body')).toHaveTextContent(/about every two hours and soon after the band comes back into reach/);
    expect(screen.getByTestId('auto-sync-body')).toHaveTextContent(/still being tested on iPhone/);
    expect(screen.getByTestId('auto-sync-toggle')).toBeTruthy();
    expect(screen.queryByTestId('auto-sync-battery')).toBeNull();
    expect(screen.getByTestId('auto-sync-swipe')).toHaveTextContent('Swiping OpenHoop away in the app switcher stops this until you open the app again.');
  });

  function clock(unixS: number): string {
    return formatClock(unixS, deviceTzOffsetS(new Date(unixS * 1000)));
  }

  function card(log: SyncAttempt[], extra: Partial<BackgroundSyncView> = {}, language: 'en' | 'nl' = 'en') {
    return withAppData(<AutoSyncCard />, language, { settings: { ...bandSettings(), language }, device: bandDevice(), backgroundSync: sync({ log, ...extra }) });
  }

  it('leads with a sync that just happened, and tells an earlier gap after it in the past tense', async () => {
    const log = [attempt(NOW_S - 20 * HOUR_S, 'done', 50), attempt(NOW_S - 14 * HOUR_S, 'out-of-reach'), attempt(NOW_S - 30, 'done', 40)];
    await render(card(log));
    expect(screen.getByTestId('auto-sync-last')).toHaveTextContent('Synced just now, 40 readings');
    expect(screen.queryByTestId('auto-sync-failed-why')).toBeNull();
    expect(screen.queryByText(/Could not sync/)).toBeNull();
    expect(screen.getByTestId('sync-strip-gap-note')).toHaveTextContent(
      `Earlier: no sync from ${clock(NOW_S - 20 * HOUR_S)} to ${clock(NOW_S - 30)}. The band was out of reach. The band kept everything and sent it at ${clock(NOW_S - 30)}.`,
    );
    await screen.rerender(card(log, {}, 'nl'));
    expect(screen.getByTestId('auto-sync-last')).toHaveTextContent('Zojuist gesynchroniseerd, 40 metingen');
    expect(screen.getByTestId('sync-strip-gap-note')).toHaveTextContent(/^Eerder: geen synchronisatie van /);
    expect(screen.queryByText(/Kon niet synchroniseren/)).toBeNull();
  });

  it('gives the time of an older sync and when it tries next', async () => {
    await render(card([attempt(NOW_S - 2 * HOUR_S, 'done', 1)], { nextTryAt: NOW_S + HOUR_S }));
    expect(screen.getByTestId('auto-sync-last')).toHaveTextContent(`Last time ${clock(NOW_S - 2 * HOUR_S)}, 1 reading`);
    expect(screen.getByTestId('auto-sync-next')).toHaveTextContent(`Next try about ${clock(NOW_S + HOUR_S)}.`);
  });

  it('says it could not sync only when the newest try failed, with the sync before it', async () => {
    const log = [attempt(NOW_S - 3 * HOUR_S, 'done', 120), attempt(NOW_S - 10 * 60, 'out-of-reach')];
    await render(card(log));
    expect(screen.getByTestId('auto-sync-last')).toHaveTextContent(`Could not sync at ${clock(NOW_S - 10 * 60)}`);
    expect(screen.getByTestId('auto-sync-failed-why')).toHaveTextContent(`The band was out of reach. Last time ${clock(NOW_S - 3 * HOUR_S)}, 120 readings.`);
    expect(syncLead([...log, attempt(NOW_S - 60, 'skipped', 0, 'bluetooth-off')], NOW_S).kind).toBe('failed');
    expect(syncLead([...log, attempt(NOW_S - 60, 'cut-short', 4)], NOW_S)).toEqual({ kind: 'synced', at: NOW_S - 60, samples: 4, justNow: false });
    await screen.rerender(card([attempt(NOW_S - 10 * 60, 'failed')], {}, 'nl'));
    expect(screen.getByTestId('auto-sync-last')).toHaveTextContent(`Kon niet synchroniseren om ${clock(NOW_S - 10 * 60)}`);
    expect(screen.getByTestId('auto-sync-failed-why')).toHaveTextContent('Een synchronisatie werd niet afgerond.');
  });

  it('says there was no sync yet, without a gap or a failure', async () => {
    await render(card([]));
    expect(screen.getByTestId('auto-sync-last')).toHaveTextContent('No sync yet');
    expect(screen.queryByTestId('sync-strip-gap-note')).toBeNull();
    expect(screen.queryByText(/Could not sync/)).toBeNull();
    expect(screen.getByText('A failed try')).toBeTruthy();
  });

  it('marks a gap in the last day with its reason and when the data came', async () => {
    const log = [attempt(NOW_S - 20 * HOUR_S, 'done', 50), attempt(NOW_S - 14 * HOUR_S, 'skipped', 0, 'bluetooth-off'), attempt(NOW_S - 6 * HOUR_S, 'done', 300)];
    await render(withAppData(<AutoSyncCard />, 'en', { settings: bandSettings(), device: bandDevice(), backgroundSync: sync({ log }) }));
    expect(screen.getAllByTestId('sync-strip-sync')).toHaveLength(2);
    expect(screen.getByTestId('sync-strip-gap-note')).toHaveTextContent(/Bluetooth was off on this phone\. The band kept everything and sent it at/);
  });

  it('does not claim to sync by itself without a band, or before it is paired again', async () => {
    const openBatterySettings = jest.fn(() => true);
    const actions = { set: async () => true, openBatterySettings, checkBand: async () => ({ permission: true, bluetoothOn: true, paired: true, unrestrictedBattery: false, problem: null }) };
    const unpaired = { ...fixtureAppData().device, name: null, model: null };
    await render(withAppData(<AutoSyncCard />, 'en', { settings: bandSettings(), device: unpaired, backgroundSync: sync({ last: { at: NOW_S - HOUR_S, outcome: { kind: 'skipped', reason: 'no-band' } } }), backgroundSyncActions: actions }));
    expect(screen.getByText('Syncs when you open the app')).toBeTruthy();
    expect(screen.getByTestId('auto-sync-waiting')).toHaveTextContent('No band is paired.');
    expect(screen.queryByTestId('auto-sync-skip')).toBeNull();
    expect(screen.getByTestId('auto-sync-toggle').props.value).toBe(true);
    expect(screen.queryByTestId('auto-sync-battery')).toBeNull();

    await screen.rerender(withAppData(<AutoSyncCard />, 'en', { settings: bandSettings(), device: bandDevice(), backup: view({}, { pairAgain: true }), backgroundSync: sync({}), backgroundSyncActions: actions }));
    expect(screen.getByTestId('auto-sync-waiting')).toHaveTextContent('The band has to be paired on this phone again.');
    expect(screen.getByText('Syncs when you open the app')).toBeTruthy();
  });

  it('shows nothing for demo data', async () => {
    await render(withAppData(<AutoSyncCard />));
    expect(screen.queryByTestId('auto-sync')).toBeNull();
  });

  it('adds syncs that ran by themselves to what the band did', () => {
    const events: BandEventView[] = [{ t: NOW_S - 2 * HOUR_S, kind: 'wear', text: 'bandPage.event.wearOn' }];
    const merged = withOwnSyncs(events, [attempt(NOW_S - HOUR_S, 'done', 1), attempt(NOW_S - 3 * HOUR_S, 'failed'), { ...attempt(NOW_S - 4 * HOUR_S, 'done', 20), trigger: 'manual' }], 8);
    expect(merged?.map((event) => [event.kind, event.text])).toEqual([
      ['sync', 'bandPage.event.syncedSelfOne'],
      ['wear', 'bandPage.event.wearOn'],
    ]);
    expect(withOwnSyncs(null, [], 8)).toBeNull();
  });

  it('adds syncs the iPhone safety net started', () => {
    const merged = withOwnSyncs([], [{ ...attempt(NOW_S - HOUR_S, 'done', 1), trigger: 'refresh' }], 8);
    expect(merged?.map((event) => event.kind)).toEqual(['sync']);
  });
});

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import type { SyncAttempt } from '@/data/backgroundSync/log';
import type { BackgroundSyncView } from '@/data/backgroundSync/view';
import { IDLE_BACKUP, NO_BACKUP, REPLACE_ALL_DATA, type BackupState, type BackupView, type PickedFile } from '@/data/backup/state';
import type { BandEventView } from '@/data/types';
import { isIos } from '@/lib/platform';

import { fixtureAppData, fixtureBackupActions, withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };
const mockParams: { mode?: string } = {};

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

import CopyScreen from '@/app/you/copy/index';
import MakeCopyScreen from '@/app/you/copy/new';
import RestoreScreen from '@/app/you/copy/restore';
import DataScreen from '@/app/you/data';
import { AutoSyncCard, withOwnSyncs } from '@/ui/band/AutoSyncCard';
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

function sync(view: Partial<BackgroundSyncView>): BackgroundSyncView {
  return { available: true, on: true, lastSyncAt: null, last: null, failures: 0, nextTryAt: null, unrestrictedBattery: null, log: [], ...view };
}

beforeEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
  delete mockParams.mode;
  jest.mocked(router.push).mockClear();
  jest.mocked(router.back).mockClear();
  jest.mocked(router.replace).mockClear();
  jest.mocked(isIos).mockReturnValue(false);
});

describe('copy page', () => {
  it('says there is no copy yet and opens the make page', async () => {
    await render(withAppData(<CopyScreen />));
    expect(screen.getByTestId('copy-age')).toHaveTextContent('You have no copy yet');
    expect(screen.getByTestId('copy-strip')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('copy-make'));
    expect(router.push).toHaveBeenCalledWith('/you/copy/new');
  });

  it('gives the age of the last copy and keeps the reminder switch', async () => {
    const setReminder = jest.fn(async () => true);
    const backup = view({}, { lastCopy: { madeAt: NOW_S - 3 * DAY_S, bytes: 1_000_000, days: 10, firstDay: '2026-01-01', lastDay: '2026-01-10' }, reminder: true });
    await render(withAppData(<CopyScreen />, 'en', { backup, backupActions: { ...fixtureBackupActions(), setReminder } }));
    expect(screen.getByTestId('copy-age')).toHaveTextContent('Your last copy is 3 days old');
    expect(screen.getByTestId('copy-make')).toHaveTextContent('Make a new copy');
    await fireEvent(screen.getByTestId('copy-remind'), 'valueChange', false);
    expect(setReminder).toHaveBeenCalledWith(false);
  });

  it('explains a restore that was undone and lets it go', async () => {
    const acceptRestoreUndone = jest.fn(async () => undefined);
    await render(withAppData(<CopyScreen />, 'en', { backup: view({}, { restoreUndone: true }), backupActions: { ...fixtureBackupActions(), acceptRestoreUndone } }));
    expect(screen.getByTestId('copy-undone')).toHaveTextContent(/could not be opened/);
    await fireEvent.press(screen.getByTestId('copy-undone-accept'));
    expect(acceptRestoreUndone).toHaveBeenCalled();
  });

  it('offers no new copy while the database cannot be read', async () => {
    await render(withAppData(<CopyScreen />, 'en', { storageProblem: { kind: 'unavailable' } }));
    expect(screen.queryByTestId('copy-make')).toBeNull();
    expect(screen.queryByTestId('copy-remind')).toBeNull();
    expect(screen.getByTestId('copy-restore')).toBeTruthy();
  });

  it('holds at 360 dp with font scale 1.3 in Dutch', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<CopyScreen />, 'nl'));
    expect(screen.getByTestId('copy-age')).toHaveTextContent('Je hebt nog geen kopie');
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
    const file = { name: 'openhoop-copy.db', path: '/cache/a.db', folderUri: '', bytes: 2_000_000, madeAt: NOW_S, contents: { days: 40, firstDay: '2026-01-01', lastDay: '2026-02-09', lastSyncAt: null, workouts: 5 } };
    await render(withAppData(<MakeCopyScreen />, 'en', { backup: view({ copy: { kind: 'made', file, saved: false }, copyProblem: 'cannot-save' }), backupActions: { ...fixtureBackupActions(), save, discardCopy } }));
    expect(screen.getByTestId('make-file')).toHaveTextContent(/40 days/);
    expect(screen.getByTestId('make-problem')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('make-save'));
    expect(save).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('make-remove'));
    expect(discardCopy).toHaveBeenCalled();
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
    await render(withAppData(<RestoreScreen />, 'en', { backup, backupActions: { ...fixtureBackupActions(), restore } }));
    expect(within(screen.getByTestId('restore-row-days')).getByText('2')).toBeTruthy();
    expect(within(screen.getByTestId('restore-row-days')).getByText('30')).toBeTruthy();
    expect(screen.getByTestId('restore-warn')).toHaveTextContent(/The 2 days that are here now go away/);
    expect(screen.getByTestId('restore-copy-first')).toBeTruthy();
    expect(screen.getByTestId('restore-go').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('restore-confirm'));
    expect(screen.getByTestId('restore-go').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('restore-passphrase'), 'river lantern orbit copper');
    await fireEvent.press(screen.getByTestId('restore-go'));
    expect(restore).toHaveBeenCalledWith('river lantern orbit copper', REPLACE_ALL_DATA);
  });

  it('makes a copy of this phone first when asked, with the restore passphrase', async () => {
    const make = jest.fn(async () => undefined);
    const restore = jest.fn(async () => undefined);
    const backup = view({ restore: { kind: 'chosen', file: ENCRYPTED, needsPassphrase: true } });
    const actions = { ...fixtureBackupActions(), make, restore };
    await render(withAppData(<RestoreScreen />, 'en', { backup, backupActions: actions }));
    await fireEvent.changeText(screen.getByTestId('restore-passphrase'), 'river lantern orbit copper');
    await screen.rerender(withAppData(<RestoreScreen />, 'en', { backup: view({ restore: { kind: 'confirm', file: ENCRYPTED, contents, current, pairAgain: false, otherPhone: false } }), backupActions: actions }));
    await fireEvent.press(screen.getByTestId('restore-copy-first'));
    await fireEvent.press(screen.getByTestId('restore-confirm'));
    expect(screen.getByTestId('restore-go')).toHaveTextContent('Make a copy');
    await fireEvent.press(screen.getByTestId('restore-go'));
    expect(make).toHaveBeenCalledWith('river lantern orbit copper', 'river lantern orbit copper');
    expect(restore).not.toHaveBeenCalled();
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

describe('ways in', () => {
  it('links the copy from the data page with the last copy date', async () => {
    await render(withAppData(<DataScreen />));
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
    expect(screen.getByTestId('auto-sync-body')).toHaveTextContent(/iOS does not let it start by itself/);
    expect(screen.queryByTestId('auto-sync-toggle')).toBeNull();
    expect(screen.queryByTestId('auto-sync-battery')).toBeNull();
  });

  it('marks a gap in the last day with its reason and when the data came', async () => {
    const log = [attempt(NOW_S - 20 * HOUR_S, 'done', 50), attempt(NOW_S - 14 * HOUR_S, 'skipped', 0, 'bluetooth-off'), attempt(NOW_S - 6 * HOUR_S, 'done', 300)];
    await render(withAppData(<AutoSyncCard />, 'en', { settings: bandSettings(), device: bandDevice(), backgroundSync: sync({ log }) }));
    expect(screen.getAllByTestId('sync-strip-sync')).toHaveLength(2);
    expect(screen.getByTestId('sync-strip-gap-note')).toHaveTextContent(/Bluetooth was off on this phone\. The band kept everything and sent it at/);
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
});

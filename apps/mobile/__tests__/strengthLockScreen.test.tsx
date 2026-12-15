import type { StrengthSession } from '@openhoop/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { ReactNode } from 'react';

import { lockScreenContent, sameLockScreenContent, type LockScreenContent, type LockScreenNext, type LockScreenState } from '@/data/lockScreenSet';
import { REST_IDLE } from '@/data/restTimer';
import { defaultUserData, parseUserData, type NotificationPrefs } from '@/data/userData';
import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import type * as LockScreenNative from '@/lib/lockScreenNative';
import type { LockScreenAction } from '@/lib/lockScreenNative';
import { isIos } from '@/lib/platform';

import { FIXTURE_NOW, fixtureAppData, fixtureBandActions, fixtureStrengthActions, withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('@/lib/platform', () => ({ isIos: jest.fn(() => false) }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

type Listener = (action: LockScreenAction, done: () => void) => void;

const mockShown: LockScreenContent[] = [];
const mockEnd = jest.fn(async () => undefined);
const mockDone = jest.fn();
let mockListener: Listener | null = null;
let mockAvailable = true;

jest.mock('@/lib/lockScreenNative', () => ({
  LOCK_SCREEN_ACTIONS: ['setDone', 'skipRest', 'restEnd'],
  lockScreen: {
    available: () => mockAvailable,
    show: async (content: LockScreenContent) => {
      mockShown.push(content);
      return true;
    },
    end: () => mockEnd(),
    onAction: (listener: Listener) => {
      mockListener = listener;
      return () => {
        mockListener = null;
      };
    },
  },
}));

import StrengthLiveScreen from '@/app/strength/live';
import AppSettingsScreen from '@/app/you/notifications';

const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);
const t: TFunction = (key, params) => translate('en', key, params);

const RUNNING: StrengthSession = {
  id: 3,
  templateId: 7,
  name: 'Push day',
  day: '2026-11-25',
  startedAt: NOW_S - 125,
  endedAt: null,
  sessionRpe: null,
  motionCursor: null,
  tombstones: [],
  exercises: [{ id: 11, sessionId: 3, position: 0, exerciseKey: 'lib:bench_press', exerciseName: 'Bench press', muscle: 'chest', sets: 3, reps: 8, weightKg: 60 }],
  sets: [],
};

function lastShown(): LockScreenContent {
  const content = mockShown.at(-1);
  if (content === undefined) throw new Error('nothing shown on the lock screen');
  return content;
}

async function press(action: LockScreenAction): Promise<void> {
  const listener = mockListener;
  if (listener === null) throw new Error('no lock screen listener');
  await act(async () => {
    listener(action, mockDone);
    await Promise.resolve();
  });
}

function withLockScreen(prefs: Partial<NotificationPrefs> = {}) {
  const base = fixtureAppData();
  return { userData: { ...base.userData, notifications: { ...base.userData.notifications, ...prefs } } };
}

beforeEach(() => {
  mockShown.length = 0;
  mockEnd.mockClear();
  mockDone.mockClear();
  mockListener = null;
  mockAvailable = true;
  jest.mocked(isIos).mockReturnValue(false);
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('lock screen content', () => {
  const next: LockScreenNext = { phase: 'main', n: 2, done: 1, target: 3, valid: true, reps: '8', weight: '60' };
  const state: LockScreenState = {
    sessionName: 'Push day',
    exerciseName: 'Bench press',
    unit: 'kg',
    next,
    rest: REST_IDLE,
  };

  it('names the exercise and the next set, with Set done and no Skip rest while not resting', () => {
    const content = lockScreenContent(state, t);
    expect(content.title).toBe('Bench press');
    expect(content.line).toBe('Next: working set 2, 8 × 60 kg · 1 of 3 sets done');
    expect(content.setDoneLabel).toBe('Set done');
    expect(content.skipRestLabel).toBeNull();
    expect(content.restState).toBe('idle');
    expect(content.restEndsAtMs).toBe(0);
  });

  it('counts down to the end of rest and offers Skip rest', () => {
    const content = lockScreenContent({ ...state, rest: { status: 'running', totalS: 90, endsAtMs: 1_000_000 } }, t);
    expect(content.restState).toBe('running');
    expect(content.restEndsAtMs).toBe(1_000_000);
    expect(content.skipRestLabel).toBe('Skip rest');
  });

  it('sends you to the app instead of logging a set it cannot read', () => {
    const content = lockScreenContent({ ...state, next: { ...next, valid: false } }, t);
    expect(content.line).toBe('Check the next set in the app before you log it');
    expect(content.setDoneLabel).toBeNull();
  });

  it('has no set line without an exercise', () => {
    const content = lockScreenContent({ ...state, exerciseName: null, next: null }, t);
    expect(content.title).toBe(t('strength.live.noExercise'));
    expect(content.line).toBe('');
    expect(content.setDoneLabel).toBeNull();
  });

  it('is in Dutch too', () => {
    const nl: TFunction = (key, params) => translate('nl', key, params);
    const content = lockScreenContent(state, nl);
    expect(content.line).not.toBe(lockScreenContent(state, t).line);
    expect(content.setDoneLabel).not.toBe('Set done');
  });

  it('compares two contents field by field', () => {
    const a = lockScreenContent(state, t);
    expect(sameLockScreenContent(a, { ...a })).toBe(true);
    expect(sameLockScreenContent(a, { ...a, line: 'other' })).toBe(false);
    expect(sameLockScreenContent(null, null)).toBe(true);
    expect(sameLockScreenContent(a, null)).toBe(false);
  });
});

describe('native lock screen wrapper', () => {
  const { lockScreenFor } = jest.requireActual<typeof LockScreenNative>('@/lib/lockScreenNative');

  it('does nothing without the native module', async () => {
    const screenless = lockScreenFor(null);
    expect(screenless.available()).toBe(false);
    await expect(screenless.show(lockScreenContent({ sessionName: 'A', exerciseName: null, unit: 'kg', next: null, rest: REST_IDLE }, t))).resolves.toBe(false);
    await expect(screenless.end()).resolves.toBeUndefined();
    expect(screenless.onAction(jest.fn())).toEqual(expect.any(Function));
  });
});

describe('live workout on the lock screen', () => {
  it('shows the exercise and the next set while the workout runs', async () => {
    await render(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [RUNNING] }, strengthActions: fixtureStrengthActions(), ...withLockScreen() }));
    await waitFor(() => expect(mockShown.length).toBeGreaterThan(0));
    expect(lastShown()).toMatchObject({ sessionName: 'Push day', title: 'Bench press', line: 'Next: working set 1, 8 × 60 kg · 0 of 3 sets done', setDoneLabel: 'Set done', restState: 'idle' });
  });

  it('logs the next set from Set done and starts the rest countdown', async () => {
    const logSet = jest.fn(async () => true);
    await render(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [RUNNING] }, strengthActions: { ...fixtureStrengthActions(), logSet }, ...withLockScreen() }));
    await fireEvent.press(screen.getByTestId('live-rest-120'));
    await press('setDone');
    await waitFor(() => expect(logSet).toHaveBeenCalledWith(3, { exerciseKey: 'lib:bench_press', exerciseName: 'Bench press', muscle: 'chest', reps: 8, weightKg: 60, rpe: null, phase: 'main' }));
    await waitFor(() => expect(mockDone).toHaveBeenCalled());
    await waitFor(() => expect(lastShown().restState).toBe('running'));
    expect(lastShown().restEndsAtMs).toBe(FIXTURE_NOW.getTime() + 120_000);
    expect(lastShown().skipRestLabel).toBe('Skip rest');
  });

  it('logs one set when Set done is tapped twice quickly', async () => {
    const logSet = jest.fn(async () => true);
    await render(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [RUNNING] }, strengthActions: { ...fixtureStrengthActions(), logSet }, ...withLockScreen() }));
    const listener = mockListener;
    if (listener === null) throw new Error('no lock screen listener');
    await act(async () => {
      listener('setDone', mockDone);
      listener('setDone', mockDone);
      await Promise.resolve();
    });
    await waitFor(() => expect(mockDone).toHaveBeenCalledTimes(2));
    await act(async () => {
      listener('setDone', mockDone);
      await Promise.resolve();
    });
    expect(logSet).toHaveBeenCalledTimes(1);
  });

  it('does not log a set the app cannot read', async () => {
    const logSet = jest.fn(async () => true);
    await render(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [RUNNING] }, strengthActions: { ...fixtureStrengthActions(), logSet }, ...withLockScreen() }));
    await fireEvent.changeText(screen.getByTestId('live-reps-lib:bench_press'), '0');
    await waitFor(() => expect(lastShown().setDoneLabel).toBeNull());
    await press('setDone');
    expect(logSet).not.toHaveBeenCalled();
    expect(mockDone).toHaveBeenCalled();
  });

  it('skips rest from the lock screen', async () => {
    await render(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [RUNNING] }, strengthActions: fixtureStrengthActions(), ...withLockScreen() }));
    await fireEvent.press(screen.getByTestId('live-log-lib:bench_press'));
    await waitFor(() => expect(screen.getByTestId('live-rest-state')).toHaveTextContent(/Resting/));
    await press('skipRest');
    expect(screen.getByTestId('live-rest-state')).toHaveTextContent(/Starts after/);
    await waitFor(() => expect(lastShown().restState).toBe('idle'));
  });

  it('buzzes the band when the phone says rest is over, even with timers paused', async () => {
    const buzzIfConnected = jest.fn(async () => true);
    const device = { ...fixtureAppData().device, connection: 'connected' as const };
    let nowMs = FIXTURE_NOW.getTime();
    jest.spyOn(Date, 'now').mockImplementation(() => nowMs);
    await render(
      withAppData(<StrengthLiveScreen />, 'en', {
        strength: { customExercises: [], templates: [], sessions: [RUNNING] },
        strengthActions: fixtureStrengthActions(),
        device,
        bandActions: { ...fixtureBandActions(), buzzIfConnected },
        ...withLockScreen(),
      }),
    );
    await fireEvent(screen.getByTestId('live-rest-buzz'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('live-rest-60'));
    await fireEvent.press(screen.getByTestId('live-log-lib:bench_press'));
    await waitFor(() => expect(lastShown().restState).toBe('running'));
    nowMs += 61_000;
    await press('restEnd');
    expect(buzzIfConnected).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('live-rest-state')).toHaveTextContent(/Rest is over/);
    await waitFor(() => expect(lastShown().restState).toBe('done'));
  });

  it('stays off the lock screen when the setting is off', async () => {
    await render(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [RUNNING] }, strengthActions: fixtureStrengthActions(), ...withLockScreen({ strengthLockScreen: false }) }));
    expect(screen.getByTestId('live-log-lib:bench_press')).toBeTruthy();
    expect(mockShown).toHaveLength(0);
  });

  it('stays off the lock screen on a phone without it', async () => {
    mockAvailable = false;
    await render(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [RUNNING] }, strengthActions: fixtureStrengthActions(), ...withLockScreen() }));
    expect(mockShown).toHaveLength(0);
  });

  it('takes it away when the live screen closes', async () => {
    const view = await render(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [RUNNING] }, strengthActions: fixtureStrengthActions(), ...withLockScreen() }));
    await waitFor(() => expect(mockShown.length).toBeGreaterThan(0));
    mockEnd.mockClear();
    await view.unmount();
    expect(mockEnd).toHaveBeenCalled();
  });

  it('takes it away when the workout ends', async () => {
    const strengthActions = fixtureStrengthActions();
    const view = await render(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [RUNNING] }, strengthActions, ...withLockScreen() }));
    await waitFor(() => expect(mockShown.length).toBeGreaterThan(0));
    mockEnd.mockClear();
    await view.rerender(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [{ ...RUNNING, endedAt: NOW_S }] }, strengthActions, ...withLockScreen() }));
    await waitFor(() => expect(mockEnd).toHaveBeenCalled());
  });
});

describe('lock screen setting', () => {
  it('is on by default and stays on for stored settings without it', () => {
    expect(defaultUserData().notifications.strengthLockScreen).toBe(true);
    expect(parseUserData(JSON.stringify({ notifications: { enabled: true } })).notifications.strengthLockScreen).toBe(true);
    expect(parseUserData(JSON.stringify({ notifications: { strengthLockScreen: false } })).notifications.strengthLockScreen).toBe(false);
  });

  it('turns off from the notification settings', async () => {
    const updateUserData = jest.fn(async () => true);
    const app = withLockScreen();
    await render(withAppData(<AppSettingsScreen />, 'en', { ...app, notificationPermission: 'granted', updateUserData }));
    await fireEvent(screen.getByTestId('toggle-strength-lock'), 'valueChange', false);
    expect(updateUserData).toHaveBeenLastCalledWith({ notifications: { ...app.userData.notifications, strengthLockScreen: false } });
  });

  it('says it is Android only on an iPhone for now', async () => {
    jest.mocked(isIos).mockReturnValue(true);
    await render(withAppData(<AppSettingsScreen />, 'en', withLockScreen()));
    expect(screen.getByTestId('strength-lock-android-only')).toBeTruthy();
    expect(screen.queryByTestId('toggle-strength-lock')).toBeNull();
  });

  it('warns when the phone blocks notifications', async () => {
    await render(withAppData(<AppSettingsScreen />, 'en', { ...withLockScreen(), notificationPermission: 'denied' }));
    expect(screen.getByTestId('strength-lock-blocked')).toBeTruthy();
  });
});

describe('Android wiring', () => {
  const manifest = readFileSync(join(__dirname, '..', 'modules', 'strength-lock-screen', 'android', 'src', 'main', 'AndroidManifest.xml'), 'utf8');

  it('keeps the receiver and service private to the app', () => {
    expect(manifest).toMatch(/StrengthNoticeReceiver"\s+android:exported="false"/);
    expect(manifest).toMatch(/StrengthSessionService"\s+android:exported="false"/);
  });

  it('runs the service for the connected band and survives a swipe only to clean up', () => {
    expect(manifest).toContain('android:foregroundServiceType="connectedDevice"');
    expect(manifest).toContain('android:stopWithTask="false"');
    const service = readFileSync(join(__dirname, '..', 'modules', 'strength-lock-screen', 'android', 'src', 'main', 'java', 'app', 'openhoop', 'strengthlock', 'StrengthSessionService.kt'), 'utf8');
    expect(service).toContain('onTaskRemoved');
  });
});

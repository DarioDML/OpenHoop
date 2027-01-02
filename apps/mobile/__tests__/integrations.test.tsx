import type { BodyMeasurement } from '@openhoop/core';
import type { ReactElement, ReactNode, useEffect } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { router } from 'expo-router';

import { isIos } from '@/lib/platform';
import { AutoShareRunner } from '@/strava/AutoShareRunner';
import type { StravaState } from '@/strava/controller';

import BodyCompositionScreen from '@/app/health/body-composition';
import WelcomeScreen from '@/app/onboarding/index';
import StravaSettingsScreen from '@/app/settings/strava';
import ConnectionsScreen from '@/app/you/connections';
import HealthStoreScreen from '@/app/you/health-store';
import NotYetScreen from '@/app/you/not-yet';
import { defaultHealthConnectState, type HealthConnectState } from '@/data/healthConnectState';
import type { HealthConnectView } from '@/data/types';

import { FIXTURE_NOW, fixtureAppData, withAppData } from './support/appData';
import { STRAVA_ON } from './support/strava';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (effect: () => void) => jest.requireActual<{ useEffect: typeof useEffect }>('react').useEffect(effect, [effect]),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('@/lib/platform', () => ({ isIos: jest.fn(() => false) }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);

function view(patch: Partial<HealthConnectView> = {}, state: Partial<HealthConnectState> = {}): HealthConnectView {
  return { availability: 'available', granted: [], syncing: false, ...patch, state: { ...defaultHealthConnectState(), ...state } };
}

function IntegrationsScreen() {
  return (
    <>
      <ConnectionsScreen />
      <HealthStoreScreen />
      <NotYetScreen />
    </>
  );
}

async function openConnections(ui: ReactElement): Promise<void> {
  await render(ui);
  await fireEvent.press(screen.getByTestId(isIos() ? 'setting-row-appleHealth' : 'setting-row-healthConnect'));
  expect(router.push).toHaveBeenLastCalledWith('/you/health-store');
}

function bandSettings() {
  return { ...fixtureAppData().settings, dataSource: 'band' as const };
}

const REAL_OS = Platform.OS;

function onIphone(): void {
  jest.mocked(isIos).mockReturnValue(true);
  Platform.OS = 'ios';
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
  jest.mocked(isIos).mockReturnValue(false);
});

afterEach(() => {
  Platform.OS = REAL_OS;
  jest.restoreAllMocks();
});

describe('Integrations (M4) with Health Connect', () => {
  it('starts with every type off, nothing to sync, Strava off and the partner providers explained', async () => {
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { settings: bandSettings() }));
    expect(within(screen.getByTestId('hc-status')).getByText('Off')).toBeTruthy();
    expect(screen.getByTestId('hc-toggle-sleep').props.value).toBe(false);
    expect(screen.getByTestId('hc-sync').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('hc-status-title')).toHaveTextContent('Nothing shared yet');
    expect(screen.getByTestId('hc-last-sync')).toHaveTextContent('Turn on a switch below to start.');
    expect(within(screen.getByTestId('strava-status')).getByText('Off')).toBeTruthy();
    expect(screen.getByTestId('integrations-others')).toBeTruthy();
    expect(screen.queryByTestId('not-built-integrations')).toBeNull();
    expect(screen.queryByTestId('hc-demo-note')).toBeNull();
  });

  it('turns a type on through the data layer, which asks Health Connect for that one permission', async () => {
    const setHealthConnectType = jest.fn(async () => true);
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { setHealthConnectType }));
    await fireEvent(screen.getByTestId('hc-toggle-sleep'), 'valueChange', true);
    expect(setHealthConnectType).toHaveBeenCalledWith('sleep', true);
  });

  it('offers the new types off, a sleep stage switch only with sleep on, and lean mass only with weight', async () => {
    const setHealthConnectSleepStages = jest.fn(async () => undefined);
    const off = view();
    const first = await render(withAppData(<HealthStoreScreen />, 'en', { healthConnect: off, setHealthConnectSleepStages }));
    for (const type of ['activeCalories', 'stepsExport', 'exerciseImport', 'leanBodyMass', 'menstruation']) expect(screen.getByTestId(`hc-toggle-${type}`).props.value).toBe(false);
    expect(screen.getByTestId('hc-toggle-sleepStages').props.disabled).toBe(true);
    expect(screen.getByTestId('hc-toggle-leanBodyMass').props.disabled).toBe(true);
    await first.unmount();
    const on = view({ granted: ['write:SleepSession'] }, { export: { ...defaultHealthConnectState().export, sleep: true } });
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect: on, setHealthConnectSleepStages }));
    expect(screen.getByTestId('hc-toggle-sleepStages').props.disabled).toBe(false);
    await fireEvent(screen.getByTestId('hc-toggle-sleepStages'), 'valueChange', true);
    expect(setHealthConnectSleepStages).toHaveBeenCalledWith(true);
  });

  it('lets lean body mass be turned off after weight was turned off', async () => {
    const state = defaultHealthConnectState();
    state.import.leanBodyMass = true;
    Platform.OS = 'android';
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect: view({}, state) }));
    expect(screen.getByTestId('hc-toggle-leanBodyMass').props.enabled).toBe(true);
    expect(screen.getByTestId('hc-toggle-bodyFat').props.enabled).toBe(false);
  });

  it('marks the six new switches New and explains a new type in detail once it is on', async () => {
    const state = defaultHealthConnectState();
    state.export.sleep = true;
    state.import.menstruation = true;
    Platform.OS = 'android';
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect: view({ granted: ['write:SleepSession', 'read:MenstruationFlow'] }, state) }));
    for (const type of ['sleepStages', 'activeCalories', 'stepsExport', 'exerciseImport', 'leanBodyMass', 'menstruation']) {
      expect(within(screen.getByTestId(`hc-row-${type}`)).getByTestId(`hc-new-${type}`)).toHaveTextContent(/New/i);
    }
    for (const type of ['heartRate', 'sleep', 'spo2', 'weight', 'steps']) expect(screen.queryByTestId(`hc-new-${type}`)).toBeNull();
    expect(screen.getByTestId('hc-row-menstruation')).toHaveTextContent(/Period days, for the cycle page/);
    expect(screen.getByTestId('hc-detail-menstruation')).toHaveTextContent(/never change/);
    expect(screen.queryByTestId('hc-detail-exerciseImport')).toBeNull();
    expect(screen.getByText('Send from OpenHoop')).toBeTruthy();
    expect(screen.getByText('Read into OpenHoop')).toBeTruthy();
    expect(screen.getByTestId('hc-manage-body')).toHaveTextContent(/asks Android once/);
    expect(screen.queryByTestId('hc-ios-missing')).toBeNull();
  });

  it('offers steps as its own read switch and reports what the last sync imported', async () => {
    const setHealthConnectType = jest.fn(async () => true);
    const healthConnect = view(
      { granted: ['read:Steps'] },
      { import: { weight: false, bodyFat: false, steps: true, exerciseImport: false, leanBodyMass: false, menstruation: false }, lastSync: { at: NOW_S, results: { steps: { status: 'ok', count: 12 } } } },
    );
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect, setHealthConnectType }));
    expect(screen.getByTestId('hc-toggle-steps').props.value).toBe(true);
    expect(screen.queryByTestId('hc-denied-steps')).toBeNull();
    expect(within(screen.getByTestId('hc-result-steps')).getByText('12 new or changed')).toBeTruthy();
    await fireEvent(screen.getByTestId('hc-toggle-steps'), 'valueChange', false);
    expect(setHealthConnectType).toHaveBeenCalledWith('steps', false);
  });

  it('keeps body fat off until weight is read', async () => {
    await openConnections(withAppData(<IntegrationsScreen />));
    expect(screen.getByTestId('hc-toggle-bodyFat').props.disabled).toBe(true);
  });

  it('flags enabled types that Health Connect does not allow and offers to ask again', async () => {
    const requestHealthConnectAccess = jest.fn(async () => undefined);
    const state = defaultHealthConnectState();
    state.export.hrv = true;
    state.export.sleep = true;
    await openConnections(
      withAppData(<IntegrationsScreen />, 'en', {
        healthConnect: view({ granted: ['write:SleepSession'] }, state),
        requestHealthConnectAccess,
      }),
    );
    expect(screen.getByTestId('hc-denied-hrv')).toBeTruthy();
    expect(screen.queryByTestId('hc-denied-sleep')).toBeNull();
    expect(within(screen.getByTestId('hc-status')).getByText('On')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('hc-allow'));
    expect(requestHealthConnectAccess).toHaveBeenCalled();
  });

  it('syncs on demand and shows the last sync with per-type counts and failures', async () => {
    const syncHealthConnect = jest.fn(async () => undefined);
    const state = defaultHealthConnectState();
    state.export.sleep = true;
    state.import.weight = true;
    state.lastSync = {
      at: NOW_S - 120,
      results: { sleep: { status: 'ok', count: 4 }, weight: { status: 'ok', count: 2 }, hrv: { status: 'error', step: 'write' }, spo2: { status: 'denied' } },
    };
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect: view({}, state), syncHealthConnect, settings: bandSettings() }));
    await fireEvent.press(screen.getByTestId('hc-sync'));
    expect(syncHealthConnect).toHaveBeenCalled();
    expect(screen.getByTestId('hc-status-title')).toHaveTextContent('Some access is missing');
    expect(screen.getByTestId('hc-last-sync')).toHaveTextContent('Last synced 2 min ago, 6 records');
    expect(within(screen.getByTestId('hc-result-sleep')).getByText('4 written')).toBeTruthy();
    expect(within(screen.getByTestId('hc-result-weight')).getByText('2 new or changed')).toBeTruthy();
    expect(within(screen.getByTestId('hc-result-hrv')).getByText('Could not write')).toBeTruthy();
    expect(within(screen.getByTestId('hc-result-spo2')).getByText('Permission missing')).toBeTruthy();
  });

  it('disables sync while it runs', async () => {
    const state = defaultHealthConnectState();
    state.export.sleep = true;
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect: view({ syncing: true }, state) }));
    expect(screen.getByTestId('hc-sync').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByText('Syncing…')).toBeTruthy();
  });

  it('says that demo data is never written', async () => {
    await openConnections(withAppData(<IntegrationsScreen />));
    expect(screen.getByTestId('hc-demo-note')).toBeTruthy();
  });

  it('turns sync after band sync on and opens Health Connect to manage access', async () => {
    const setHealthConnectAfterSync = jest.fn(async () => undefined);
    const openHealthConnectSettings = jest.fn();
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { setHealthConnectAfterSync, openHealthConnectSettings }));
    await fireEvent(screen.getByTestId('hc-toggle-after-sync'), 'valueChange', true);
    expect(setHealthConnectAfterSync).toHaveBeenCalledWith(true);
    await fireEvent.press(screen.getByTestId('hc-manage'));
    expect(openHealthConnectSettings).toHaveBeenCalled();
  });

  it('links to the Play Store when Health Connect is missing or outdated', async () => {
    const installHealthConnect = jest.fn(async () => undefined);
    const refreshHealthConnect = jest.fn(async () => undefined);
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect: view({ availability: 'not-installed' }), installHealthConnect, refreshHealthConnect }));
    expect(screen.queryByTestId('hc-panel')).toBeNull();
    await fireEvent.press(screen.getByTestId('hc-not-installed-action'));
    expect(installHealthConnect).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('hc-not-installed-recheck'));
    expect(refreshHealthConnect).toHaveBeenCalled();
    await openConnections(withAppData(<IntegrationsScreen />, 'nl', { healthConnect: view({ availability: 'update-required' }) }));
    expect(screen.getByText('Health Connect bijwerken')).toBeTruthy();
  });

  it('shows Android only on other phones', async () => {
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect: view({ availability: 'unsupported' }) }));
    expect(screen.getByTestId('hc-unsupported')).toBeTruthy();
    expect(within(screen.getByTestId('hc-status')).getByText('Android only')).toBeTruthy();
    expect(screen.queryByTestId('hc-sync')).toBeNull();
  });
});

describe('Integrations (M4) layout', () => {
  it('opens Apple Health on iOS and marks Health Connect Android only', async () => {
    onIphone();
    const setHealthConnectType = jest.fn(async () => true);
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect: view({}), setHealthConnectType }));
    expect(within(screen.getByTestId('health-connect-status')).getByText('Android only')).toBeTruthy();
    expect(screen.getByText('Send from OpenHoop')).toBeTruthy();
    expect(screen.getByText('Share data with the Health app on this iPhone. Scores are never sent.')).toBeTruthy();
    expect(screen.getByTestId('hc-read-note')).toBeTruthy();
    await fireEvent(screen.getByTestId('hc-toggle-sleep'), 'valueChange', true);
    expect(setHealthConnectType).toHaveBeenCalledWith('sleep', true);
  });

  it('offers sleep stages, active calories and steps to Apple Health', async () => {
    onIphone();
    const state = defaultHealthConnectState();
    state.export.sleep = true;
    const setHealthConnectType = jest.fn(async () => true);
    const setHealthConnectSleepStages = jest.fn(async () => undefined);
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect: view({ granted: ['write:SleepSession'] }, state), setHealthConnectType, setHealthConnectSleepStages }));
    for (const type of ['activeCalories', 'stepsExport']) {
      await fireEvent(screen.getByTestId(`hc-toggle-${type}`), 'valueChange', true);
      expect(setHealthConnectType).toHaveBeenCalledWith(type, true);
    }
    await fireEvent(screen.getByTestId('hc-toggle-sleepStages'), 'valueChange', true);
    expect(setHealthConnectSleepStages).toHaveBeenCalledWith(true);
  });

  it('lists the three Android-only types on iPhone as not available yet, without a New mark', async () => {
    onIphone();
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect: view({}) }));
    expect(screen.getByTestId('hc-ios-missing')).toHaveTextContent(/3 types are not on iPhone yet/);
    for (const type of ['exerciseImport', 'leanBodyMass', 'menstruation']) {
      expect(screen.getByTestId(`hc-toggle-${type}`).props.disabled).toBe(true);
      expect(screen.getByTestId(`hc-row-${type}`)).toHaveTextContent(/Not available on iPhone yet/);
      expect(screen.queryByTestId(`hc-new-${type}`)).toBeNull();
    }
  });

  it('keeps HRV and skin temperature in the Apple Health list, switched off with the reason', async () => {
    onIphone();
    await openConnections(withAppData(<IntegrationsScreen />, 'en', { healthConnect: view({}) }));
    expect(screen.getByTestId('hc-toggle-hrv').props.disabled).toBe(true);
    expect(screen.getByTestId('hc-row-hrv')).toHaveTextContent(/SDNN/);
    expect(screen.getByTestId('hc-toggle-skinTemperature').props.disabled).toBe(true);
    expect(screen.getByTestId('hc-row-skinTemperature')).toHaveTextContent(/wrist temperature/);
  });

  it('explains a copy that was signed without Apple Health', async () => {
    onIphone();
    await openConnections(withAppData(<IntegrationsScreen />, 'nl', { healthConnect: view({ availability: 'not-entitled' }) }));
    expect(screen.getByTestId('hc-not-entitled')).toHaveTextContent(/gratis Apple ID/);
    expect(within(screen.getByTestId('hc-status')).getByText('Niet in deze kopie')).toBeTruthy();
    expect(screen.queryByTestId('hc-sync')).toBeNull();
  });

  it('opens Health Connect on Android and says Apple Health is iPhone only', async () => {
    await openConnections(withAppData(<IntegrationsScreen />));
    expect(screen.getByTestId('hc-toggle-sleep')).toBeTruthy();
    expect(within(screen.getByTestId('apple-health-status')).getByText('iPhone only')).toBeTruthy();
  });

  it('switches Strava auto-share and picks the types to share', async () => {
    const updateUserData = jest.fn(async () => true);
    const base = fixtureAppData();
    const first = await render(withAppData(<StravaSettingsScreen />, 'en', { updateUserData }));
    expect(screen.getByText('Share by itself')).toBeTruthy();
    expect(screen.getByText('You share each activity yourself')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'By type' }));
    expect(updateUserData).toHaveBeenCalledWith({ stravaAutoShare: { mode: 'byType', types: ['running', 'cycling'], since: NOW_S } });
    const userData = { ...base.userData, stravaAutoShare: { mode: 'byType' as const, types: ['running' as const, 'cycling' as const], since: NOW_S } };
    await first.unmount();
    await render(withAppData(<StravaSettingsScreen />, 'en', { updateUserData, userData }));
    expect(screen.getByText('Auto-share: Running, Cycling')).toBeTruthy();
    expect(screen.getByTestId('auto-share-needs-connection')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('auto-share-type-swimming'));
    expect(updateUserData).toHaveBeenLastCalledWith({ stravaAutoShare: { mode: 'byType', types: ['running', 'cycling', 'swimming'], since: NOW_S } });
  });
});

describe('Strava auto-share runner', () => {
  const connected: StravaState = { ready: true, hasClient: true, connection: 'connected', busy: null, error: null, revokeFailed: false, ledger: {}, uploading: null, uploadErrors: {} };

  function setup(mode: 'all' | 'manual', state: StravaState = connected, source: 'band' | 'demo' = 'band') {
    const base = fixtureAppData();
    const today = base.days[base.days.length - 1];
    const start = (today?.start ?? 0) + 3_600;
    const activities = [
      {
        id: 7,
        deviceId: 1,
        source: 'manual' as const,
        detectedStart: null,
        type: 'running',
        start,
        end: start + 1_800,
        paused: [],
        note: null,
        deletedAt: null,
        metrics: { activeS: 1_800, load: null, loadReason: 'no-data', zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: null, maxHr: null, hrSeconds: 0, activeMinutes: null },
        createdAt: start,
        updatedAt: start,
      },
    ];
    const userData = { ...base.userData, network: STRAVA_ON, stravaAutoShare: { mode, types: [], since: mode === 'manual' ? null : start - 60 } };
    const upload = jest.fn(async () => true);
    const heartRateBetween = jest.fn(async () => [{ t: start + 60, hr: 140 }]);
    const settings = { ...base.settings, dataSource: source };
    return { upload, heartRateBetween, start, element: withAppData(<AutoShareRunner controller={{ upload }} state={state} now={() => start + 7_200} />, 'en', { userData, activities, heartRateBetween, settings }) };
  }

  it('uploads a finished activity once with its heart rate when auto-share is on', async () => {
    const { upload, start, element } = setup('all');
    await render(element);
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    expect(upload).toHaveBeenCalledWith(expect.objectContaining({ key: 'activity:7', type: 'running', name: 'Running', startS: start, heartRate: [{ t: start + 60, hr: 140 }] }));
  });

  it('sends nothing in manual mode, while Strava is not connected or from the demo band', async () => {
    const manual = setup('manual');
    await render(manual.element);
    const offline = setup('all', { ...connected, connection: 'none' });
    await render(offline.element);
    const demo = setup('all', connected, 'demo');
    await render(demo.element);
    expect(manual.upload).not.toHaveBeenCalled();
    expect(offline.upload).not.toHaveBeenCalled();
    expect(demo.upload).not.toHaveBeenCalled();
  });
});

describe('Welcome (A1) "I already have data"', () => {
  it('opens the data page, where the official export is imported, like the official-app step does', async () => {
    await render(withAppData(<WelcomeScreen />));
    await fireEvent.press(screen.getByTestId('welcome-skip'));
    await fireEvent.press(screen.getByTestId('welcome-have-data'));
    expect(router.push).toHaveBeenCalledWith('/you/data');
  });
});

describe('Body log source labels', () => {
  it('labels imported entries with Health Connect and the app they came from', async () => {
    const entries: BodyMeasurement[] = [
      { id: 1, day: '2026-11-20', weightKg: 80, bodyFatPct: null, createdAt: 1, source: 'manual', origin: null },
      { id: 2, day: '2026-11-21', weightKg: 79.5, bodyFatPct: null, createdAt: 2, source: 'health_connect', origin: 'com.example.scale' },
      { id: 3, day: '2026-11-22', weightKg: 79.4, bodyFatPct: null, createdAt: 3, source: 'health_connect', origin: null },
    ];
    await render(withAppData(<BodyCompositionScreen />, 'en', { bodyMeasurements: entries }));
    expect(screen.queryByTestId('body-source-1')).toBeNull();
    expect(screen.getByTestId('body-source-2')).toHaveTextContent('From Health Connect (Example)');
    expect(screen.getByTestId('body-source-3')).toHaveTextContent('From Health Connect');
  });
});

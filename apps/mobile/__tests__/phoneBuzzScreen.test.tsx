import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import type { InstallResult } from '@/data/apkInstall';
import { MAX_BUZZ_APPS, defaultPhoneBuzzPrefs, type PhoneBuzzPrefs } from '@/data/phoneBuzz';
import { defaultUserData, type UserData } from '@/data/userData';
import type { Language } from '@/data/types';
import type { AddOnStatus } from '@/lib/addOnsNative';
import type { BuzzResult, InstalledApp } from '@/lib/phoneBuzzNative';

import { withAppData } from './support/appData';

const mockPlatform = { ios: false, release: true };
const mockNative = {
  apps: jest.fn<Promise<InstalledApp[]>, []>(),
  test: jest.fn<Promise<BuzzResult>, []>(),
};
const mockChanges = new Set<() => void>();
const mockAddOns = {
  status: jest.fn<AddOnStatus, [string]>(),
  openNotificationAccess: jest.fn((_packageName: string, _listener: string) => true),
  openAppInfo: jest.fn((_packageName: string) => true),
  remove: jest.fn((_packageName: string) => true),
  onChange: (listener: () => void) => {
    mockChanges.add(listener);
    return () => mockChanges.delete(listener);
  },
};
const mockInstall = jest.fn<Promise<InstallResult>, []>();

jest.mock('@/lib/platform', () => ({ isIos: () => mockPlatform.ios }));
jest.mock('@/lib/updates/buildKind', () => ({ signedWithReleaseKey: () => mockPlatform.release }));
jest.mock('@/lib/phoneBuzzNative', () => ({
  get phoneBuzzNative() {
    return mockNative;
  },
}));
jest.mock('@/data/apkInstallNative', () => ({ nativeInstallDeps: () => ({}) }));
jest.mock('@/lib/addOnsNative', () => ({
  get addOnsNative() {
    return mockAddOns;
  },
}));
jest.mock('@/data/addOns', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/data/addOns'),
  installAddOn: () => mockInstall(),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '0.4.0' } } }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'dismiss' })), WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' } }));

import * as WebBrowser from 'expo-web-browser';

import PhoneBuzzScreen from '@/app/settings/phone-buzz';
import PhoneBuzzAppsScreen from '@/app/settings/phone-buzz-apps';
import { useAddOnWatch } from '@/ui/addOns/useAddOns';

const MISSING: AddOnStatus = { installed: false, versionCode: 0, versionName: '', sameKey: false, notificationAccess: false };
const NO_ACCESS: AddOnStatus = { installed: true, versionCode: 1, versionName: '1.0', sameKey: true, notificationAccess: false };
const READY: AddOnStatus = { ...NO_ACCESS, notificationAccess: true };
const APPS: InstalledApp[] = [
  { packageName: 'com.example.zebra', label: 'Zebra', icon: 'data:image/png;base64,AAAA' },
  { packageName: 'com.example.apple', label: 'apple notes', icon: 'data:image/png;base64,AAAA' },
  { packageName: 'com.example.mail', label: 'Mail', icon: 'data:image/png;base64,AAAA' },
];

const listeners: ((state: AppStateStatus) => void)[] = [];
let saved: UserData;
let patches: Partial<UserData>[];

/** The root of the app does this. */
function Watch() {
  useAddOnWatch();
  return null;
}

async function show(node: ReactNode, prefs: Partial<PhoneBuzzPrefs>, language: Language = 'en'): Promise<void> {
  const start: UserData = { ...defaultUserData(), phoneBuzz: { ...defaultPhoneBuzzPrefs(), ...prefs } };
  saved = start;
  function Host() {
    const [userData, setUserData] = useState<UserData>(start);
    return withAppData(
      <>
        <Watch />
        {node}
      </>,
      language,
      {
        userData,
        updateUserData: async (patch) => {
          patches.push(patch);
          saved = { ...saved, ...patch };
          setUserData(saved);
          return true;
        },
        reviseUserData: async (revise) => {
          const patch = revise(saved);
          if (patch === null) return true;
          patches.push(patch);
          saved = { ...saved, ...patch };
          setUserData(saved);
          return true;
        },
      },
    );
  }
  await render(<Host />);
}

async function comeBack(status: AddOnStatus): Promise<void> {
  mockAddOns.status.mockReturnValue(status);
  await act(async () => listeners.forEach((listener) => listener('active')));
}

async function androidReports(status: AddOnStatus): Promise<void> {
  mockAddOns.status.mockReturnValue(status);
  await act(async () => mockChanges.forEach((listener) => listener()));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPlatform.ios = false;
  mockPlatform.release = true;
  mockAddOns.status.mockReturnValue(MISSING);
  mockNative.apps.mockResolvedValue(APPS);
  mockNative.test.mockResolvedValue('played');
  mockInstall.mockResolvedValue({ ok: true });
  patches = [];
  listeners.length = 0;
  mockChanges.clear();
  jest.mocked(AppState.addEventListener).mockImplementation((_type, listener) => {
    listeners.push(listener);
    return { remove: () => undefined };
  });
});

describe('phone buzz page', () => {
  it('shows one switch and what it does while it is off', async () => {
    await show(<PhoneBuzzScreen />, {});
    expect(screen.getByTestId('phone-buzz-what')).toHaveTextContent(/Calls, alarms and the apps you pick/);
    expect(screen.queryByTestId('phone-buzz-install')).toBeNull();
    expect(screen.queryByTestId('phone-buzz-remove')).toBeNull();
    await fireEvent(screen.getByTestId('phone-buzz-on'), 'valueChange', true);
    expect(saved.phoneBuzz.on).toBe(true);
    expect(screen.getByTestId('phone-buzz-install')).toBeTruthy();
  });

  it('says what the add-on sees before it offers to install it', async () => {
    await show(<PhoneBuzzScreen />, { on: true });
    expect(screen.getByTestId('phone-buzz-sees')).toHaveTextContent(/which app a notification is from and whether it is a call or an alarm, never what it says/);
    await fireEvent.press(screen.getByTestId('phone-buzz-install'));
    expect(mockInstall).toHaveBeenCalledTimes(1);
  });

  it('says so when Android did not install the add-on, and links to the guide', async () => {
    await show(<PhoneBuzzScreen />, { on: true });
    expect(screen.queryByTestId('phone-buzz-not-installed')).toBeNull();
    await fireEvent.press(screen.getByTestId('phone-buzz-install'));
    await comeBack(MISSING);
    expect(screen.getByTestId('phone-buzz-not-installed')).toHaveTextContent(/Android did not install the add-on. OpenHoop itself keeps working./);
    await fireEvent.press(screen.getByTestId('phone-buzz-guide'));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://github.com/DarioDML/OpenHoop/blob/master/docs/phone-buzz.md', expect.anything());
  });

  it('links to the Dutch guide in Dutch', async () => {
    await show(<PhoneBuzzScreen />, { on: true }, 'nl');
    await fireEvent.press(screen.getByTestId('phone-buzz-install'));
    await fireEvent.press(screen.getByTestId('phone-buzz-guide'));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://github.com/DarioDML/OpenHoop/blob/master/docs/phone-buzz.nl.md', expect.anything());
  });

  it('sends to Privacy when Updates is off', async () => {
    mockInstall.mockResolvedValue({ ok: false, reason: 'network-off' });
    await show(<PhoneBuzzScreen />, { on: true });
    await fireEvent.press(screen.getByTestId('phone-buzz-install'));
    expect(screen.getByTestId('phone-buzz-failed-network-off')).toBeTruthy();
    expect(screen.queryByTestId('phone-buzz-not-installed')).toBeNull();
    await fireEvent.press(screen.getByTestId('phone-buzz-open-privacy'));
    expect(router.push).toHaveBeenCalledWith('/you/privacy/updates');
  });

  it('explains a test build instead of offering an add-on with another key', async () => {
    mockPlatform.release = false;
    await show(<PhoneBuzzScreen />, { on: true });
    expect(screen.getByTestId('phone-buzz-test-build')).toBeTruthy();
    expect(screen.queryByTestId('phone-buzz-install')).toBeNull();
  });

  it('asks for notification access and shows the restricted settings step', async () => {
    mockAddOns.status.mockReturnValue(NO_ACCESS);
    await show(<PhoneBuzzScreen />, { on: true });
    await fireEvent.press(screen.getByTestId('phone-buzz-access'));
    expect(mockAddOns.openNotificationAccess).toHaveBeenCalledWith('app.openhoop.buzz', 'app.openhoop.buzz.BuzzListener');
    expect(screen.getByTestId('phone-buzz-restricted')).toHaveTextContent(/Allow restricted settings/);
    await fireEvent.press(screen.getByTestId('phone-buzz-app-info'));
    expect(mockAddOns.openAppInfo).toHaveBeenCalledWith('app.openhoop.buzz');
  });

  it('hands the settings over as soon as the add-on is there and again once it has access', async () => {
    await show(<PhoneBuzzScreen />, { on: true });
    expect(patches).toEqual([]);
    await comeBack(NO_ACCESS);
    expect(patches).toEqual([{ phoneBuzz: saved.phoneBuzz }]);
    await comeBack(READY);
    expect(patches).toHaveLength(2);
    await comeBack(READY);
    expect(patches).toHaveLength(2);
    expect(screen.getByTestId('phone-buzz-calls')).toBeTruthy();
  });

  it('hands the settings over when the add-on was set up outside this page', async () => {
    mockAddOns.status.mockReturnValue(MISSING);
    await show(<PhoneBuzzScreen />, { on: true });
    expect(patches).toEqual([]);
    await comeBack(READY);
    expect(patches).toEqual([{ phoneBuzz: saved.phoneBuzz }]);
  });

  it('stays off when it is switched off while the add-on is being installed', async () => {
    await show(<PhoneBuzzScreen />, { on: true });
    await fireEvent.press(screen.getByTestId('phone-buzz-install'));
    await fireEvent(screen.getByTestId('phone-buzz-on'), 'valueChange', false);
    await androidReports(NO_ACCESS);
    expect(saved.phoneBuzz.on).toBe(false);
  });

  it('stays off when a choice is made just as the add-on is removed', async () => {
    mockAddOns.status.mockReturnValue(READY);
    await show(<PhoneBuzzScreen />, { on: true });
    const calls = screen.getByTestId('phone-buzz-calls');
    mockAddOns.status.mockReturnValue(MISSING);
    await act(async () => {
      mockChanges.forEach((listener) => listener());
      void fireEvent(calls, 'valueChange', false);
    });
    expect(saved.phoneBuzz).toMatchObject({ on: false, calls: false });
  });

  it('stays off when an app is chosen just as the add-on is removed', async () => {
    mockAddOns.status.mockReturnValue(READY);
    await show(<PhoneBuzzAppsScreen />, { on: true });
    const mail = await screen.findByTestId('toggle-com.example.mail');
    mockAddOns.status.mockReturnValue(MISSING);
    await act(async () => {
      mockChanges.forEach((listener) => listener());
      void fireEvent(mail, 'valueChange', true);
    });
    expect(saved.phoneBuzz).toMatchObject({ on: false, apps: ['com.example.mail'] });
  });

  it('asks again when notification access was taken away', async () => {
    mockAddOns.status.mockReturnValue(READY);
    await show(<PhoneBuzzScreen />, { on: true });
    await comeBack(NO_ACCESS);
    expect(screen.getByTestId('phone-buzz-access')).toBeTruthy();
    expect(screen.queryByTestId('phone-buzz-calls')).toBeNull();
  });

  it('explains an add-on that does not belong to this app', async () => {
    mockAddOns.status.mockReturnValue({ ...READY, sameKey: false });
    await show(<PhoneBuzzScreen />, { on: true });
    expect(screen.getByTestId('phone-buzz-other-key')).toBeTruthy();
    expect(screen.queryByTestId('phone-buzz-calls')).toBeNull();
    await fireEvent.press(screen.getByTestId('phone-buzz-remove'));
    expect(mockAddOns.remove).toHaveBeenCalledWith('app.openhoop.buzz');
  });

  it('offers the newer add-on', async () => {
    mockAddOns.status.mockReturnValue({ ...READY, versionCode: 0 });
    await show(<PhoneBuzzScreen />, { on: true });
    expect(screen.getByTestId('phone-buzz-outdated')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('phone-buzz-install'));
    expect(mockInstall).toHaveBeenCalledTimes(1);
  });

  it('keeps each choice once everything is ready', async () => {
    mockAddOns.status.mockReturnValue(READY);
    await show(<PhoneBuzzScreen />, { on: true, apps: ['com.example.mail'] });
    await fireEvent(screen.getByTestId('phone-buzz-calls-in-quiet'), 'valueChange', true);
    await fireEvent(screen.getByTestId('phone-buzz-alarms'), 'valueChange', false);
    expect(saved.phoneBuzz).toEqual({ on: true, calls: true, callsInQuiet: true, alarms: false, apps: ['com.example.mail'] });
    await fireEvent(screen.getByTestId('phone-buzz-calls'), 'valueChange', false);
    expect(screen.getByTestId('phone-buzz-calls-in-quiet').props.disabled).toBe(true);
    expect(screen.getByTestId('phone-buzz-apps')).toHaveTextContent(/1 app/);
    await fireEvent.press(screen.getByTestId('phone-buzz-apps'));
    expect(router.push).toHaveBeenCalledWith('/settings/phone-buzz-apps');
  });

  it.each<[BuzzResult, RegExp]>([
    ['played', /The band buzzed/],
    ['off-wrist', /not on your wrist/],
    ['no-band', /did not answer/],
    ['held', /ECG/],
    ['off', /Pair a band/],
  ])('says in words how the test buzz went: %s', async (result, words) => {
    mockAddOns.status.mockReturnValue(READY);
    mockNative.test.mockResolvedValue(result);
    await show(<PhoneBuzzScreen />, { on: true });
    await fireEvent.press(screen.getByTestId('phone-buzz-test'));
    await waitFor(() => expect(screen.getByTestId('phone-buzz-test-result')).toHaveTextContent(words));
  });

  it('keeps Remove add-on in reach while the feature is off', async () => {
    mockAddOns.status.mockReturnValue(READY);
    await show(<PhoneBuzzScreen />, { on: false });
    await fireEvent.press(screen.getByTestId('phone-buzz-remove'));
    expect(mockAddOns.remove).toHaveBeenCalledWith('app.openhoop.buzz');
    expect(screen.queryByTestId('phone-buzz-calls')).toBeNull();
  });

  it('switches the feature off once Android has really removed the add-on, and keeps the choices', async () => {
    mockAddOns.status.mockReturnValue(READY);
    await show(<PhoneBuzzScreen />, { on: true, alarms: false, apps: ['com.example.mail'] });
    await fireEvent.press(screen.getByTestId('phone-buzz-remove'));
    await comeBack(READY);
    expect(saved.phoneBuzz.on).toBe(true);
    await androidReports(MISSING);
    expect(saved.phoneBuzz).toEqual({ on: false, calls: true, callsInQuiet: false, alarms: false, apps: ['com.example.mail'] });
    expect(screen.queryByTestId('phone-buzz-remove')).toBeNull();
    expect(screen.queryByTestId('phone-buzz-install')).toBeNull();
  });

  it('changes nothing when the wearer cancels the removal', async () => {
    mockAddOns.status.mockReturnValue(READY);
    await show(<PhoneBuzzScreen />, { on: true });
    const before = patches.length;
    await fireEvent.press(screen.getByTestId('phone-buzz-remove'));
    await comeBack(READY);
    expect(patches).toHaveLength(before);
    expect(screen.getByTestId('phone-buzz-calls')).toBeTruthy();
  });

  it('offers our add-on once the copy from someone else is gone', async () => {
    mockAddOns.status.mockReturnValue({ ...READY, sameKey: false });
    await show(<PhoneBuzzScreen />, { on: true });
    await androidReports(MISSING);
    expect(saved.phoneBuzz.on).toBe(true);
    expect(screen.getByTestId('phone-buzz-install')).toBeTruthy();
  });

  it('only says Android only on iPhone', async () => {
    mockPlatform.ios = true;
    await show(<PhoneBuzzScreen />, { on: true });
    expect(screen.getByTestId('phone-buzz-android-only')).toBeTruthy();
    expect(screen.queryByTestId('phone-buzz-on')).toBeNull();
  });
});

describe('choosing apps', () => {
  const rows = (): string[] => screen.getAllByTestId(/^toggle-/).map((row) => String(row.props.testID).replace('toggle-', ''));

  it('sorts by name with the chosen apps on top and keeps that order while choosing', async () => {
    await show(<PhoneBuzzAppsScreen />, { on: true, apps: ['com.example.zebra'] });
    await screen.findByTestId('buzz-app-com.example.zebra');
    expect(rows()).toEqual(['com.example.zebra', 'com.example.apple', 'com.example.mail']);
    await fireEvent(screen.getByTestId('toggle-com.example.mail'), 'valueChange', true);
    expect(saved.phoneBuzz.apps).toEqual(['com.example.zebra', 'com.example.mail']);
    expect(rows()).toEqual(['com.example.zebra', 'com.example.apple', 'com.example.mail']);
  });

  it('searches by name', async () => {
    await show(<PhoneBuzzAppsScreen />, { on: true });
    await screen.findByTestId('buzz-app-com.example.zebra');
    await fireEvent.changeText(screen.getByTestId('buzz-app-search'), ' APPLE ');
    expect(rows()).toEqual(['com.example.apple']);
    await fireEvent.changeText(screen.getByTestId('buzz-app-search'), 'zzqx');
    expect(screen.getByTestId('buzz-apps-none')).toBeTruthy();
  });

  it('shows a chosen app that is gone and lets it be removed', async () => {
    await show(<PhoneBuzzAppsScreen />, { on: true, apps: ['com.example.gone'] });
    expect(await screen.findByTestId('buzz-app-com.example.gone')).toHaveTextContent(/Not installed/);
    await fireEvent(screen.getByTestId('toggle-com.example.gone'), 'valueChange', false);
    expect(saved.phoneBuzz.apps).toEqual([]);
  });

  it('stops at the most apps the add-on takes', async () => {
    const full = Array.from({ length: MAX_BUZZ_APPS }, (_, i) => `com.example.app${i}`);
    await show(<PhoneBuzzAppsScreen />, { on: true, apps: full });
    expect((await screen.findByTestId('toggle-com.example.mail')).props.disabled).toBe(true);
    expect(screen.getByTestId('toggle-com.example.app0').props.disabled).toBe(false);
    expect(screen.getByTestId('buzz-apps-full')).toBeTruthy();
  });
});

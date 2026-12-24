import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';

import type { InstallFailure, InstallResult } from '@/data/apkInstall';
import type { Language } from '@/data/types';
import { defaultUserData, type UserData } from '@/data/userData';
import type { AddOnStatus } from '@/lib/addOnsNative';

import { withAppData } from './support/appData';

const mockEnv = { ios: false, release: true, params: {} as Record<string, string> };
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
type Progress = (fraction: number) => void;
const mockInstall = jest.fn<Promise<InstallResult>, [Progress]>();

jest.mock('@/lib/platform', () => ({ isIos: () => mockEnv.ios }));
jest.mock('@/lib/updates/buildKind', () => ({ signedWithReleaseKey: () => mockEnv.release }));
jest.mock('@/data/apkInstallNative', () => ({ nativeInstallDeps: () => ({}) }));
jest.mock('@/lib/addOnsNative', () => ({
  get addOnsNative() {
    return mockAddOns;
  },
}));
jest.mock('@/data/addOns', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/data/addOns'),
  installAddOn: (_addOn: unknown, _version: unknown, _request: unknown, _deps: unknown, onProgress: Progress) => mockInstall(onProgress),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockEnv.params,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '0.4.0' } } }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'dismiss' })), WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' } }));

import * as WebBrowser from 'expo-web-browser';

import AddOnsScreen from '@/app/you/add-ons/index';
import AddOnScreen from '@/app/you/add-ons/[id]';
import { useAddOnWatch } from '@/ui/addOns/useAddOns';

const MISSING: AddOnStatus = { installed: false, versionCode: 0, versionName: '', sameKey: false, notificationAccess: false };
const NO_ACCESS: AddOnStatus = { installed: true, versionCode: 1, versionName: '1.0', sameKey: true, notificationAccess: false };
const READY: AddOnStatus = { ...NO_ACCESS, notificationAccess: true };
const OUTDATED: AddOnStatus = { ...READY, versionCode: 0, versionName: '0.9' };
const OTHER_KEY: AddOnStatus = { ...NO_ACCESS, sameKey: false };

let saved: UserData;
let change: (patch: Partial<UserData>) => Promise<boolean>;
let failingSaves = 0;
let saveQueue: Promise<unknown> = Promise.resolve();
let openPage: (node: ReactNode) => void;

/** The root of the app does this. */
function Watch() {
  useAddOnWatch();
  return null;
}

async function show(first: ReactNode, status: AddOnStatus, on = false, language: Language = 'en'): Promise<void> {
  mockAddOns.status.mockReturnValue(status);
  const base = defaultUserData();
  const start: UserData = { ...base, phoneBuzz: { ...base.phoneBuzz, on } };
  saved = start;
  function Host() {
    const [userData, setUserData] = useState<UserData>(start);
    const [node, setNode] = useState<ReactNode>(first);
    openPage = setNode;
    change = async (patch) => {
      saved = { ...saved, ...patch };
      setUserData(saved);
      return true;
    };
    return withAppData(
      <>
        <Watch />
        {node}
      </>,
      language,
      {
        userData,
        updateUserData: change,
        reviseUserData: (revise) => {
          const run = saveQueue.then(async () => {
            if (failingSaves === 0) return change(revise(saved) ?? {});
            failingSaves -= 1;
            return false;
          });
          saveQueue = run;
          return run;
        },
      },
    );
  }
  await render(<Host />);
}

async function androidReports(status: AddOnStatus): Promise<void> {
  mockAddOns.status.mockReturnValue(status);
  await act(async () => mockChanges.forEach((listener) => listener()));
}

const list = <AddOnsScreen />;
const detail = <AddOnScreen />;
const status = () => screen.getByTestId('add-on-status-buzz');
const installButton = () => screen.getByTestId('add-on-install-buzz');

beforeEach(() => {
  jest.clearAllMocks();
  mockChanges.clear();
  failingSaves = 0;
  saveQueue = Promise.resolve();
  mockEnv.ios = false;
  mockEnv.release = true;
  mockEnv.params = { id: 'buzz' };
  mockInstall.mockResolvedValue({ ok: true });
});

describe('add-ons list', () => {
  it('offers a missing add-on and opens its page', async () => {
    await show(list, MISSING);
    expect(screen.getByTestId('add-on-card-buzz')).toHaveTextContent(/OpenHoop Buzz.*Not installed.*Calls, phone alarms and the apps you pick buzz the band/);
    expect(installButton()).toHaveTextContent('Install');
    expect(screen.queryByText('You can add')).toBeNull();
    await fireEvent.press(screen.getByTestId('add-on-about-buzz'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/you/add-ons/[id]', params: { id: 'buzz' } });
  });

  it('shows how far the download is, and switches the feature on once Android installed it', async () => {
    let finish: (result: InstallResult) => void = () => undefined;
    let progress: Progress = () => undefined;
    mockInstall.mockImplementation((onProgress) => {
      progress = onProgress;
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    await show(list, MISSING);
    await fireEvent.press(installButton());
    await act(async () => progress(0.42));
    expect(installButton()).toHaveTextContent(/42/);
    expect(status()).toHaveTextContent('Downloading');
    await fireEvent.press(installButton());
    expect(mockInstall).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true }));
    expect(saved.phoneBuzz.on).toBe(false);
    await androidReports(NO_ACCESS);
    expect(saved.phoneBuzz.on).toBe(true);
    expect(screen.queryByTestId('add-on-problem-closed')).toBeNull();
    await fireEvent.press(screen.getByTestId('add-on-access-buzz'));
    expect(mockAddOns.openNotificationAccess).toHaveBeenCalledWith('app.openhoop.buzz', 'app.openhoop.buzz.BuzzListener');
    await androidReports(READY);
    expect(screen.queryByTestId('add-on-card-buzz')).toBeNull();
    expect(screen.getByTestId('add-on-row-buzz')).toHaveTextContent(/Installed and on/);
  });

  it('keeps a download going from the list to the page of the add-on', async () => {
    mockInstall.mockImplementation((onProgress) => {
      onProgress(0.6);
      return new Promise(() => undefined);
    });
    await show(
      <>
        <AddOnsScreen />
        <AddOnScreen />
      </>,
      MISSING,
    );
    const [inList] = screen.getAllByTestId('add-on-install-buzz');
    if (inList === undefined) throw new Error('no install button in the list');
    await fireEvent.press(inList);
    const buttons = screen.getAllByTestId('add-on-install-buzz');
    expect(buttons).toHaveLength(2);
    for (const button of buttons) expect(button).toHaveTextContent(/60/);
    await androidReports(READY);
  });

  it.each<[InstallFailure, RegExp]>([
    ['network-off', /Downloading is not allowed yet/],
    ['download-failed', /The download failed/],
    ['hash-mismatch', /The download was not right/],
    ['not-ours', /not signed by the maker of this OpenHoop/],
    ['install-failed', /Android could not open the installer/],
  ])('explains %s and leaves the feature off', async (reason, text) => {
    mockInstall.mockResolvedValue({ ok: false, reason });
    await show(list, MISSING);
    await fireEvent.press(installButton());
    expect(screen.getByTestId(`add-on-problem-${reason}`)).toHaveTextContent(text);
    expect(saved.phoneBuzz.on).toBe(false);
    expect(screen.queryByTestId('add-on-open-privacy') !== null).toBe(reason === 'network-off');
    expect(screen.queryByTestId('add-on-guide') !== null).toBe(reason === 'install-failed');
    await androidReports(NO_ACCESS);
    expect(saved.phoneBuzz.on).toBe(false);
  });

  it('opens the permission that downloads need', async () => {
    mockInstall.mockResolvedValue({ ok: false, reason: 'network-off' });
    await show(list, MISSING);
    await fireEvent.press(installButton());
    await fireEvent.press(screen.getByTestId('add-on-open-privacy'));
    expect(router.push).toHaveBeenCalledWith('/you/privacy/updates');
  });

  it('says so when Android did not install it, with the guide in the right language', async () => {
    await show(list, MISSING, false, 'nl');
    await fireEvent.press(installButton());
    expect(screen.getByTestId('add-on-problem-closed')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('add-on-guide'));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://github.com/DarioDML/OpenHoop/blob/master/docs/phone-buzz.nl.md', expect.anything());
  });

  it('forgets an old failure once the page was closed', async () => {
    mockInstall.mockResolvedValue({ ok: false, reason: 'download-failed' });
    await show(list, MISSING);
    await fireEvent.press(installButton());
    await act(async () => openPage(null));
    await act(async () => openPage(<AddOnsScreen />));
    expect(installButton()).toHaveTextContent('Install');
    expect(screen.queryByTestId('add-on-problem-download-failed')).toBeNull();
  });

  describe('when the page is closed during a download', () => {
    let finish: (result: InstallResult) => void;
    beforeEach(() => {
      mockInstall.mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
    });

    it('still switches a new add-on on', async () => {
      await show(list, MISSING);
      await fireEvent.press(installButton());
      await act(async () => openPage(null));
      mockAddOns.status.mockReturnValue(NO_ACCESS);
      await act(async () => finish({ ok: true }));
      expect(saved.phoneBuzz.on).toBe(true);
    });

    it('leaves a feature off that was switched off meanwhile', async () => {
      await show(list, OUTDATED, true);
      await fireEvent.press(installButton());
      await act(async () => openPage(null));
      await act(async () => void change({ phoneBuzz: { ...saved.phoneBuzz, on: false } }));
      mockAddOns.status.mockReturnValue(READY);
      await act(async () => finish({ ok: true }));
      expect(saved.phoneBuzz.on).toBe(false);
    });

    it('shows a failure on the next visit', async () => {
      await show(list, MISSING);
      await fireEvent.press(installButton());
      await act(async () => openPage(null));
      await act(async () => finish({ ok: false, reason: 'download-failed' }));
      await act(async () => openPage(<AddOnsScreen />));
      expect(screen.getByTestId('add-on-problem-download-failed')).toBeTruthy();
    });
  });

  it('does not stay busy when an install breaks off', async () => {
    mockInstall.mockRejectedValue(new Error('no storage'));
    await show(list, MISSING);
    await fireEvent.press(installButton());
    expect(screen.getByTestId('add-on-problem-download-failed')).toBeTruthy();
  });

  it('switches off after a removal in Android itself, with no add-on page open', async () => {
    await show(null, READY, true);
    await androidReports(MISSING);
    expect(saved.phoneBuzz.on).toBe(false);
  });

  it('tries again when a change could not be saved', async () => {
    await show(list, MISSING);
    await fireEvent.press(installButton());
    failingSaves = 1;
    await androidReports(NO_ACCESS);
    expect(saved.phoneBuzz.on).toBe(false);
    await androidReports(NO_ACCESS);
    expect(saved.phoneBuzz.on).toBe(true);
    failingSaves = 1;
    await androidReports(MISSING);
    expect(saved.phoneBuzz.on).toBe(true);
    await androidReports(MISSING);
    expect(saved.phoneBuzz.on).toBe(false);
  });

  it('still switches on when access is given while the first save is failing', async () => {
    await show(list, MISSING);
    await fireEvent.press(installButton());
    let release: () => void = () => undefined;
    saveQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    failingSaves = 1;
    await androidReports(NO_ACCESS);
    await androidReports(READY);
    expect(saved.phoneBuzz.on).toBe(false);
    await act(async () => release());
    expect(failingSaves).toBe(0);
    expect(saved.phoneBuzz.on).toBe(true);
  });

  it('still switches on when the page closes before the change is saved', async () => {
    await show(list, MISSING);
    await fireEvent.press(installButton());
    let release: () => void = () => undefined;
    saveQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await androidReports(NO_ACCESS);
    await act(async () => openPage(null));
    await act(async () => release());
    expect(saved.phoneBuzz.on).toBe(true);
  });

  it('still switches on when Android reports the install first and the page closes before the save', async () => {
    let finish: (result: InstallResult) => void = () => undefined;
    mockInstall.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await show(list, MISSING);
    await fireEvent.press(installButton());
    let release: () => void = () => undefined;
    saveQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await androidReports(NO_ACCESS);
    await act(async () => finish({ ok: true }));
    await act(async () => openPage(null));
    await act(async () => release());
    expect(saved.phoneBuzz.on).toBe(true);
  });

  it('switches on again after a removal that is still being saved', async () => {
    await show(detail, READY, true);
    let release: () => void = () => undefined;
    saveQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await androidReports(MISSING);
    await fireEvent.press(installButton());
    await act(async () => release());
    expect(saved.phoneBuzz.on).toBe(false);
    await androidReports(READY);
    expect(saved.phoneBuzz.on).toBe(true);
  });

  it.each([1, 2])('ends switched on when it is removed and installed again %i time(s) before anything is saved', async (rounds) => {
    await show(detail, READY, true);
    let release: () => void = () => undefined;
    saveQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    for (let round = 0; round < rounds; round += 1) {
      await androidReports(MISSING);
      await fireEvent.press(installButton());
      await androidReports(READY);
    }
    await act(async () => release());
    expect(saved.phoneBuzz.on).toBe(true);
  });

  it('asks for an update and keeps a feature that is off, off', async () => {
    await show(list, OUTDATED);
    expect(screen.getByTestId('add-on-card-buzz')).toHaveTextContent(/newer OpenHoop Buzz than version 0.9/);
    expect(installButton()).toHaveTextContent('Update');
    await fireEvent.press(installButton());
    await androidReports(READY);
    expect(saved.phoneBuzz.on).toBe(false);
    expect(screen.getByTestId('add-on-row-buzz')).toHaveTextContent(/Installed, switched off/);
  });

  it('offers to remove a copy with another signature, and then to install the right one', async () => {
    await show(list, OTHER_KEY, true);
    expect(screen.queryByTestId('add-on-install-buzz')).toBeNull();
    expect(screen.getByTestId('add-on-about-buzz')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('add-on-remove-buzz'));
    expect(mockAddOns.remove).toHaveBeenCalledWith('app.openhoop.buzz');
    await androidReports(MISSING);
    expect(saved.phoneBuzz.on).toBe(true);
    expect(installButton()).toBeTruthy();
  });

  it('asks nothing of an add-on that is switched off', async () => {
    await show(list, NO_ACCESS, false);
    expect(screen.queryByTestId('add-on-card-buzz')).toBeNull();
    expect(screen.getByTestId('add-on-row-buzz')).toHaveTextContent(/Installed, switched off/);
  });

  it('cannot install in a test build and says why', async () => {
    mockEnv.release = false;
    await show(list, MISSING);
    expect(screen.queryByTestId('add-on-install-buzz')).toBeNull();
    expect(screen.getByTestId('add-on-test-build')).toHaveTextContent(/test build/);
  });

  it('says on an iPhone that add-ons are for Android', async () => {
    mockEnv.ios = true;
    await show(list, MISSING);
    expect(screen.getByTestId('add-ons-android-only')).toHaveTextContent(/only work on Android/);
    expect(mockAddOns.status).not.toHaveBeenCalled();
  });
});

describe('add-on page', () => {
  it('tells what it does and sees before installing', async () => {
    await show(detail, MISSING);
    expect(screen.getByTestId('add-on-uses')).toHaveTextContent(/Which app a notification is from/);
    expect(screen.getByTestId('add-on-uses-not')).toHaveTextContent(/no internet access/);
    expect(screen.getByText('How installing goes')).toBeTruthy();
    expect(installButton()).toBeTruthy();
    expect(screen.queryByTestId('add-on-remove-buzz')).toBeNull();
  });

  it('helps with the last step', async () => {
    await show(detail, NO_ACCESS, true);
    expect(status()).toHaveTextContent('Installed, one step left');
    expect(screen.getByText(/the band stays still when your phone rings/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('add-on-app-info'));
    expect(mockAddOns.openAppInfo).toHaveBeenCalledWith('app.openhoop.buzz');
  });

  it('opens the settings and the access of a working add-on', async () => {
    await show(detail, READY, true);
    expect(screen.queryByTestId('add-on-install-buzz')).toBeNull();
    await fireEvent.press(screen.getByTestId('add-on-settings'));
    expect(router.push).toHaveBeenCalledWith('/settings/phone-buzz');
    await fireEvent.press(screen.getByTestId('add-on-access-row'));
    expect(mockAddOns.openNotificationAccess).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('add-on-version')).toHaveTextContent(/Version 1.0/);
  });

  it('switches the feature off only when Android really removed the add-on, and keeps the choices', async () => {
    await show(detail, READY, true);
    const { on: _on, ...choices } = saved.phoneBuzz;
    await fireEvent.press(screen.getByTestId('add-on-remove-buzz'));
    await androidReports(READY);
    expect(saved.phoneBuzz.on).toBe(true);
    expect(screen.queryByTestId('add-on-removed')).toBeNull();
    await androidReports(MISSING);
    expect(saved.phoneBuzz).toEqual({ ...choices, on: false });
    expect(screen.getByTestId('add-on-removed')).toHaveTextContent(/OpenHoop Buzz is removed/);
    await fireEvent.press(installButton());
    expect(screen.queryByTestId('add-on-removed')).toBeNull();
    await androidReports(READY);
    expect(saved.phoneBuzz).toEqual({ ...choices, on: true });
  });

  it('leads an unknown add-on back to the list', async () => {
    mockEnv.params = { id: 'nope' };
    await show(detail, MISSING);
    await fireEvent.press(screen.getByText('See all add-ons'));
    expect(router.replace).toHaveBeenCalledWith('/you/add-ons');
  });

  it('says on an iPhone that add-ons are for Android', async () => {
    mockEnv.ios = true;
    await show(detail, MISSING);
    expect(screen.getByTestId('add-ons-android-only')).toBeTruthy();
    expect(mockAddOns.status).not.toHaveBeenCalled();
  });
});

import { fireEvent, render, screen } from '@testing-library/react-native';

import type { UpdateState } from '@/data/updateCheck';

import { withAppData } from './support/appData';

const mockPlatform = { ios: false, release: true };
jest.mock('@/lib/platform', () => ({ isIos: () => mockPlatform.ios }));
jest.mock('@/lib/updates/buildKind', () => ({ isReleaseBuild: () => mockPlatform.release }));
jest.mock('@/data/apkInstallNative', () => ({ nativeInstallDeps: () => ({}) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '0.2.0' } } }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'dismiss' })), WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' } }));

import UpdateScreen from '@/app/update';

const BASE = 'https://github.com/DarioDML/OpenHoop/releases/download/v0.3.0';
const FOUND: UpdateState = {
  lastCheckAt: 1,
  announced: ['0.3.0'],
  available: {
    version: '0.3.0',
    tag: 'v0.3.0',
    pageUrl: 'https://github.com/DarioDML/OpenHoop/releases/tag/v0.3.0',
    publishedAt: '2026-12-09T10:00:00Z',
    notes: '### New\n- **Faster sync**',
    assets: [
      { name: 'OpenHoop-android.apk', url: `${BASE}/OpenHoop-android.apk` },
      { name: 'SHA256SUMS.txt', url: `${BASE}/SHA256SUMS.txt` },
    ],
  },
};

describe('update screen', () => {
  beforeEach(() => {
    mockPlatform.ios = false;
    mockPlatform.release = true;
  });

  it('shows the version, its notes and Update on an Android release build', async () => {
    await render(withAppData(<UpdateScreen />, 'en', { update: FOUND }));
    expect(screen.getByText('OpenHoop 0.3.0')).toBeTruthy();
    expect(screen.getByText('Faster sync')).toBeTruthy();
    expect(screen.getByTestId('update-install')).toBeTruthy();
    expect(screen.queryByTestId('update-release-page')).toBeNull();
  });

  it('sends an iPhone to the release page and the install steps', async () => {
    mockPlatform.ios = true;
    await render(withAppData(<UpdateScreen />, 'en', { update: FOUND }));
    expect(screen.getByTestId('update-release-page')).toBeTruthy();
    expect(screen.getByTestId('update-how-to')).toBeTruthy();
    expect(screen.queryByTestId('update-install')).toBeNull();
  });

  it('explains that a test build cannot update in place', async () => {
    mockPlatform.release = false;
    await render(withAppData(<UpdateScreen />, 'en', { update: FOUND }));
    expect(screen.getByTestId('update-test-build')).toBeTruthy();
    expect(screen.getByTestId('update-release-page')).toBeTruthy();
  });

  it('falls back to the release page when a release lacks its files, without calling it a test build', async () => {
    const bare: UpdateState = { ...FOUND, available: FOUND.available === null ? null : { ...FOUND.available, assets: [] } };
    await render(withAppData(<UpdateScreen />, 'en', { update: bare }));
    expect(screen.getByTestId('update-release-page')).toBeTruthy();
    expect(screen.queryByTestId('update-install')).toBeNull();
    expect(screen.queryByTestId('update-test-build')).toBeNull();
  });

  it('says so when there is nothing newer', async () => {
    await render(withAppData(<UpdateScreen />, 'en', { update: { lastCheckAt: 1, available: null, announced: [] } }));
    expect(screen.getByText('You have the newest version')).toBeTruthy();
  });

  it('hides a stored update the installed version already caught up with', async () => {
    const old: UpdateState = { ...FOUND, available: FOUND.available === null ? null : { ...FOUND.available, version: '0.2.0' } };
    await render(withAppData(<UpdateScreen />, 'en', { update: old }));
    expect(screen.getByText('You have the newest version')).toBeTruthy();
  });

  it('reads in Dutch', async () => {
    await render(withAppData(<UpdateScreen />, 'nl', { update: FOUND }));
    fireEvent.press(screen.getByTestId('update-later'));
    expect(screen.getByText('Bijwerken')).toBeTruthy();
  });
});

import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import DeveloperScreen from '@/app/you/developer';
import { sectionIds, settingById, settingHref } from '@/ui/settings/settingsIndex';

import { fixtureAppData, withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

beforeEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
  jest.mocked(router.push).mockClear();
});

describe('Developer options', () => {
  it('shows the data source with both explanations', async () => {
    await render(withAppData(<DeveloperScreen />));
    expect(screen.getByTestId('developer-intro')).toHaveTextContent(/^For testing, and for people who like to look inside\./);
    expect(screen.getByTestId('setting-row-dataSource')).toBeTruthy();
    expect(screen.getByTestId('source-segmented')).toBeTruthy();
    expect(screen.getByTestId('source-hint-band')).toHaveTextContent(/Bluetooth/);
    expect(screen.getByTestId('source-hint-demo')).toHaveTextContent(/simulation/);
  });

  it('reaches every developer setting from a row on this page', async () => {
    await render(withAppData(<DeveloperScreen />));
    const rows = ['config-row', 'dev-live-row', 'raw-row', 'dev-part-connection', 'dev-part-sync', 'dev-part-console', 'dev-part-restarts', 'dev-part-selftest', 'states-row'];
    for (const id of rows) await fireEvent.press(screen.getByTestId(id));
    const pushed = jest.mocked(router.push).mock.calls.map(([href]) => JSON.stringify(href));
    for (const id of sectionIds('developer')) {
      const setting = settingById(id);
      if (setting === undefined || id === 'dataSource') continue;
      expect(pushed).toContain(JSON.stringify(settingHref(setting)));
    }
    expect(pushed).toContain(JSON.stringify('/band/states'));
  });

  it('says how the band is connected and whether it releases its data', async () => {
    const base = fixtureAppData();
    await render(withAppData(<DeveloperScreen />, 'en', { device: { ...base.device, connection: 'connected', lockState: 'open' } }));
    expect(within(screen.getByTestId('dev-part-connection')).getByText('Connected, data released')).toBeTruthy();
  });

  it('holds at 360 dp with font scale 1.3 in Dutch', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<DeveloperScreen />, 'nl'));
    expect(within(screen.getByTestId('states-row')).getByText('Galerij van app-toestanden')).toBeTruthy();
    expect(within(screen.getByTestId('dev-part-restarts')).getByText('Herstarts en versies')).toBeTruthy();
  });
});

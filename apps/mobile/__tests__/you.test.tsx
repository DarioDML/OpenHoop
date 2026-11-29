import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { useState, type ReactNode } from 'react';

import type { Language, Settings } from '@/data/types';
import type { UserData } from '@/data/userData';

import { fixtureAppData, withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.2.3' } } }));

jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
}));

import YouScreen from '@/app/you/index';

type Rendered = ReturnType<typeof screen.toJSON>;

function testIds(node: Rendered): string[] {
  if (node === null) return [];
  if (Array.isArray(node)) return node.flatMap((child) => testIds(child));
  const own = typeof node.props.testID === 'string' ? [node.props.testID] : [];
  return [...own, ...(node.children ?? []).flatMap((child) => (typeof child === 'string' ? [] : testIds(child)))];
}

function settingRows(): string[] {
  return testIds(screen.toJSON()).filter((id) => /^setting-row-[A-Za-z]+$/.test(id));
}

function Stateful({ language }: { language: Language }) {
  const base = fixtureAppData(language);
  const [userData, setUserData] = useState<UserData>(base.userData);
  const [settings, setSettings] = useState<Settings>(base.settings);
  return withAppData(<YouScreen />, language, {
    userData,
    settings,
    notificationPermission: 'granted',
    updateUserData: async (patch) => {
      setUserData((current) => ({ ...current, ...patch }));
      return true;
    },
    updateSettings: async (patch) => {
      setSettings((current) => ({ ...current, ...patch }));
    },
  });
}

beforeEach(() => {
  mockPush.mockClear();
  mockParams = {};
});

afterEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
});

describe('You settings list', () => {
  it('shows every section in order under the profile card', async () => {
    await render(<Stateful language="en" />);
    expect(screen.getByTestId('profile-card')).toBeTruthy();
    const sections = testIds(screen.toJSON()).filter((id) => id.startsWith('settings-section-'));
    expect(sections).toEqual([
      'settings-section-general',
      'settings-section-notifications',
      'settings-section-today',
      'settings-section-profile',
      'settings-section-privacy',
      'settings-section-connections',
      'settings-section-accuracy',
      'settings-section-coach',
      'settings-section-about',
    ]);
    expect(settingRows()).not.toContain('setting-row-findBand');
  });

  it('shows only Units when searching "units"', async () => {
    await render(<Stateful language="en" />);
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'units');
    expect(settingRows()).toEqual(['setting-row-units']);
    expect(screen.queryByTestId('profile-card')).toBeNull();
    expect(screen.getByTestId('setting-row-units')).toHaveTextContent(/Units/);
  });

  it('searches in Dutch and says when nothing matches', async () => {
    await render(<Stateful language="nl" />);
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'eenheden');
    expect(settingRows()).toEqual(['setting-row-units']);
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'zzqx');
    expect(settingRows()).toEqual([]);
    expect(screen.getByTestId('settings-no-match')).toHaveTextContent('Geen instelling gevonden.');
  });

  it('finds band settings and sends them to the Band page', async () => {
    await render(<Stateful language="en" />);
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'find band');
    await fireEvent.press(screen.getByTestId('setting-row-findBand'));
    expect(mockPush).toHaveBeenLastCalledWith('/band');
  });

  it('changes switches and segments in place', async () => {
    await render(<Stateful language="en" />);
    expect(screen.getByTestId('local-only-toggle').props.value).toBe(true);
    await fireEvent(screen.getByTestId('local-only-toggle'), 'valueChange', false);
    expect(screen.getByTestId('local-only-toggle').props.value).toBe(false);
    expect(screen.getByTestId('network-feature-maps').props.disabled).toBe(false);

    expect(screen.getByTestId('you-coach-enabled').props.value).toBe(true);
    await fireEvent(screen.getByTestId('you-coach-enabled'), 'valueChange', false);
    expect(screen.getByTestId('you-coach-enabled').props.value).toBe(false);

    await fireEvent.press(within(screen.getByTestId('units-segmented')).getByText('Imperial'));
    expect(within(screen.getByTestId('units-segmented')).getByText('Imperial')).toBeTruthy();
    expect(within(screen.getByTestId('units-segmented')).getAllByRole('tab').map((tab) => tab.props.accessibilityState.selected)).toEqual([false, true]);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('drives coach check-in notifications from one control', async () => {
    await render(<Stateful language="en" />);
    await fireEvent.press(screen.getByTestId('coach-checkins-weekly'));
    expect(screen.getByTestId('coach-checkins-weekly').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('notification-preset')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('coach-checkins-off'));
    expect(screen.getByTestId('coach-checkins-off').props.accessibilityState.selected).toBe(true);
  });

  it('marks Teams and Apple Health as not built', async () => {
    await render(<Stateful language="en" />);
    expect(within(screen.getByTestId('setting-row-teams')).getByText('Not built')).toBeTruthy();
    expect(within(screen.getByTestId('setting-row-appleHealth')).getByText('Not built')).toBeTruthy();
  });

  it('opens Strava setup, the data page and edit profile', async () => {
    await render(<Stateful language="en" />);
    await fireEvent.press(screen.getByTestId('setting-row-strava'));
    expect(mockPush).toHaveBeenLastCalledWith('/settings/strava');
    await fireEvent.press(screen.getByTestId('setting-row-importExport'));
    expect(mockPush).toHaveBeenLastCalledWith('/you/data');
    await fireEvent.press(screen.getByTestId('profile-edit'));
    expect(mockPush).toHaveBeenLastCalledWith('/you/edit');
    await fireEvent.press(screen.getByTestId('profile-achievements'));
    expect(mockPush).toHaveBeenLastCalledWith('/you/achievements');
    await fireEvent.press(screen.getByTestId('setting-row-accuracyReport'));
    expect(mockPush).toHaveBeenLastCalledWith('/you/accuracy');
  });

  it('asks for location from its row', async () => {
    const location = jest.requireMock<{ requestForegroundPermissionsAsync: jest.Mock }>('expo-location');
    await render(<Stateful language="en" />);
    expect(screen.getByTestId('setting-row-locationPermission')).toHaveTextContent(/Not allowed yet/);
    await fireEvent.press(screen.getByTestId('setting-row-locationPermission'));
    expect(location.requestForegroundPermissionsAsync).toHaveBeenCalled();
    expect(await screen.findByText('Allowed')).toBeTruthy();
  });

  it('switches the official-app mode in place', async () => {
    await render(<Stateful language="en" />);
    await fireEvent.press(screen.getByTestId('official-mode-switch'));
    expect(screen.getByTestId('official-mode-switch').props.accessibilityState.selected).toBe(true);
  });

  it('opens on one section from an old link and can show every setting again', async () => {
    mockParams = { section: 'privacy' };
    await render(<Stateful language="en" />);
    const sections = testIds(screen.toJSON()).filter((id) => id.startsWith('settings-section-'));
    expect(sections).toEqual(['settings-section-privacy']);
    await fireEvent.press(screen.getByTestId('settings-show-all'));
    expect(screen.getByTestId('profile-card')).toBeTruthy();
    expect(screen.getByTestId('settings-section-general')).toBeTruthy();
  });

  it('keeps the profile tiles that /profile showed', async () => {
    await render(<Stateful language="en" />);
    for (const id of ['profile-body-age', 'profile-level', 'streak-load', 'streak-readiness', 'streak-sleep', 'profile-streak', 'life-nights', 'life-workouts', 'life-steps', 'life-worn']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    for (const id of ['height', 'weight', 'sex', 'birthDate', 'maxHeartRate', 'restingHeartRate', 'heartRateZones', 'stepsGoal']) {
      await fireEvent.press(screen.getByTestId(`setting-row-${id}`));
      expect(mockPush).toHaveBeenLastCalledWith('/you/edit');
    }
  });

  it('holds at 360 dp with font scale 1.3 in Dutch', async () => {
    Object.assign(mockWindow, { width: 360, fontScale: 1.3 });
    await render(<Stateful language="nl" />);
    expect(screen.getByTestId('settings-section-connections')).toBeTruthy();
    expect(screen.getByText('Importeren, exporteren en doneren')).toBeTruthy();
  });
});

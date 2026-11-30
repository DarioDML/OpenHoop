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

jest.mock('@/lib/platform', () => ({ isIos: jest.fn(() => true) }));

jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
}));

import YouScreen from '@/app/you/index';
import { isIos } from '@/lib/platform';
import * as derived from '@/data/activityDerived';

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

const latest: { userData: UserData | null } = { userData: null };

function Stateful({ language }: { language: Language }) {
  const base = fixtureAppData(language);
  const [userData, setUserData] = useState<UserData>({ ...base.userData, notifications: { ...base.userData.notifications, enabled: true } });
  latest.userData = userData;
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
  latest.userData = null;
  jest.mocked(isIos).mockReturnValue(true);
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

  it('finds the Health Connect row that lists SpO₂ when you type SpO2', async () => {
    await render(<Stateful language="en" />);
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'SpO2');
    expect(screen.queryByTestId('settings-no-match')).toBeNull();
    expect(settingRows()).toContain('setting-row-healthConnectWrite');
  });

  it('still finds settings when you type a question', async () => {
    await render(<Stateful language="en" />);
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'what is my theme');
    expect(settingRows()).toContain('setting-row-theme');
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

  it('keeps the journal findable by search now that it lives under Readiness, not in Tools', async () => {
    await render(<Stateful language="en" />);
    expect(screen.queryByTestId('you-journal')).toBeNull();
    expect(screen.queryByTestId('setting-row-journal')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'journal');
    await fireEvent.press(screen.getByTestId('setting-row-journal'));
    expect(mockPush).toHaveBeenLastCalledWith('/journal');
  });

  it('keeps Strength findable by search now that it lives on Training, not in Tools', async () => {
    await render(<Stateful language="en" />);
    expect(screen.queryByTestId('you-strength')).toBeNull();
    expect(screen.queryByTestId('setting-row-strength')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'strength');
    await fireEvent.press(screen.getByTestId('setting-row-strength'));
    expect(mockPush).toHaveBeenLastCalledWith('/strength');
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

  it('turns in-app check-ins on without turning their notification on', async () => {
    await render(<Stateful language="en" />);
    expect(latest.userData?.coach.checkIns).toBe(false);
    await fireEvent.press(screen.getByTestId('coach-checkins-weekly'));
    expect(screen.getByTestId('coach-checkins-weekly').props.accessibilityState.selected).toBe(true);
    expect(latest.userData?.coach.proactivity).toBe('weekly');
    expect(latest.userData?.coach.checkIns).toBe(true);
    expect(latest.userData?.notifications.coachCheckins).toBe(false);
    expect(screen.getByTestId('toggle-coach-checkins').props.value).toBe(false);
    expect(screen.getByTestId('toggle-coach-checkins').props.disabled).toBe(false);
    await fireEvent(screen.getByTestId('toggle-coach-checkins'), 'valueChange', true);
    expect(latest.userData?.notifications.coachCheckins).toBe(true);
    expect(latest.userData?.coach.proactivity).toBe('weekly');
    await fireEvent.press(screen.getByTestId('coach-checkins-off'));
    expect(latest.userData?.coach.checkIns).toBe(false);
    expect(latest.userData?.notifications.coachCheckins).toBe(true);
  });

  it('lets a check-in notification that is on be turned off while check-ins are Off', async () => {
    await render(<Stateful language="en" />);
    await fireEvent.press(screen.getByTestId('coach-checkins-weekly'));
    await fireEvent(screen.getByTestId('toggle-coach-checkins'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('coach-checkins-off'));
    expect(screen.getByTestId('toggle-coach-checkins').props.value).toBe(true);
    expect(screen.getByTestId('toggle-coach-checkins').props.disabled).toBe(false);
    expect(screen.queryByTestId('coach-checkins-push-reason')).toBeNull();
    await fireEvent(screen.getByTestId('toggle-coach-checkins'), 'valueChange', false);
    expect(latest.userData?.notifications.coachCheckins).toBe(false);
    expect(screen.getByTestId('toggle-coach-checkins').props.disabled).toBe(true);
    expect(screen.getByTestId('coach-checkins-push-reason')).toHaveTextContent('Turn check-ins on above first.');
  });

  it('keeps the check-in notification off and explains why while check-ins are Off', async () => {
    await render(<Stateful language="en" />);
    expect(screen.getByTestId('coach-checkins-off').props.accessibilityState.selected).toBe(true);
    const push = screen.getByTestId('toggle-coach-checkins');
    expect(push.props.disabled).toBe(true);
    await fireEvent(push, 'valueChange', true);
    expect(latest.userData?.notifications.coachCheckins).toBe(false);
    expect(screen.getByTestId('coach-checkins-push-reason')).toHaveTextContent('Turn check-ins on above first.');
  });

  it('leaves coach check-ins alone when a notification preset is picked', async () => {
    await render(<Stateful language="en" />);
    await fireEvent.press(screen.getByTestId('coach-checkins-weekly'));
    const coach = latest.userData?.coach;
    await fireEvent.press(within(screen.getByTestId('notification-preset')).getByText('Quiet'));
    expect(latest.userData?.notifications.goals).toBe(false);
    expect(latest.userData?.coach).toBe(coach);
    await fireEvent.press(within(screen.getByTestId('notification-preset')).getByText('Standard'));
    expect(latest.userData?.notifications.goals).toBe(true);
    expect(latest.userData?.coach).toBe(coach);
    await fireEvent.press(within(screen.getByTestId('notification-preset')).getByText('Everything'));
    expect(latest.userData?.notifications.coachCheckins).toBe(true);
    expect(latest.userData?.coach.proactivity).toBe('weekly');
    expect(latest.userData?.coach.checkIns).toBe(true);
    expect(screen.getByTestId('coach-checkins-weekly').props.accessibilityState.selected).toBe(true);
  });

  it('shows a failed save above the search field', async () => {
    await render(withAppData(<YouScreen />, 'en', { notice: { key: 'error.storage' } }));
    expect(screen.getByTestId('notice-card')).toBeTruthy();
    const ids = testIds(screen.toJSON());
    expect(ids.indexOf('notice-card')).toBeLessThan(ids.indexOf('settings-search'));
  });

  it('renders a first run with no data, no name and no band', async () => {
    const base = fixtureAppData('en');
    await render(
      withAppData(<YouScreen />, 'en', {
        days: [],
        userData: { ...base.userData, name: null },
        device: { name: null, model: null, firmware: null, batteryPercent: null, lastSyncAt: null, backlogPages: null, lastSyncCounts: null, lockState: 'unknown', connection: 'disconnected', configSnapshot: null, batteryPack: null, band: null, hrBroadcast: null },
      }),
    );
    expect(screen.getByTestId('profile-card')).toBeTruthy();
    expect(screen.getByTestId('profile-name')).toHaveTextContent('No name set');
    expect(screen.getByTestId('life-worn-missing')).toHaveTextContent('Not measured yet');
    expect(screen.queryByTestId('profile-since')).toBeNull();
    const sections = testIds(screen.toJSON()).filter((id) => id.startsWith('settings-section-'));
    expect(sections).toHaveLength(9);
  });

  it('works out the profile level once for the card and the profile rows', async () => {
    const spy = jest.spyOn(derived, 'achievements');
    await render(<Stateful language="en" />);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('profile-achievements')).toHaveTextContent(/unlocked/);
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'achievements');
    expect(screen.getByTestId('setting-row-achievements')).toHaveTextContent(/unlocked/);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('follows a new ?section= while open', async () => {
    mockParams = { section: 'privacy' };
    await render(<Stateful language="en" />);
    mockParams = { section: 'coach' };
    await screen.rerender(<Stateful language="en" />);
    const sections = testIds(screen.toJSON()).filter((id) => id.startsWith('settings-section-'));
    expect(sections).toEqual(['settings-section-coach']);
  });

  it('opens the Support and About sheets from ?open=', async () => {
    mockParams = { section: 'about', open: 'support' };
    await render(<Stateful language="en" />);
    expect(screen.getByTestId('support-sheet')).toBeTruthy();
    expect(screen.queryByTestId('about-sheet')).toBeNull();
    mockParams = { section: 'about', open: 'about' };
    await screen.rerender(<Stateful language="en" />);
    expect(screen.getByTestId('about-sheet')).toBeTruthy();
    expect(screen.queryByTestId('support-sheet')).toBeNull();
  });

  it('shows the Health Connect switches in place under its row', async () => {
    jest.mocked(isIos).mockReturnValue(false);
    await render(<Stateful language="en" />);
    expect(screen.queryByTestId('hc-sheet')).toBeNull();
    expect(screen.queryByTestId('hc-toggle-sleep')).toBeNull();
    expect(screen.getByTestId('setting-row-healthConnect').props.accessibilityState.expanded).toBe(false);
    await fireEvent.press(screen.getByTestId('setting-row-healthConnect'));
    expect(screen.getByTestId('setting-row-healthConnect').props.accessibilityState.expanded).toBe(true);
    const row = screen.getByTestId('setting-row-healthConnect-group');
    expect(within(row).getByTestId('hc-toggle-sleep')).toBeTruthy();
    expect(within(row).getByTestId('hc-toggle-weight')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('setting-row-healthConnect'));
    expect(screen.queryByTestId('hc-toggle-sleep')).toBeNull();
  });

  it('shows the Apple Health switches in place under its row on iOS', async () => {
    await render(<Stateful language="en" />);
    expect(screen.queryByTestId('hc-toggle-sleep')).toBeNull();
    await fireEvent.press(screen.getByTestId('setting-row-appleHealth'));
    const group = screen.getByTestId('setting-row-appleHealth-group');
    expect(within(group).getByTestId('hc-toggle-sleep')).toBeTruthy();
    expect(within(group).getByText('Write to Apple Health')).toBeTruthy();
    expect(within(screen.getByTestId('setting-row-healthConnect')).getByText('Android only')).toBeTruthy();
  });

  it('marks Teams as not built', async () => {
    await render(<Stateful language="en" />);
    expect(within(screen.getByTestId('setting-row-teams')).getByText('Not built')).toBeTruthy();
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

import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Linking } from 'react-native';

import { translate } from '@/i18n';
import { briefSlot } from '@/ui/daily/briefText';
import { AppHeader } from '@/ui/AppHeader';
import { TABS, TabBarView } from '@/ui/TabBar';

import { FIXTURE_NOW, fixtureAppData, withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };
const mockPush = jest.fn();

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: (href: string) => mockPush(href), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.2.3' } } }));

import HomeScreen from '@/app/(tabs)/index';
import HealthScreen from '@/app/(tabs)/health';
import SleepScreen from '@/app/(tabs)/sleep';
import TrainingScreen from '@/app/(tabs)/training';
import BandScreen from '@/app/band/index';
import YouScreen from '@/app/you/index';

type Rendered = ReturnType<typeof screen.toJSON>;

function testIdsInOrder(node: Rendered): string[] {
  if (node === null) return [];
  if (Array.isArray(node)) return node.flatMap((child) => testIdsInOrder(child));
  const own = typeof node.props.testID === 'string' ? [node.props.testID] : [];
  const children = (node.children ?? []).flatMap((child) => (typeof child === 'string' ? [] : testIdsInOrder(child)));
  return [...own, ...children];
}

beforeEach(() => {
  mockPush.mockClear();
});

afterEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
});

describe('tab bar', () => {
  function bar(language: 'en' | 'nl') {
    return <TabBarView items={TABS.map((tab, i) => ({ key: tab.name, name: tab.name, label: translate(language, tab.title), focused: i === 0 }))} onSelect={jest.fn()} />;
  }

  it('shows exactly Today, Sleep, +, Training, Health and the Coach button', async () => {
    await render(withAppData(bar('en')));
    const ids = testIdsInOrder(screen.toJSON()).filter((id) => id.startsWith('tab-'));
    expect(ids).toEqual(['tab-index', 'tab-sleep', 'tab-action-center', 'tab-training', 'tab-health', 'tab-coach']);
    expect(['tab-index', 'tab-sleep', 'tab-training', 'tab-health'].map((id) => screen.getByTestId(id).props.accessibilityLabel)).toEqual(['Today', 'Sleep', 'Training', 'Health']);
    expect(TABS.map((tab) => tab.icon)).toEqual(['home', 'moon', 'bolt', 'heart']);
  });

  it('labels the tabs in Dutch', async () => {
    await render(withAppData(bar('nl'), 'nl'));
    expect(['tab-index', 'tab-sleep', 'tab-training', 'tab-health'].map((id) => screen.getByTestId(id).props.accessibilityLabel)).toEqual(['Vandaag', 'Slaap', 'Training', 'Gezondheid']);
  });

  it('keeps the + and Coach buttons', async () => {
    await render(withAppData(bar('en')));
    await fireEvent.press(screen.getByTestId('tab-action-center'));
    expect(mockPush).toHaveBeenCalledWith('/action-center');
    await fireEvent.press(screen.getByTestId('tab-coach'));
    expect(mockPush).toHaveBeenCalledWith('/coach');
  });
});

describe('app header', () => {
  it('opens You from the avatar, Band from the battery chip and Find from search', async () => {
    await render(withAppData(<AppHeader title="Training" search />));
    await fireEvent.press(screen.getByTestId('avatar'));
    expect(mockPush).toHaveBeenCalledWith('/you');
    await fireEvent.press(screen.getByTestId('battery-chip'));
    expect(mockPush).toHaveBeenCalledWith('/band');
    await fireEvent.press(screen.getByTestId('header-search'));
    expect(mockPush).toHaveBeenCalledWith('/find');
  });

  it('keeps a way to Band when the battery is unknown', async () => {
    const base = fixtureAppData();
    await render(withAppData(<AppHeader title="Sleep" />, 'en', { device: { ...base.device, batteryPercent: null } }));
    expect(screen.queryByText(/%/)).toBeNull();
    await fireEvent.press(screen.getByTestId('battery-chip'));
    expect(mockPush).toHaveBeenCalledWith('/band');
    expect(screen.queryByTestId('header-search')).toBeNull();
  });

  it('shows a back arrow instead of the avatar on pushed pages', async () => {
    await render(withAppData(<AppHeader title="Band" back />));
    expect(screen.queryByTestId('avatar')).toBeNull();
    expect(screen.getByLabelText('Back')).toBeTruthy();
  });

  it('opens You and Band from the Today header', async () => {
    await render(withAppData(<HomeScreen />));
    await fireEvent.press(screen.getByTestId('avatar'));
    expect(mockPush).toHaveBeenCalledWith('/you');
    await fireEvent.press(screen.getByTestId('battery-chip'));
    expect(mockPush).toHaveBeenCalledWith('/band');
  });

  it('opens Find from the Health tab', async () => {
    await render(withAppData(<HealthScreen />));
    await fireEvent.press(screen.getByTestId('header-search'));
    expect(mockPush).toHaveBeenCalledWith('/find');
  });
});

describe('header fit at 360 dp, font 1.3, in Dutch', () => {
  beforeEach(() => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
  });

  function expectFitted(title: ReturnType<typeof screen.getByTestId>): void {
    expect(title.props.numberOfLines).toBe(1);
    expect(title.props.adjustsFontSizeToFit).toBe(true);
    expect(title.props.minimumFontScale).toBe(0.7);
  }

  function expectBatteryPercent(): void {
    const percent = `${fixtureAppData().device.batteryPercent ?? ''}%`;
    expect(screen.getByTestId('battery-percent')).toHaveTextContent(percent);
    expect(screen.getByTestId('battery-chip').props.accessibilityLabel).toContain(percent);
  }

  it.each([
    ['Sleep', SleepScreen, 'tabs.sleep'],
    ['Training', TrainingScreen, 'tabs.training'],
    ['Health', HealthScreen, 'tabs.health'],
  ] as const)('fits the %s header title next to search and the battery chip', async (_name, Tab, key) => {
    await render(withAppData(<Tab />, 'nl'));
    expect(screen.getByTestId('header-search')).toBeTruthy();
    expectBatteryPercent();
    const title = screen.getByTestId('app-header-title');
    expect(title).toHaveTextContent(translate('nl', key));
    expectFitted(title);
  });

  it('fits the Today day label next to the avatar, streak, stepper, bell and battery chip', async () => {
    await render(withAppData(<HomeScreen />, 'nl'));
    expect(screen.getByTestId('avatar')).toBeTruthy();
    expect(screen.getByTestId('bell')).toBeTruthy();
    expectBatteryPercent();
    expectFitted(screen.getByTestId('day-label-text'));
  });

  it('keeps the battery percent as text on a wide screen', async () => {
    Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
    await render(withAppData(<AppHeader title="Sleep" search />, 'nl'));
    expect(screen.getByTestId('battery-percent')).toHaveTextContent(`${fixtureAppData().device.batteryPercent ?? ''}%`);
    expectFitted(screen.getByTestId('app-header-title'));
  });
});

describe('Today rings', () => {
  it('open Sleep, Readiness and Training', async () => {
    await render(withAppData(<HomeScreen />));
    await fireEvent.press(screen.getByTestId('ring-readiness'));
    expect(mockPush).toHaveBeenCalledWith('/readiness');
    await fireEvent.press(screen.getByTestId('ring-load'));
    expect(mockPush).toHaveBeenCalledWith('/training');
    await fireEvent.press(screen.getByTestId('ring-sleep'));
    expect(mockPush).toHaveBeenCalledWith('/sleep');
  });
});

describe('brief slot', () => {
  it('shows the evening review on today after 18:00 only', () => {
    expect(briefSlot(new Date(2026, 10, 29, 17, 59), true)).toBe('morning');
    expect(briefSlot(new Date(2026, 10, 29, 18, 0), true)).toBe('evening');
    expect(briefSlot(new Date(2026, 10, 29, 21, 0), false)).toBe('morning');
  });
});

describe('orphan links', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens the evening review from the brief card after 18:00 and keeps the morning brief one tap away', async () => {
    const evening = new Date(FIXTURE_NOW);
    evening.setHours(19, 0, 0, 0);
    jest.useFakeTimers({ now: evening, doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    await render(withAppData(<HomeScreen />));
    expect(screen.getByTestId('card-brief-evening')).toHaveTextContent('Evening review');
    await fireEvent.press(screen.getByTestId('card-brief'));
    expect(mockPush).toHaveBeenLastCalledWith('/home/evening-review');
    await fireEvent.press(screen.getByTestId('card-brief-morning'));
    expect(mockPush).toHaveBeenLastCalledWith('/home/morning-brief');
  });

  it('lists rhythm alerts under Heart on the Health tab, marked not available', async () => {
    await render(withAppData(<HealthScreen />));
    expect(screen.getByTestId('health-entry-irregular-rhythm-chip')).toHaveTextContent('Not available');
    await fireEvent.press(screen.getByTestId('health-entry-irregular-rhythm'));
    expect(mockPush).toHaveBeenLastCalledWith('/health/irregular-rhythm');
  });
});

describe('You', () => {
  it('keeps a way to everything the More tab opened', async () => {
    await render(withAppData(<YouScreen />));
    const rows: [string, string][] = [
      ['profile-edit', '/you/edit'],
      ['profile-achievements', '/you/achievements'],
      ['you-journal', '/journal'],
      ['you-sleep-planner', '/sleep/tonight'],
      ['you-reports', '/plan/weekly-report'],
      ['setting-row-widgets', '/home/widgets'],
      ['setting-row-todayLayout', '/home/customize'],
      ['setting-row-wearLocation', '/band'],
      ['setting-row-strava', '/settings/strava'],
      ['setting-row-importExport', '/you/data'],
      ['setting-row-accuracyReport', '/you/accuracy'],
      ['setting-row-glossary', '/settings/terms'],
      ['setting-row-coachSettings', '/coach/settings'],
    ];
    for (const [id, route] of rows) {
      await fireEvent.press(screen.getByTestId(id));
      expect(mockPush).toHaveBeenLastCalledWith(route);
    }
    await fireEvent.press(screen.getByTestId('setting-row-about'));
    expect(screen.getByTestId('about-hero')).toBeTruthy();
    expect(screen.getByText('v1.2.3 · open source')).toBeTruthy();
  });

  it('finds Strength from the You search now that Training is its home', async () => {
    await render(withAppData(<YouScreen />));
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'strength');
    await fireEvent.press(screen.getByTestId('setting-row-strength'));
    expect(mockPush).toHaveBeenLastCalledWith('/strength');
  });

  it('keeps the Community rows, with Teams marked not built', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(withAppData(<YouScreen />));
    expect(screen.getByTestId('community-share')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('community-report'));
    expect(mockPush).toHaveBeenLastCalledWith('/plan/weekly-report');
    await fireEvent.press(screen.getByTestId('setting-row-selfHost'));
    expect(open).toHaveBeenCalledWith(expect.stringContaining('/issues/'));
    expect(within(screen.getByTestId('setting-row-teams')).getByText('Not built')).toBeTruthy();
    open.mockRestore();
  });

  it('greets by the stored name', async () => {
    const base = fixtureAppData();
    await render(withAppData(<YouScreen />, 'en', { userData: { ...base.userData, name: 'Alex' } }));
    expect(screen.getByText('Alex')).toBeTruthy();
  });
});

describe('Band', () => {
  it('shows the device status that used to sit under More › Device', async () => {
    await render(withAppData(<BandScreen />));
    expect(screen.getByTestId('band-page')).toBeTruthy();
    expect(screen.getByTestId('band-hero')).toBeTruthy();
  });
});

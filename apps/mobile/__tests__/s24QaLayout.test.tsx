import { render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { formatLongDay } from '@/data/dailyDerived';
import { createFixtureDays, createFixtureDevice } from '@/data/fixtureSource';
import { BUILDING_TERMS } from '@/data/progress';
import { TERMS } from '@/data/terms';
import type { Language } from '@/data/types';
import { translate } from '@/i18n';
import { tabBarFootprint } from '@/ui/TabBar';
import { spacing } from '@/ui/theme';

import { FIXTURE_NOW, withAppData } from './support/appData';
import { FIRST_NIGHT_NOW_S, FIRST_NIGHT_SYNC_S, firstNightDay } from './support/firstNight';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };
const mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };
let mockParams: Record<string, string | string[] | undefined> = {};

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockInsets,
}));

import HomeScreen from '@/app/(tabs)/index';
import HealthScreen from '@/app/(tabs)/health';
import SleepScreen from '@/app/(tabs)/sleep';
import TrainingScreen from '@/app/(tabs)/training';
import PastDayScreen from '@/app/day/[day]';

const LANGUAGES: readonly Language[] = ['en', 'nl'];

function s24(): void {
  Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
}

beforeEach(() => {
  mockParams = {};
});

afterEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
  Object.assign(mockInsets, { top: 0, bottom: 0 });
  jest.useRealTimers();
});

describe('first-week card at 360 dp, font 1.3', () => {
  const device = { ...createFixtureDevice(FIXTURE_NOW), lastSyncAt: FIRST_NIGHT_SYNC_S };

  it.each(LANGUAGES)('never cuts a row label short in %s', async (language) => {
    jest.useFakeTimers({ now: FIRST_NIGHT_NOW_S * 1000, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'] });
    s24();
    await render(withAppData(<HomeScreen />, language, { days: [firstNightDay()], device }, FIRST_NIGHT_NOW_S));
    const card = within(screen.getByTestId('card-first-week'));
    const shown = BUILDING_TERMS.filter((term) => screen.queryByTestId(`first-week-${term}-row`) !== null);
    expect(shown).toContain('skinTempChange');
    for (const term of shown) {
      const label = screen.getByTestId(`first-week-${term}-name`);
      expect(label).toHaveTextContent(translate(language, TERMS[term].shortName));
      expect(label.props.numberOfLines).toBeUndefined();
      expect(screen.getByTestId(`first-week-${term}-row`).props.accessibilityLabel).toContain(translate(language, TERMS[term].name));
    }
    for (const text of card.getAllByText(/\S/)) {
      expect(text.props.numberOfLines).not.toBe(1);
    }
  });

  it('keeps the long names on a roomy screen', async () => {
    jest.useFakeTimers({ now: FIRST_NIGHT_NOW_S * 1000, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'] });
    await render(withAppData(<HomeScreen />, 'en', { days: [firstNightDay()], device }, FIRST_NIGHT_NOW_S));
    expect(screen.getByTestId('first-week-skinTempChange-name')).toHaveTextContent(translate('en', TERMS.skinTempChange.name));
  });
});

describe('past-day banner at 360 dp, font 1.3', () => {
  const days = createFixtureDays(FIXTURE_NOW);
  const past = days[days.length - 3]?.day ?? '';

  it.each(LANGUAGES)('shows the whole date and a compact way back in %s', async (language) => {
    s24();
    mockParams = { day: past };
    await render(withAppData(<PastDayScreen />, language, { days }));
    const viewing = screen.getByTestId('past-day-viewing');
    expect(viewing).toHaveTextContent(translate(language, 'home.viewing', { day: formatLongDay(past, language) }));
    expect(viewing.props.numberOfLines).toBeUndefined();
    expect(viewing).toHaveStyle({ flex: 1 });
    const back = screen.getByTestId('back-today');
    expect(back.props.accessibilityLabel).toBe(translate(language, 'daily.backToToday'));
    expect(within(back).getByText(`${translate(language, 'common.today')} →`)).toBeTruthy();
    expect(back).toHaveStyle({ flexShrink: 0 });
  });

  it('pads the banner pill so a wrapped Dutch date keeps clear of its rounded ends', async () => {
    s24();
    const wednesday = days.find((d) => new Date(`${d.day}T12:00:00Z`).getUTCDay() === 3)?.day ?? past;
    mockParams = { day: wednesday };
    await render(withAppData(<PastDayScreen />, 'nl', { days }));
    const viewing = screen.getByTestId('past-day-viewing');
    expect(viewing).toHaveTextContent(translate('nl', 'home.viewing', { day: formatLongDay(wednesday, 'nl') }));
    expect(viewing.props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('past-day-banner')).toHaveStyle({ paddingVertical: spacing.sm });
    expect(within(screen.getByTestId('past-day-banner')).getByTestId('past-day-viewing')).toBeTruthy();
  });

  it('keeps the full Back to today label on a roomy screen', async () => {
    mockParams = { day: past };
    await render(withAppData(<PastDayScreen />, 'en', { days }));
    expect(within(screen.getByTestId('back-today')).getByText('Back to today →')).toBeTruthy();
  });
});

describe('floating bottom bar', () => {
  const tabs: ReadonlyArray<[string, () => ReactNode]> = [
    ['Today', () => <HomeScreen />],
    ['Sleep', () => <SleepScreen />],
    ['Training', () => <TrainingScreen />],
    ['Health', () => <HealthScreen />],
  ];

  it.each(tabs)('leaves room under the last card of %s for the bar, the Coach button and the nav inset', async (_name, tab) => {
    s24();
    Object.assign(mockInsets, { bottom: 48 });
    await render(withAppData(<>{tab()}</>));
    const bodies = screen.getAllByTestId('screen-body');
    for (const body of bodies) {
      const style = StyleSheet.flatten(body.props.style);
      expect(typeof style.paddingBottom).toBe('number');
      expect(Number(style.paddingBottom)).toBeGreaterThanOrEqual(48 + tabBarFootprint(true) + spacing.lg);
    }
  });

  it('measures the bar from its own sizes', () => {
    expect(tabBarFootprint(true)).toBe(12 + 60);
    expect(tabBarFootprint(false)).toBe(16 + 64);
  });
});

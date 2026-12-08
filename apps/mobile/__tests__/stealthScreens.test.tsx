import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState, type ReactNode } from 'react';

import { createFixtureDays } from '@/data/fixtureSource';
import { STEALTH_METRICS } from '@/data/stealth';
import type { Language } from '@/data/types';
import { defaultUserData, type UserData } from '@/data/userData';

import { FIXTURE_NOW, fixtureAppData, withAppData, type AppDataOverrides } from './support/appData';

let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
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

import HomeScreen from '@/app/(tabs)/index';
import SleepScreen from '@/app/(tabs)/sleep';
import TrainingScreen from '@/app/(tabs)/training';
import StressScreen from '@/app/health/stress';
import ReadinessScreen from '@/app/readiness/index';
import YouScreen from '@/app/you/index';
import { MorningBrief } from '@/ui/daily/MorningBrief';

const days = createFixtureDays(FIXTURE_NOW);
const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);
const BASE: UserData = { ...defaultUserData(), onboardingDone: true, heightCm: 180, weightKg: 80, sex: 'male' };
const ALL_HIDDEN: UserData = { ...BASE, stealthMode: { enabled: true, hidden: [...STEALTH_METRICS] } };

function overrides(userData: UserData): AppDataOverrides {
  return { days, profile: { birthYear: 1990, maxHeartRate: null }, userData };
}

async function show(node: ReactNode, userData: UserData, language: Language = 'en'): Promise<void> {
  await render(withAppData(node, language, overrides(userData), NOW_S));
}

beforeEach(() => {
  mockParams = {};
});

describe('stealth mode on Today', () => {
  it('shows the rings without numbers and a calm hidden state', async () => {
    await show(<HomeScreen />, ALL_HIDDEN);
    for (const id of ['ring-sleep', 'ring-readiness', 'ring-load']) {
      expect(screen.getByTestId(`${id}-hidden`)).toHaveTextContent('Hidden');
      expect(screen.getByTestId(id).props.accessibilityLabel).toMatch(/hidden in stealth mode$/);
    }
    expect(screen.queryByTestId('ring-load-target')).toBeNull();
  });

  it('hides only the scores that are picked', async () => {
    await show(<HomeScreen />, { ...BASE, stealthMode: { enabled: true, hidden: ['load'] } });
    expect(screen.getByTestId('ring-load-hidden')).toBeTruthy();
    expect(screen.queryByTestId('ring-readiness-hidden')).toBeNull();
    expect(screen.queryByTestId('ring-sleep-hidden')).toBeNull();
  });

  it('shows every number again when stealth mode is off, even with scores picked', async () => {
    await show(<HomeScreen />, { ...BASE, stealthMode: { enabled: false, hidden: [...STEALTH_METRICS] } });
    expect(screen.queryByTestId('ring-readiness-hidden')).toBeNull();
    expect(screen.queryByTestId('ring-load-hidden')).toBeNull();
  });

  it('masks the compact hero numbers too', async () => {
    await show(<HomeScreen />, { ...ALL_HIDDEN, homeHero: 'compact' });
    expect(screen.getByTestId('ring-readiness-hidden')).toBeTruthy();
    expect(screen.getByTestId('stat-load-hidden')).toBeTruthy();
    expect(screen.getByTestId('stat-sleep-hidden')).toBeTruthy();
  });
});

describe('stealth mode in the brief', () => {
  it('turns the score chips into hidden chips', async () => {
    await show(<MorningBrief />, ALL_HIDDEN);
    expect(screen.getByTestId('stat-readiness')).toHaveTextContent('Readiness · Hidden');
    expect(screen.getByTestId('stat-sleep')).toHaveTextContent('Sleep · Hidden');
    expect(screen.getByTestId('line-readiness')).toHaveTextContent(/Go by how you feel/);
  });

  it('says it in Dutch', async () => {
    await show(<MorningBrief />, ALL_HIDDEN, 'nl');
    expect(screen.getByTestId('stat-readiness')).toHaveTextContent('Paraatheid · Verborgen');
  });
});

describe('stealth mode on score pages', () => {
  it('hides the Readiness header ring and its band', async () => {
    await show(<ReadinessScreen />, ALL_HIDDEN);
    expect(screen.getByTestId('ring-readiness-detail-hidden')).toBeTruthy();
    expect(screen.queryByTestId('readiness-band')).toBeNull();
    expect(screen.queryByTestId('readiness-tick')).toBeNull();
    expect(screen.queryByTestId('readiness-verdict')).toBeNull();
  });

  it('hides the Sleep score header ring', async () => {
    await show(<SleepScreen />, ALL_HIDDEN);
    expect(screen.getByTestId('ring-sleep-score-hidden')).toBeTruthy();
    expect(screen.queryByTestId('sleep-tick')).toBeNull();
  });

  it('hides the Load header ring and its target arc', async () => {
    await show(<TrainingScreen />, ALL_HIDDEN);
    expect(screen.getByTestId('ring-load-detail-hidden')).toBeTruthy();
    expect(screen.queryByTestId('ring-load-detail-target')).toBeNull();
  });

  it('hides the Stress gauge', async () => {
    await show(<StressScreen />, ALL_HIDDEN);
    expect(screen.getByTestId('stress-hidden')).toBeTruthy();
    expect(screen.queryByTestId('stress-score')).toBeNull();
    expect(screen.queryByTestId('stress-latest-level')).toBeNull();
  });
});

const latest: { userData: UserData | null } = { userData: null };

function Stateful() {
  const base = fixtureAppData('en');
  const [userData, setUserData] = useState<UserData>(base.userData);
  latest.userData = userData;
  return withAppData(<YouScreen />, 'en', {
    userData,
    updateUserData: async (patch) => {
      setUserData((current) => ({ ...current, ...patch }));
      return true;
    },
  });
}

describe('stealth mode in Settings', () => {
  it('turns on with one tap, hides every score, and lets each one be picked', async () => {
    await render(<Stateful />);
    expect(screen.getByTestId('setting-row-stealthMode')).toHaveTextContent(/Stealth mode/);
    expect(screen.queryByTestId('stealth-metrics')).toBeNull();
    await fireEvent(screen.getByTestId('you-stealth-mode'), 'valueChange', true);
    expect(latest.userData?.stealthMode).toEqual({ enabled: true, hidden: ['readiness', 'load', 'sleepScore', 'stress'] });
    await fireEvent.press(screen.getByTestId('stealth-metric-stress'));
    expect(latest.userData?.stealthMode.hidden).toEqual(['readiness', 'load', 'sleepScore']);
    await fireEvent(screen.getByTestId('you-stealth-mode'), 'valueChange', false);
    expect(latest.userData?.stealthMode).toEqual({ enabled: false, hidden: ['readiness', 'load', 'sleepScore'] });
    expect(screen.queryByTestId('stealth-metrics')).toBeNull();
  });

  it('is found by searching', async () => {
    await render(<Stateful />);
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'stealth');
    expect(screen.getByTestId('setting-row-stealthMode')).toBeTruthy();
  });
});

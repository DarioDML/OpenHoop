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
import StealthSettingsScreen from '@/app/settings/stealth';
import YouScreen from '@/app/you/index';
import { MorningBrief } from '@/ui/daily/MorningBrief';

const days = createFixtureDays(FIXTURE_NOW);
const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);
const BASE: UserData = { ...defaultUserData(), onboardingDone: true, heightCm: 180, weightKg: 80, sex: 'male' };
const ALL_HIDDEN: UserData = { ...BASE, stealthMode: { enabled: true, hidden: [...STEALTH_METRICS], changedAt: 1_000 } };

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
    expect(screen.getByTestId('stress-tile-hidden')).toHaveTextContent('Hidden');
    expect(screen.getByTestId('card-stress')).toHaveTextContent(/Stealth mode/);
  });

  it('hides only the scores that are picked', async () => {
    await show(<HomeScreen />, { ...BASE, stealthMode: { enabled: true, hidden: ['load'], changedAt: 1_000 } });
    expect(screen.getByTestId('ring-load-hidden')).toBeTruthy();
    expect(screen.queryByTestId('ring-readiness-hidden')).toBeNull();
    expect(screen.queryByTestId('ring-sleep-hidden')).toBeNull();
  });

  it('shows every number again when stealth mode is off, even with scores picked', async () => {
    await show(<HomeScreen />, { ...BASE, stealthMode: { enabled: false, hidden: [...STEALTH_METRICS], changedAt: 1_000 } });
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
    expect(screen.getByTestId('stealth-hidden-readiness')).toHaveTextContent(/^Readiness is hidden/);
    expect(screen.getByTestId('readings-note')).toHaveTextContent(/These are measurements, not scores/);
    expect(screen.queryByTestId('row-sleep')).toBeNull();
    expect(screen.getByTestId('row-hrv')).toBeTruthy();
    expect(screen.queryByTestId('card-contributions')).toBeNull();
    expect(screen.queryByTestId('chart-readiness-week')).toBeNull();
  });

  it('shows the score once on request without turning stealth mode off', async () => {
    const { tap, data } = await stateful(<ReadinessScreen />, ALL_HIDDEN);
    await tap('stealth-show-readiness');
    expect(screen.queryByTestId('ring-readiness-detail-hidden')).toBeNull();
    expect(screen.queryByTestId('stealth-hidden-readiness')).toBeNull();
    expect(data().stealthMode.enabled).toBe(true);
  });

  it('turns stealth mode off from the hidden card', async () => {
    const { tap, data } = await stateful(<ReadinessScreen />, ALL_HIDDEN);
    await tap('stealth-off-readiness');
    expect(data().stealthMode.enabled).toBe(false);
    expect(data().stealthMode.hidden).toEqual([...STEALTH_METRICS]);
    expect(screen.queryByTestId('ring-readiness-detail-hidden')).toBeNull();
  });

  it('hides the Sleep score header ring', async () => {
    await show(<SleepScreen />, ALL_HIDDEN);
    expect(screen.getByTestId('ring-sleep-score-hidden')).toBeTruthy();
    expect(screen.queryByTestId('sleep-tick')).toBeNull();
    expect(screen.getByTestId('stealth-hidden-sleepScore')).toHaveTextContent(/^Sleep score is hidden/);
  });

  it('hides the Load header ring and its target arc', async () => {
    await show(<TrainingScreen />, ALL_HIDDEN);
    expect(screen.getByTestId('ring-load-detail-hidden')).toBeTruthy();
    expect(screen.queryByTestId('ring-load-detail-target')).toBeNull();
    expect(screen.getByTestId('stealth-hidden-load')).toBeTruthy();
    expect(screen.queryByTestId('load-history')).toBeNull();
  });

  it('hides the Stress gauge', async () => {
    await show(<StressScreen />, ALL_HIDDEN);
    expect(screen.getByTestId('stress-hidden')).toBeTruthy();
    expect(screen.queryByTestId('stress-score')).toBeNull();
    expect(screen.queryByTestId('stress-latest-level')).toBeNull();
    expect(screen.getByTestId('stealth-hidden-stress')).toBeTruthy();
    expect(screen.queryByTestId('stress-hours-card')).toBeNull();
  });
});

async function stateful(node: ReactNode, start: UserData): Promise<{ tap: (id: string) => Promise<void>; data: () => UserData }> {
  const holder: { userData: UserData } = { userData: start };
  function Host() {
    const [userData, setUserData] = useState<UserData>(start);
    holder.userData = userData;
    return withAppData(node, 'en', {
      ...overrides(userData),
      updateUserData: async (patch) => {
        setUserData((current) => ({ ...current, ...patch }));
        return true;
      },
    }, NOW_S);
  }
  await render(<Host />);
  return { tap: async (id) => void (await fireEvent.press(screen.getByTestId(id))), data: () => holder.userData };
}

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
  it('opens its own page from Settings and is found by searching', async () => {
    await render(<Stateful />);
    expect(screen.getByTestId('setting-row-stealthMode')).toHaveTextContent(/Stealth mode/);
    await fireEvent.changeText(screen.getByTestId('settings-search'), 'stealth');
    expect(screen.getByTestId('setting-row-stealthMode')).toBeTruthy();
  });

  it('turns on with one tap, hides every score, and lets each one be picked', async () => {
    const { data } = await stateful(<StealthSettingsScreen />, BASE);
    expect(screen.getByTestId('stealth-status')).toHaveTextContent('Off');
    await fireEvent(screen.getByTestId('stealth-enabled'), 'valueChange', true);
    expect(data().stealthMode).toMatchObject({ enabled: true, hidden: ['readiness', 'load', 'sleepScore', 'stress'] });
    expect(screen.getByTestId('stealth-status')).toHaveTextContent('On · 4 scores hidden');
    await fireEvent(screen.getByTestId('stealth-metric-stress'), 'valueChange', false);
    expect(data().stealthMode.hidden).toEqual(['readiness', 'load', 'sleepScore']);
    expect(screen.getByTestId('stealth-status')).toHaveTextContent('On · 3 scores hidden');
    await fireEvent(screen.getByTestId('stealth-enabled'), 'valueChange', false);
    expect(data().stealthMode).toMatchObject({ enabled: false, hidden: ['readiness', 'load', 'sleepScore'] });
    expect(data().stealthMode.changedAt).toBeGreaterThan(0);
  });

  it('shows the scores in the order of the design with their notes', async () => {
    await stateful(<StealthSettingsScreen />, BASE);
    expect(screen.getByTestId('stealth-row-load')).toHaveTextContent(/Activities still show time, distance and heart rate/);
    expect(screen.getByTestId('stealth-row-sleepScore')).toHaveTextContent(/Sleep times and stages stay visible/);
    expect(screen.getByTestId('stealth-one-tap')).toHaveTextContent(/press and hold the OpenHoop icon/i);
  });

  it('says it in Dutch', async () => {
    await render(withAppData(<StealthSettingsScreen />, 'nl', overrides(ALL_HIDDEN), NOW_S));
    expect(screen.getByTestId('stealth-status')).toHaveTextContent('Aan · 4 scores verborgen');
  });
});

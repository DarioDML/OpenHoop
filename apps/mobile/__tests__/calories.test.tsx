import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { bodyProfileFor, caloriesForDay } from '@/data/energyDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import type { Profile } from '@/data/types';
import { defaultUserData, type UserData } from '@/data/userData';
import { addDays, weekStart } from '@/data/derived';
import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { formatDuration, formatNumber } from '@/lib/format';
import type { BarChart as RealBarChart } from '@/ui/BarChart';
import type { DayRecord } from '@openhoop/core';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  router: { push: (href: string) => mockPush(href), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockBarData: Array<ReadonlyArray<number | null>> = [];

jest.mock('@/ui/BarChart', () => {
  const actual = jest.requireActual<{ BarChart: typeof RealBarChart }>('@/ui/BarChart');
  return {
    BarChart: (props: Parameters<typeof RealBarChart>[0]) => {
      mockBarData.push(props.data);
      return actual.BarChart(props);
    },
  };
});

import HomeScreen from '@/app/(tabs)/index';
import CaloriesScreen from '@/app/training/calories';

const days = createFixtureDays(FIXTURE_NOW);
const PROFILE: Profile = { birthYear: 1990, maxHeartRate: null };
const BODY: UserData = { ...defaultUserData(), onboardingDone: true, heightCm: 180, weightKg: 80, sex: 'male', dashboardTiles: ['calories'] };

function kcal(value: number | undefined): RegExp {
  return new RegExp(`${formatNumber(value ?? Number.NaN, 0, 'en')} kcal`);
}

function latest(): DayRecord {
  const day = days[days.length - 1];
  if (!day) throw new Error('fixture has no days');
  return day;
}

describe('calories derivation', () => {
  it('builds the body profile from user data and the birth year', () => {
    expect(bodyProfileFor(BODY, 80, PROFILE, 2026)).toEqual({ weightKg: 80, heightCm: 180, sex: 'male', ageYears: 36 });
    expect(bodyProfileFor({ ...BODY, sex: null }, 80, PROFILE, 2026)).toBeNull();
    expect(bodyProfileFor(BODY, 80, { ...PROFILE, birthYear: null }, 2026)).toBeNull();
    expect(bodyProfileFor(BODY, 80, { ...PROFILE, birthYear: 2012 }, 2026)).toBeNull();
    expect(bodyProfileFor(BODY, null, PROFILE, 2026)).toBeNull();
  });

  it('estimates a demo day with a complete profile', () => {
    const view = caloriesForDay(latest(), BODY, 80, PROFILE);
    expect(view.reason).toBeNull();
    expect(view.estimate?.restingKcal).toBeCloseTo(10 * 80 + 6.25 * 180 - 5 * 36 + 5, 6);
    expect(view.estimate?.totalKcal).toBeGreaterThan(view.estimate?.restingKcal ?? Infinity);
    expect(view.coverage).toBeCloseTo(1380 / 1440, 6);
  });

  it('gives a reason instead of a number when data or profile is missing', () => {
    expect(caloriesForDay(latest(), defaultUserData(), null, PROFILE).reason).toBe('no-profile');
    expect(caloriesForDay({ ...latest(), activeMinutes: undefined }, BODY, 80, PROFILE).reason).toBe('missing-signal');
    const lowCoverage = days[25];
    if (!lowCoverage) throw new Error('fixture day 25 missing');
    expect(caloriesForDay(lowCoverage, BODY, 80, PROFILE).reason).toBe('low-coverage');
  });
});

describe('calories tile', () => {
  it('shows the estimate with its label and no level letter on the dashboard', async () => {
    const expected = caloriesForDay(latest(), BODY, 80, PROFILE).estimate?.totalKcal ?? 0;
    await render(withAppData(<HomeScreen />, 'en', { userData: BODY, profile: PROFILE }));
    expect(screen.getByTestId('tile-calories-value')).toHaveTextContent(formatNumber(expected, 0, 'en'));
    expect(screen.getByText('Estimate')).toBeTruthy();
    expect(screen.queryAllByText('C')).toHaveLength(0);
  });
});

describe('Training › Calories', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockParams = {};
  });

  it('shows total, resting and active energy with the method', async () => {
    const estimate = caloriesForDay(latest(), BODY, 80, PROFILE).estimate;
    await render(withAppData(<CaloriesScreen />, 'en', { userData: BODY, profile: PROFILE }));
    expect(screen.getByTestId('calories-total')).toHaveTextContent(kcal(estimate?.totalKcal));
    expect(screen.getByTestId('calories-resting')).toHaveTextContent(kcal(estimate?.restingKcal));
    expect(screen.getByTestId('calories-active')).toHaveTextContent(kcal(estimate?.activeKcal));
    expect(screen.getByTestId('calories-active-time')).toHaveTextContent(/\d/);
    expect(screen.getByTestId('calories-coverage')).toHaveTextContent(/covered 96%/);
    expect(screen.getByText(/Keytel et al\. \(2005\)/)).toBeTruthy();
    expect(screen.queryByTestId('calories-other')).toBeNull();
  });

  it('states that sex other uses the mean of both equations', async () => {
    await render(withAppData(<CaloriesScreen />, 'nl', { userData: { ...BODY, sex: 'other' }, profile: PROFILE }));
    expect(screen.getByTestId('calories-other')).toHaveTextContent(/gemiddelde van de formules/);
    expect(screen.getByText('Schatting')).toBeTruthy();
  });

  it('asks for the body profile when it is incomplete', async () => {
    await render(withAppData(<CaloriesScreen />, 'en', { userData: { ...BODY, weightKg: null }, profile: PROFILE }));
    expect(screen.getByTestId('calories-reason')).toHaveTextContent('Body profile incomplete');
    expect(screen.queryByTestId('calories-total')).toBeNull();
    await fireEvent.press(screen.getByTestId('calories-profile'));
    expect(mockPush).toHaveBeenCalledWith('/you/edit');
  });
});

describe('Training › Calories over a range', () => {
  beforeEach(() => {
    mockParams = {};
  });

  it('shows the split for a past day from ?day=', async () => {
    const past = days[days.length - 2];
    if (past === undefined) throw new Error('fixture');
    const estimate = caloriesForDay(past, BODY, 80, PROFILE).estimate;
    mockParams = { day: past.day };
    await render(withAppData(<CaloriesScreen />, 'en', { userData: BODY, profile: PROFILE }));
    expect(screen.getByTestId('calories-resting')).toHaveTextContent(kcal(estimate?.restingKcal));
    expect(screen.getByTestId('calories-active')).toHaveTextContent(kcal(estimate?.activeKcal));
  });

  it('shows a bar per day, gaps as gaps, and averages that match caloriesForDay on Week', async () => {
    const last = latest();
    const start = weekStart(last.day);
    const gap = addDays(last.day, -1) >= start ? addDays(last.day, -1) : null;
    const list = days.filter((d) => d.day !== gap);
    const inWeek = list.filter((d) => d.day >= start && d.day <= last.day);
    const estimates = inWeek.map((d) => caloriesForDay(d, BODY, 80, PROFILE).estimate).filter((e) => e !== null);
    const avg = (pick: (e: (typeof estimates)[number]) => number): string => formatNumber(estimates.reduce((sum, e) => sum + pick(e), 0) / estimates.length, 0, 'en');
    await render(withAppData(<CaloriesScreen />, 'en', { days: list, userData: BODY, profile: PROFILE }));
    await fireEvent.press(screen.getByTestId('range-week'));
    expect(screen.getByTestId('calories-avg-total')).toHaveTextContent(`${avg((e) => e.totalKcal)} kcal`, { exact: false });
    expect(screen.getByTestId('calories-avg-resting')).toHaveTextContent(`${avg((e) => e.restingKcal)} kcal`, { exact: false });
    expect(screen.getByTestId('calories-avg-active')).toHaveTextContent(`${avg((e) => e.activeKcal)} kcal`, { exact: false });
    const bars = mockBarData[mockBarData.length - 1] ?? [];
    let elapsed = 0;
    for (let d = start; d <= last.day; d = addDays(d, 1)) elapsed++;
    expect(bars).toHaveLength(elapsed);
    if (gap !== null) {
      let i = 0;
      for (let d = start; d < gap; d = addDays(d, 1)) i++;
      expect(bars[i]).toBeNull();
    }
  });

  it('lands on Day from a Find link, whatever range was last used', async () => {
    const view = await render(withAppData(<CaloriesScreen />, 'en', { userData: BODY, profile: PROFILE }));
    await fireEvent.press(screen.getByTestId('range-week'));
    expect(screen.queryByTestId('calories-resting')).toBeNull();
    mockParams = { range: 'day' };
    await view.rerender(withAppData(<CaloriesScreen />, 'en', { userData: BODY, profile: PROFILE }));
    expect(screen.getByTestId('calories-resting')).toBeTruthy();
  });

  it('gives the estimate reason when no day in the range has one', async () => {
    await render(withAppData(<CaloriesScreen />, 'en', { userData: { ...BODY, weightKg: null }, profile: PROFILE }));
    await fireEvent.press(screen.getByTestId('range-week'));
    expect(screen.getByTestId('calories-none')).toHaveTextContent('Body profile incomplete');
  });

  it('shows the active time of caloriesForDay', async () => {
    const estimate = caloriesForDay(latest(), BODY, 80, PROFILE).estimate;
    if (estimate === null) throw new Error('fixture');
    const t: TFunction = (key, params) => translate('en', key, params);
    await render(withAppData(<CaloriesScreen />, 'en', { userData: BODY, profile: PROFILE }));
    expect(screen.getByTestId('calories-active-time')).toHaveTextContent(formatDuration(t, estimate.activeMinutes * 60), { exact: false });
  });

  it('gives a reason with no days and with one day', async () => {
    const view = await render(withAppData(<CaloriesScreen />, 'en', { days: [], userData: BODY, profile: PROFILE }));
    expect(screen.getByTestId('calories-none')).toBeTruthy();
    await view.rerender(withAppData(<CaloriesScreen />, 'en', { days: [latest()], userData: BODY, profile: PROFILE }));
    expect(screen.getByTestId('calories-card')).toBeTruthy();
  });
});

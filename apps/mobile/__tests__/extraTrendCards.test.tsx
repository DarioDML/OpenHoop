import type { DayRecord } from '@openhoop/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { useAppData } from '@/data/context';
import { addDays } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';
import type { HeartRatePoint } from '@/data/types';
import { SCRUB_HOLD_MS } from '@/ui/chartScrub';

import { FIXTURE_NOW, withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import StressScreen from '@/app/health/stress';
import { sliceWindow, SleepRangeView } from '@/ui/sleep/SleepRangeView';
import { TrendsView } from '@/ui/training/TrendsView';

const days = createFixtureDays(FIXTURE_NOW);
const layout = { nativeEvent: { layout: { width: 200, height: 120, x: 0, y: 0 } } };

function lastWeek(list: readonly DayRecord[]): { from: string; to: string; days: number } {
  const to = list[list.length - 1]?.day ?? '2026-01-07';
  return { from: addDays(to, -6), to, days: 7 };
}

function WeekTrends() {
  const { days: list } = useAppData();
  return <TrendsView span={lastWeek(list)} />;
}

async function hold(testID: string, locationX: number, locationY = 0): Promise<void> {
  await fireEvent(screen.getByTestId(testID), 'layout', layout);
  await fireEvent(screen.getByTestId(testID), 'responderGrant', { nativeEvent: { locationX, locationY } });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, SCRUB_HOLD_MS + 50));
  });
}

function MonthsTrends() {
  const { days: list } = useAppData();
  const to = list[list.length - 1]?.day ?? '2026-01-07';
  return <TrendsView span={{ from: addDays(to, -179), to, days: 180 }} />;
}

describe('easy and hard minutes card', () => {
  it('splits the zone time into easy and hard shares and reads a day on hold', async () => {
    const zoned = days.map((d) => ({ ...d, zoneSeconds: [0, 600, 600, 600, 300, 300] }));
    await render(withAppData(<WeekTrends />, 'en', { days: zoned }));
    expect(screen.getByTestId('trends-hold-hint')).toHaveTextContent('Press and hold a chart to see the values at that point.');
    expect(screen.getByTestId('intensity-share')).toHaveTextContent('75%zones 1–325%zones 4–5');
    expect(screen.getByTestId('intensity-legend')).toHaveTextContent('Zones 1–3Zones 4–5');
    expect(screen.getByTestId('intensity-takeaway')).toHaveTextContent('Most of your training is easy, with a hard share that stays about the same.');
    expect(screen.queryByTestId('intensity-chart-tip')).toBeNull();
    await hold('intensity-chart-plot', 199, 0);
    expect(screen.getByTestId('intensity-chart-indicator')).toBeTruthy();
    expect(screen.getByTestId('intensity-chart-tip')).toHaveTextContent(/1–330/);
    expect(screen.getByTestId('intensity-chart-tip')).toHaveTextContent(/4–510$/);
  });

  it('sums the minutes per month as hours over long ranges', async () => {
    const first = days[0];
    if (first === undefined) throw new Error('fixture');
    const zoned = Array.from({ length: 120 }, (_, i) => ({ ...(days[i % days.length] ?? first), day: addDays('2026-01-01', i), zoneSeconds: [0, 600, 600, 600, 300, 300] }));
    await render(withAppData(<MonthsTrends />, 'en', { days: zoned }));
    expect(screen.getByText('Time in heart-rate zones each month. Zones 1 to 3 are easy to steady, 4 and 5 are hard.')).toBeTruthy();
    await hold('intensity-chart-plot', 199, 0);
    expect(screen.getByTestId('intensity-chart-tip')).toHaveTextContent(/:\d\d/);
  });

  it('stays away when no day has zone time', async () => {
    await render(withAppData(<WeekTrends />, 'en', { days: days.map((d) => ({ ...d, zoneSeconds: [] })) }));
    expect(screen.queryByTestId('intensity-card')).toBeNull();
  });
});

describe('restorative sleep trend', () => {
  it('draws deep plus REM sleep as a share of sleep per night', async () => {
    const staged = days.map((d) => ({ ...d, sleep: { ...d.sleep, stages: { algo: 'test', reason: null, coverage: 1, totals: { wake: 600, light: 14_400, deep: 3_600, rem: 3_600 } } } }));
    const window = lastWeek(staged);
    await render(withAppData(<SleepRangeView days={staged} window={window} range="week" />, 'en', { days: staged }));
    expect(sliceWindow(staged, window).length).toBeGreaterThan(0);
    expect(screen.getByTestId('restorative-headline')).toHaveTextContent('33%latest night · typical 33–48%');
    expect(screen.getByText('Deep plus REM sleep, as a share of your time asleep. One point per night.')).toBeTruthy();
    expect(screen.getByTestId('sleep-hold-hint')).toBeTruthy();
    expect(screen.queryByTestId('restorative-takeaway')).toBeNull();
  });

  it('shows one point per week over long ranges and counts the weeks inside the typical range', async () => {
    const staged = days.map((d) => ({ ...d, sleep: { ...d.sleep, stages: { algo: 'test', reason: null, coverage: 1, totals: { wake: 600, light: 14_400, deep: 3_600, rem: 3_600 } } } }));
    const to = staged[staged.length - 1]?.day ?? '2026-01-07';
    const window = { from: addDays(to, -179), to, days: 180 };
    await render(withAppData(<SleepRangeView days={staged} window={window} range="6m" />, 'en', { days: staged }));
    expect(screen.getByTestId('restorative-headline')).toHaveTextContent('33%this week · typical 33–48%');
    expect(screen.getByTestId('restorative-takeaway')).toHaveTextContent(/^Inside the typical range (\d+) of (\d+) weeks\.$/);
  });
});

describe('daytime vs sleep stress', () => {
  it('pairs the daytime high-stress share with the night share', async () => {
    const night = (from: number): HeartRatePoint[] => Array.from({ length: 20 }, (_, i) => ({ t: from + i * 300, hr: i < 15 ? 50 : 60 }));
    await render(withAppData(<StressScreen />, 'en', { heartRateBetween: async (from: number) => night(from) }));
    await waitFor(() => expect(screen.getByTestId('stress-compare-headline')).toHaveTextContent(/^\d+%daytime25%during sleep$/), { timeout: 4000 });
    expect(screen.getByTestId('stress-compare-legend')).toHaveTextContent('DaytimeDuring sleep');
    await hold('stress-compare-chart-plot', 199, 0);
    expect(screen.getByTestId('stress-compare-chart-tip')).toHaveTextContent(/^Week of .*during sleep25%$/);
  });

  it('is left out when there is nothing to compare', async () => {
    await render(withAppData(<StressScreen />, 'en', { days: [] }));
    expect(screen.queryByTestId('stress-compare')).toBeNull();
  });
});

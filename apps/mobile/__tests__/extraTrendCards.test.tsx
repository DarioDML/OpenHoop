import type { DayRecord } from '@openhoop/core';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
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

describe('aerobic vs high-intensity card', () => {
  it('sums zone minutes for the period and reads a day on hold', async () => {
    const zoned = days.map((d) => ({ ...d, zoneSeconds: [0, 600, 600, 600, 300, 300] }));
    await render(withAppData(<WeekTrends />, 'en', { days: zoned }));
    expect(screen.getByTestId('intensity-share')).toHaveTextContent('25% of your zone time was high intensity');
    expect(screen.getByTestId('intensity-legend')).toHaveTextContent('Aerobic, zones 1–3 · 210 minHigh intensity, zones 4–5 · 70 min');
    await hold('intensity-chart-plot', 200, 0);
    expect(screen.getByTestId('intensity-chart-scrub')).toHaveTextContent(/: Aerobic 30 min$/);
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
    expect(screen.getByTestId('avg-restorative')).toHaveTextContent('Average 33%');
  });
});

describe('daytime vs sleep stress', () => {
  it('pairs the daytime high-stress share with the night share', async () => {
    const night = (from: number): HeartRatePoint[] => Array.from({ length: 20 }, (_, i) => ({ t: from + i * 300, hr: i < 15 ? 50 : 60 }));
    await render(withAppData(<StressScreen />, 'en', { heartRateBetween: async (from: number) => night(from) }));
    expect(await screen.findByText('Sleep · avg 25%')).toBeTruthy();
    expect(screen.getByTestId('stress-compare-legend')).toHaveTextContent(/^Daytime · avg \d+%Sleep · avg 25%$/);
  });

  it('is left out when there is nothing to compare', async () => {
    await render(withAppData(<StressScreen />, 'en', { days: [] }));
    expect(screen.queryByTestId('stress-compare')).toBeNull();
  });
});

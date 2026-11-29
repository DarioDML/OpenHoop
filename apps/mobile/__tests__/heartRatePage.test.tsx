import type { DayRecord } from '@openhoop/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createFixtureDays } from '@/data/fixtureSource';
import { latestHeartRateDayIndex } from '@/data/healthDerived';
import { translate } from '@/i18n';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import HeartRateScreen from '@/app/health/heart-rate';

const days = createFixtureDays(FIXTURE_NOW);
const index = latestHeartRateDayIndex(days);
const shown = days[index] as DayRecord;

function withAwake(awakeAvg: number | null): DayRecord[] {
  return days.map((d, i) => (i === index ? { ...d, heartRate: { ...d.heartRate, awakeAvg } } : d));
}

beforeEach(() => {
  mockPush.mockClear();
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('heart rate page', () => {
  it('shows the average awake heart rate of the day', async () => {
    await render(withAppData(<HeartRateScreen />, 'en', { days: withAwake(71.6) }));
    expect(screen.getByTestId('hr-awake-value')).toHaveTextContent('72 bpm');
    expect(screen.getByTestId('hr-awake')).toHaveTextContent(translate('en', 'metric.awakeHr'), { exact: false });
  });

  it('says why the awake heart rate is missing', async () => {
    await render(withAppData(<HeartRateScreen />, 'en', { days: withAwake(null) }));
    expect(screen.getByTestId('hr-awake')).toHaveTextContent(translate('en', 'hr.awake.none'), { exact: false });
    expect(screen.queryByTestId('hr-awake-value')).toBeNull();
  });

  it('draws the movement trace for the day under the heart-rate curve', async () => {
    const motionSeries = jest.fn(async (from: number) => Array.from({ length: 20 }, (_, i) => ({ t: from + i * 300, g: 0.01 * (i % 4) })));
    await render(withAppData(<HeartRateScreen />, 'en', { motionSeries }));
    await waitFor(() => expect(screen.getByTestId('hr-motion-trace')).toBeTruthy());
    expect(motionSeries).toHaveBeenCalledWith(shown.start, shown.end);
  });

  it('says so when no movement was stored', async () => {
    await render(withAppData(<HeartRateScreen />, 'en', { motionSeries: async () => [] }));
    await waitFor(() => expect(screen.getByTestId('hr-motion-none')).toHaveTextContent(translate('en', 'hr.motion.none')));
  });

  it('shows live heart rate while the band streams', async () => {
    await render(withAppData(<HeartRateScreen />, 'en', { live: { active: true, heartRate: 66, lastRrMs: 900, updatedAt: 1 } }));
    expect(screen.getByTestId('hr-live-value')).toHaveTextContent('66 bpm');
  });

  it('links the resting view to the resting heart rate vital page', async () => {
    await render(withAppData(<HeartRateScreen />, 'en'));
    await act(async () => fireEvent.press(screen.getByTestId('hr-tab-resting')));
    await act(async () => fireEvent.press(screen.getByTestId('hr-resting-detail')));
    expect(mockPush).toHaveBeenCalledWith('/health/vital/resting-heart-rate');
  });

  it('renders without any days', async () => {
    await render(withAppData(<HeartRateScreen />, 'en', { days: [] }));
    expect(screen.getByTestId('health-heart-rate')).toBeTruthy();
    expect(screen.getByTestId('hr-awake')).toBeTruthy();
  });
});

describe('review fixes', () => {
  it('the awake heart rate name explains itself in place', async () => {
    await render(withAppData(<HeartRateScreen />, 'en', { days: withAwake(70) }));
    await act(async () => fireEvent.press(screen.getByTestId('hr-awake-name')));
    expect(screen.getByTestId('about-sheet')).toHaveTextContent(translate('en', 'term.awakeHr.body'), { exact: false });
  });

  it('the resting detail opens the vital page for the day on screen', async () => {
    await render(withAppData(<HeartRateScreen />, 'en'));
    await act(async () => fireEvent.press(screen.getByTestId('hr-prev')));
    await act(async () => fireEvent.press(screen.getByTestId('hr-tab-resting')));
    await act(async () => fireEvent.press(screen.getByTestId('hr-resting-detail')));
    expect(mockPush).toHaveBeenCalledWith(`/health/vital/resting-heart-rate?day=${days[index - 1]?.day ?? ''}`);
  });
});

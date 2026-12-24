import type { DayRecord } from '@openhoop/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import { itemAt } from '@openhoop/protocol/guards';

import { createFixtureDays } from '@/data/fixtureSource';
import { latestHeartRateDayIndex } from '@/data/healthDerived';
import { buildSearchIndex, entryHref } from '@/data/searchIndex';
import { translate } from '@/i18n';
import { formatShortDay } from '@/lib/format';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import HealthScreen from '@/app/(tabs)/health';
import TrainingScreen from '@/app/(tabs)/training';
import FindScreen from '@/app/find';
import HeartRateScreen from '@/app/health/heart-rate';

const days = createFixtureDays(FIXTURE_NOW);
const index = latestHeartRateDayIndex(days);
const shown = itemAt(days, index);
const workout: DayRecord['workouts'][number] = { start: 0, end: 0, zoneSeconds: [0, 0, 0, 0, 0], avgHr: 120, maxHr: 140, source: 'auto', label: null };

function withAwake(awakeAvg: number | null): DayRecord[] {
  return days.map((d, i) => (i === index ? { ...d, heartRate: { ...d.heartRate, awakeAvg } } : d));
}

beforeEach(() => {
  mockPush.mockClear();
  mockParams = {};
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

  it('shows how clear the heart-rate signal was', async () => {
    const heartRateSignal = jest.fn(async (from: number) => [
      { t: from, knownS: 300, clearS: 300 },
      { t: from + 300, knownS: 100, clearS: 0 },
    ]);
    await render(withAppData(<HeartRateScreen />, 'en', { heartRateSignal }));
    await waitFor(() => expect(screen.getByTestId('hr-signal-trace')).toBeTruthy());
    expect(screen.getByTestId('hr-signal-share')).toHaveTextContent(translate('en', 'hr.signal.share', { percent: '75' }));
    expect(heartRateSignal).toHaveBeenCalledWith(shown.start, shown.end);
  });

  it('asks for exactly the workouts in the Workouts view and adds them up', async () => {
    const workouts = [
      { ...workout, start: shown.start + 36_007, end: shown.start + 36_247 },
      { ...workout, start: shown.start + 50_011, end: shown.start + 50_311 },
    ];
    const heartRateSignal = jest.fn(async (from: number) => [{ t: from, knownS: 200, clearS: from === workouts[0]?.start ? 200 : 100 }]);
    await render(withAppData(<HeartRateScreen />, 'en', { days: days.map((d, i) => (i === index ? { ...d, workouts } : d)), heartRateSignal }));
    heartRateSignal.mockClear();
    await act(async () => fireEvent.press(screen.getByTestId('hr-tab-workouts')));
    await waitFor(() => expect(screen.getByTestId('hr-signal-share')).toHaveTextContent(translate('en', 'hr.signal.share', { percent: '75' })));
    expect(heartRateSignal.mock.calls).toEqual(workouts.map((w) => [w.start, w.end]));
  });

  it('gives the share without a line when there is one block only', async () => {
    await render(withAppData(<HeartRateScreen />, 'en', { heartRateSignal: async (from: number) => [{ t: from, knownS: 200, clearS: 50 }] }));
    await waitFor(() => expect(screen.getByTestId('hr-signal-share')).toHaveTextContent(translate('en', 'hr.signal.share', { percent: '25' })));
    expect(screen.queryByTestId('hr-signal-trace')).toBeNull();
  });

  it('says so when the signal number was not stored', async () => {
    await render(withAppData(<HeartRateScreen />, 'en', { heartRateSignal: async () => [] }));
    await waitFor(() => expect(screen.getByTestId('hr-signal-none')).toHaveTextContent(translate('en', 'hr.signal.none')));
    expect(screen.queryByTestId('hr-signal-share')).toBeNull();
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

function withoutHeartRate(indexes: readonly number[]): DayRecord[] {
  return days.map((d, i) => (indexes.includes(i) ? { ...d, heartRate: { ...d.heartRate, min: null, avg: null, max: null, awakeAvg: null } } : d));
}

function paramsOf(href: unknown): Record<string, string> {
  if (typeof href === 'string') return Object.fromEntries(new URLSearchParams(href.split('?')[1] ?? ''));
  if (typeof href === 'object' && href !== null && 'params' in href) return { ...(href.params as Record<string, string>) };
  return {};
}

describe('the day the heart rate page opens on', () => {
  const past = itemAt(days, index - 3);
  const shortDay = (d: DayRecord): string => formatShortDay(d.day, 'en');

  it('opens on the day in the link', async () => {
    mockParams = { day: past.day };
    await render(withAppData(<HeartRateScreen />, 'en'));
    expect(screen.getByTestId('hr-day')).toHaveTextContent(shortDay(past));
    expect(screen.queryByTestId('hr-fallback')).toBeNull();
  });

  it('says so when the day has no heart rate and shows the latest day that has', async () => {
    mockParams = { day: past.day };
    await render(withAppData(<HeartRateScreen />, 'en', { days: withoutHeartRate([index - 3]) }));
    expect(screen.getByTestId('hr-day')).toHaveTextContent(shortDay(shown));
    expect(screen.getByTestId('hr-fallback')).toHaveTextContent(translate('en', 'health.hr.fallback', { day: shortDay(past), shown: shortDay(shown) }));
  });

  it('says so when the latest day has no heart rate yet', async () => {
    const before = itemAt(days, index - 1);
    await render(withAppData(<HeartRateScreen />, 'en', { days: withoutHeartRate([index]) }));
    expect(screen.getByTestId('hr-day')).toHaveTextContent(shortDay(before));
    expect(screen.getByTestId('hr-fallback')).toHaveTextContent(shortDay(shown), { exact: false });
  });

  it('steps onto a day without heart rate and off it again', async () => {
    const without = itemAt(days, index - 1);
    await render(withAppData(<HeartRateScreen />, 'en', { days: withoutHeartRate([index - 1]) }));
    await act(async () => fireEvent.press(screen.getByTestId('hr-prev')));
    expect(screen.getByTestId('hr-day')).toHaveTextContent(shortDay(without));
    expect(screen.queryByTestId('hr-fallback')).toBeNull();
    await act(async () => fireEvent.press(screen.getByTestId('hr-prev')));
    expect(screen.getByTestId('hr-day')).toHaveTextContent(shortDay(itemAt(days, index - 2)));
    await act(async () => fireEvent.press(screen.getByTestId('hr-next')));
    expect(screen.getByTestId('hr-day')).toHaveTextContent(shortDay(without));
  });

  it('steps back from the latest day it fell back to', async () => {
    mockParams = { day: past.day };
    await render(withAppData(<HeartRateScreen />, 'en', { days: withoutHeartRate([index - 3]) }));
    await act(async () => fireEvent.press(screen.getByTestId('hr-prev')));
    expect(screen.getByTestId('hr-day')).toHaveTextContent(shortDay(itemAt(days, index - 1)));
    expect(screen.queryByTestId('hr-fallback')).toBeNull();
  });

  it('has no note when no day has heart rate', async () => {
    await render(withAppData(<HeartRateScreen />, 'en', { days: withoutHeartRate(days.map((_, i) => i)) }));
    expect(screen.getByTestId('hr-day')).toHaveTextContent(shortDay(itemAt(days, days.length - 1)));
    expect(screen.queryByTestId('hr-fallback')).toBeNull();
  });

  const senders: ReadonlyArray<[string, ReactElement, string[]]> = [
    ['Training', <TrainingScreen key="training" />, ['training-hr-link']],
    ['the detail sheet', <TrainingScreen key="sheet" />, ['hr-avg', 'detail-open']],
    ['Health', <HealthScreen key="health" />, ['health-row-heart-rate']],
    ['Find', <FindScreen key="find" />, ['metric-heartRate24h']],
  ];

  it.each(senders)('%s sends the past day it shows', async (_name, sender, presses) => {
    mockParams = { day: past.day };
    const view = await render(withAppData(sender, 'en'));
    for (const id of presses) await act(async () => fireEvent.press(screen.getByTestId(id)));
    const href: unknown = mockPush.mock.calls.at(-1)?.[0];
    expect(typeof href === 'string' ? href : (href as { pathname: string }).pathname).toMatch(/^\/health\/heart-rate/);
    await view.unmount();
    mockParams = paramsOf(href);
    expect(mockParams.day).toBe(past.day);
    await render(withAppData(<HeartRateScreen />, 'en'));
    expect(screen.getByTestId('hr-day')).toHaveTextContent(shortDay(past));
  });

  it('every Find entry of the page reads the day', () => {
    const entries = buildSearchIndex({ t: (key, params) => translate('en', key, params), language: 'en' }).filter((entry) => entry.path === '/health/heart-rate');
    expect(entries.map((entry) => entry.id)).toEqual(expect.arrayContaining(['metric-heartRate', 'metric-awakeHr', 'page-heartRate']));
    for (const entry of entries) expect(paramsOf(entryHref(entry, past.day)).day).toBe(past.day);
  });
});

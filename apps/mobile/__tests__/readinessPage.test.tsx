import { ALGO } from '@openhoop/analytics';
import type { DayRecord, HrvTrendRecord, OffNightRecord } from '@openhoop/core';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { formatLongDay } from '@/data/dailyDerived';
import { createFixtureDays } from '@/data/fixtureSource';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };
let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import ReadinessScreen from '@/app/readiness/index';

const days = createFixtureDays(FIXTURE_NOW);
const lastIndex = days.length - 1;

beforeEach(() => {
  mockPush.mockClear();
  mockParams = {};
});

afterEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
});

const trend: HrvTrendRecord = { algo: ALGO.hrvTrend, reason: null, meanLn: Math.log(54), low: Math.log(56), high: Math.log(64), status: 'below', nights: 7, referenceNights: 28 };

const flag: OffNightRecord = {
  algo: ALGO.offNight,
  reason: null,
  flagged: true,
  level: 'first',
  run: 1,
  signals: [
    { signal: 'restingHr', z: 3 },
    { signal: 'respiratory', z: 2.5 },
  ],
  checks: [
    { signal: 'restingHr', value: 58, centre: 54, spread: 1.3333, z: 3 },
    { signal: 'respiratory', value: 16, centre: 15, spread: 0.4, z: 2.5 },
    { signal: 'skinTemp', value: 33.5, centre: 33.4, spread: 0.15, z: 0.67 },
    { signal: 'lnRmssd', value: Math.log(52), centre: Math.log(60), spread: 0.08, z: -1.79 },
  ],
};

function withRecords(flaggedAt: number | null): DayRecord[] {
  return days.map((d, i) => ({ ...d, hrvTrend: trend, ...(i === flaggedAt ? { offNight: flag } : {}) }));
}

type Rendered = ReturnType<typeof screen.toJSON>;

function idsOf(node: Rendered): string[] {
  if (node === null) return [];
  if (Array.isArray(node)) return node.flatMap(idsOf);
  const own = typeof node.props.testID === 'string' ? [node.props.testID] : [];
  return [...own, ...(node.children ?? []).flatMap((child) => (typeof child === 'string' ? [] : idsOf(child)))];
}

describe('Readiness page, Day', () => {
  it('shows the range bar and the Day cards in the order of the board', async () => {
    await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords(null) }));
    expect(screen.getByTestId('range-bar')).toBeTruthy();
    expect(screen.getByTestId('range-label')).toHaveTextContent(formatLongDay(days[lastIndex]?.day ?? '', 'en'));
    expect(screen.getByTestId('ring-readiness-detail')).toBeTruthy();
    const ids = idsOf(screen.toJSON());
    const order = ['ring-readiness-detail', 'card-load-target', 'card-vs-baseline', 'card-hrv-trend', 'card-contributions', 'card-week', 'row-method', 'readiness-level'];
    const at = order.map((id) => ids.indexOf(id));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('shows the unusual night only on a flagged night, above the load target', async () => {
    const { rerender } = await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords(lastIndex) }));
    const ids = idsOf(screen.toJSON());
    expect(ids.indexOf('card-unusual-night')).toBeGreaterThan(-1);
    expect(ids.indexOf('card-unusual-night')).toBeLessThan(ids.indexOf('card-load-target'));
    await rerender(withAppData(<ReadinessScreen />, 'en', { days: withRecords(null) }));
    expect(screen.queryByTestId('card-unusual-night')).toBeNull();
    await rerender(withAppData(<ReadinessScreen />, 'en', { days: withRecords(lastIndex - 1) }));
    expect(screen.queryByTestId('card-unusual-night')).toBeNull();
  });

  it('shows the unusual night of a flagged past day opened by its link', async () => {
    mockParams = { day: days[lastIndex - 1]?.day };
    await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords(lastIndex - 1) }));
    expect(screen.getByTestId('card-unusual-night')).toBeTruthy();
    expect(screen.getByTestId('range-label')).toHaveTextContent(formatLongDay(days[lastIndex - 1]?.day ?? '', 'en'));
  });

  it('opens Journal & impacts from the contributors', async () => {
    await render(withAppData(<ReadinessScreen />));
    await fireEvent.press(screen.getByTestId('link-impacts'));
    expect(mockPush).toHaveBeenCalledWith('/journal?tab=impacts');
  });

  it('moves to the Week range from the last seven days', async () => {
    await render(withAppData(<ReadinessScreen />));
    expect(screen.getAllByTestId(/^chart-readiness-week-/)).toHaveLength(7);
    await fireEvent.press(screen.getByTestId('link-trends'));
    expect(screen.getByTestId('readiness-range')).toBeTruthy();
    expect(screen.queryByTestId('card-vs-baseline')).toBeNull();
  });

  it('opens how it is computed from the method row', async () => {
    await render(withAppData(<ReadinessScreen />));
    await fireEvent.press(screen.getByTestId('row-method'));
    expect(within(screen.getByTestId('method-sheet')).getByText(/Three signals count/)).toBeTruthy();
  });

  it('gives a reason instead of a blank page without data', async () => {
    await render(withAppData(<ReadinessScreen />, 'en', { days: [] }));
    expect(screen.getByTestId('readiness-none')).toBeTruthy();
    expect(screen.queryByTestId('ring-readiness-detail')).toBeNull();
  });

  it('shows the one recorded day with its reason while readiness calibrates', async () => {
    const one = days.slice(-1).map((d) => ({ ...d, readiness: { ...d.readiness, value: null, reason: 'calibrating' as const }, readinessCalibrating: true }));
    await render(withAppData(<ReadinessScreen />, 'en', { days: one }));
    expect(screen.getByTestId('ring-readiness-detail')).toBeTruthy();
    expect(screen.getByTestId('card-load-target-calibrating')).toBeTruthy();
    expect(screen.getAllByTestId(/^chart-readiness-week-/)).toHaveLength(1);
  });
});

describe('Readiness page, Week to Year', () => {
  it('Week draws the readiness bars and the trend lines', async () => {
    mockParams = { range: 'week' };
    await render(withAppData(<ReadinessScreen />));
    expect(screen.getByTestId('readiness-range')).toBeTruthy();
    expect(screen.queryByTestId('ring-readiness-detail')).toBeNull();
    expect(screen.getAllByTestId(/^chart-readiness-\d{4}/)).toHaveLength(3);
    expect(screen.getByTestId('avg-readiness')).toHaveTextContent(/^avg \d+%$/);
    expect(screen.getByTestId('band-split')).toBeTruthy();
    for (const id of ['hrv', 'rhr', 'load', 'sleep']) expect(screen.getByTestId(`chart-${id}`)).toBeTruthy();
    expect(screen.getByTestId('trends-coach')).toBeTruthy();
  });

  it('Month averages per week and Year per month', async () => {
    mockParams = { range: 'month' };
    const { rerender } = await render(withAppData(<ReadinessScreen />));
    expect(screen.getByText('Weekly average')).toBeTruthy();
    expect(screen.getAllByTestId(/^chart-readiness-\d{4}/).length).toBeLessThanOrEqual(6);
    mockParams = { range: 'year' };
    await rerender(withAppData(<ReadinessScreen />));
    expect(screen.getByText('Monthly average')).toBeTruthy();
    expect(screen.getAllByTestId(/^chart-readiness-\d{4}/)).toHaveLength(2);
  });

  it('gives a reason for a range without data', async () => {
    mockParams = { range: 'week' };
    await render(withAppData(<ReadinessScreen />, 'en', { days: [] }));
    expect(screen.getByTestId('readiness-range-none')).toBeTruthy();
  });

  it('says how few days a range holds with one day only', async () => {
    mockParams = { range: 'month' };
    await render(withAppData(<ReadinessScreen />, 'en', { days: days.slice(-1) }));
    expect(screen.getByTestId('readiness-range-few')).toHaveTextContent(/^There are 1 days of data\./);
    expect(screen.getAllByTestId(/^chart-readiness-\d{4}/)).toHaveLength(1);
  });
});

describe('Readiness page at 360 dp, font 1.3, in Dutch', () => {
  it('keeps the title, the range bar and the method row untruncated', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<ReadinessScreen />, 'nl', { days: withRecords(lastIndex) }));
    const title = screen.getByRole('header', { name: 'Paraatheid' });
    expect(title.props.adjustsFontSizeToFit).toBe(true);
    expect(title.props.minimumFontScale).toBe(0.7);
    expect(screen.getByTestId('range-segments')).toBeTruthy();
    expect(within(screen.getByTestId('row-method')).getByText('Zo wordt het berekend').props.numberOfLines).toBeUndefined();
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Text } from 'react-native';

import { createFixtureDays } from '@/data/fixtureSource';
import { useViewRange } from '@/data/ViewRangeProvider';
import { formatShortDay } from '@/lib/format';
import { METRIC_SPECS } from '@/ui/daily/metrics';

import { withAppData } from './support/appData';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  router: {
    push: (href: string) => mockPush(href),
    back: () => mockBack(),
    replace: (href: string) => mockReplace(href),
    setParams: jest.fn(),
    canGoBack: () => true,
  },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

interface ChartProps {
  testID?: string;
  data: ReadonlyArray<number | null>;
  startLabel?: string;
  endLabel?: string;
}
const mockChart = jest.fn<null, [ChartProps]>();

jest.mock('@/ui/LineChart', () => ({
  LineChart: (props: ChartProps) => mockChart(props),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import HomeScreen from '@/app/(tabs)/index';
import DatePickerScreen from '@/app/home/date-picker';
import StressScreen from '@/app/health/stress';
import HealthScreen from '@/app/(tabs)/health';
import VitalScreen from '@/app/health/vital/[vital]';

const days = createFixtureDays(new Date('2026-11-29T12:00:00Z'));
const PAST = '2026-11-27';

function ViewDayProbe() {
  const { day } = useViewRange();
  return <Text testID="view-day">{day}</Text>;
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-11-29T12:00:00') });
  mockParams = {};
  mockPush.mockClear();
  mockBack.mockClear();
  mockReplace.mockClear();
  mockChart.mockClear();
  mockChart.mockReturnValue(null);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('a past day keeps its day', () => {
  it('opens the Vitals and Stress cards on that day', async () => {
    mockParams = { day: PAST };
    await render(withAppData(<HomeScreen />, 'en', { days }));
    await fireEvent.press(screen.getByTestId('card-vitals'));
    expect(mockPush).toHaveBeenLastCalledWith(`/health?day=${PAST}&range=day`);
    await fireEvent.press(screen.getByTestId('card-stress'));
    expect(mockPush).toHaveBeenLastCalledWith(`/health/stress?day=${PAST}`);
  });

  it('opens the cards without a day on today', async () => {
    mockParams = { day: '2026-11-29' };
    await render(withAppData(<HomeScreen />, 'en', { days }));
    await fireEvent.press(screen.getByTestId('card-vitals'));
    expect(mockPush).toHaveBeenLastCalledWith('/health?range=day');
  });

  it('shows the vitals of the day it was opened on', async () => {
    mockParams = { day: PAST };
    await render(withAppData(<HealthScreen />, 'en', { days }));
    expect(screen.getByTestId('range-label')).toHaveTextContent('November 2026');
    await fireEvent.press(screen.getByTestId('range-day'));
    expect(screen.getByTestId('range-label')).toHaveTextContent('Fri 27 Nov');
    const past = days.find((d) => d.day === PAST);
    expect(screen.getByTestId('health-vital-hrv-value')).toHaveTextContent(`${Math.round(past?.hrv.value ?? 0)}`);
    expect(screen.getByTestId('health-vital-hrv-unit')).toHaveTextContent('ms');
    await fireEvent.press(screen.getByTestId('health-vital-hrv'));
    expect(mockPush).toHaveBeenLastCalledWith(`/health/vital/hrv?day=${PAST}`);
  });

  it('shows the stress of the day it was opened on', async () => {
    mockParams = { day: PAST };
    await render(withAppData(<StressScreen />, 'en', { days }));
    expect(screen.getByTestId('stress-day')).toHaveTextContent(formatShortDay(PAST, 'en'));
  });

  it('opens the vital page on the selected night', async () => {
    mockParams = { vital: 'hrv', day: PAST };
    await render(withAppData(<VitalScreen />, 'en', { days }));
    const past = days.find((d) => d.day === PAST);
    const value = past ? METRIC_SPECS.hrv.pick(past).value : null;
    expect(screen.getByTestId('metric-value')).toHaveTextContent(String(Math.round(value ?? 0)), { exact: false });
    expect(screen.getByTestId('metric-hero-name')).toHaveTextContent(`Night of ${formatShortDay(PAST, 'en')}`);
    await fireEvent.press(screen.getByTestId('range-month'));
    const chart = mockChart.mock.calls.map(([props]) => props).find((props) => props.testID === 'vital-range-chart');
    expect(chart?.startLabel).toBe(formatShortDay('2026-11-01', 'en'));
    expect(screen.getByTestId('range-label')).toHaveTextContent('November 2026');
  });

  it('sets the shared view day so other tabs open on it', async () => {
    mockParams = { day: PAST };
    const view = await render(withAppData(<HomeScreen />, 'en', { days }));
    mockParams = {};
    await view.rerender(withAppData(<ViewDayProbe />, 'en', { days }));
    expect(screen.getByTestId('view-day')).toHaveTextContent(PAST);
  });

  it('sets the view day from the picker opened by the range bar and goes back', async () => {
    mockParams = { day: '2026-11-29', mode: 'view' };
    await render(
      withAppData(
        <>
          <DatePickerScreen />
          <ViewDayProbe />
        </>,
        'en',
        { days },
      ),
    );
    await act(async () => fireEvent.press(screen.getByTestId('cal-2026-11-26')));
    expect(mockBack).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByTestId('view-day')).toHaveTextContent('2026-11-26');
  });
});

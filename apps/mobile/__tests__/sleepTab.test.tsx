import type { DayRecord, SleepPeriodRecord } from '@openhoop/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { mainNightSpan } from '@/data/dailyDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import type { HeartRatePoint } from '@/data/types';
import type { Language } from '@/data/types';

import { FIXTURE_NOW, withAppData, type AppDataOverrides } from './support/appData';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();
let mockWindow = { width: 412, height: 915, scale: 2, fontScale: 1 };

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), setParams: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

import SleepScreen from '@/app/(tabs)/sleep';

const fixture = createFixtureDays(FIXTURE_NOW);

function withNap(day: DayRecord): DayRecord {
  const span = mainNightSpan(day);
  const at = (span?.offset ?? day.start) + 6 * 3600;
  const nap: SleepPeriodRecord = { onset: at, offset: at + 1800, asleepS: 1500, inBedS: 1800, nap: true, source: 'manual', editId: 9 };
  const periods = day.sleep.periods.map((p) => (p.nap ? p : { ...p, source: 'edited' as const, bedOnset: p.onset - 600, bedOffset: p.offset + 300 }));
  return { ...day, sleep: { ...day.sleep, periods: [...periods, nap] } };
}

function nightPoints(day: DayRecord): HeartRatePoint[] {
  const onset = mainNightSpan(day)?.onset ?? day.start;
  return Array.from({ length: 30 }, (_, i) => ({ t: onset + i * 600, hr: 50 + (i % 6) }));
}

async function show(overrides: AppDataOverrides = {}, language: Language = 'en'): Promise<void> {
  await render(withAppData(<SleepScreen />, language, overrides));
}

beforeEach(() => {
  mockParams = {};
  mockPush.mockClear();
  mockWindow = { width: 412, height: 915, scale: 2, fontScale: 1 };
});

describe('Sleep tab, Day view', () => {
  const last = fixture[fixture.length - 1];
  if (last === undefined) throw new Error('fixture has no days');
  const days = [...fixture.slice(0, -1), withNap(last)];
  const day = days[days.length - 1];
  if (day === undefined) throw new Error('fixture has no days');
  const onset = mainNightSpan(day)?.onset ?? day.start;
  const epochs = Array.from({ length: 40 }, (_, i) => ({ t: onset + i * 30, stage: (['wake', 'light', 'deep', 'rem'] as const)[i % 4] ?? 'light' }));

  const rows: [string, string][] = [
    ['2 Sleep score', 'ring-sleep-score'],
    ['11 Time asleep', 'slept'],
    ['11 Time asleep, last 7 days', 'chart-week-asleep'],
    ['12 Time in bed', 'sleep-timeline-in-bed-0'],
    ['13 Bed and wake times', 'night-span'],
    ['13 In bed → asleep → woke → out of bed', 'night-milestones'],
    ['14 Sleep stages', 'hypnogram'],
    ['14 Time in each stage', 'time-in-stage-deep'],
    ['14 Awake share of time in bed', 'time-in-stage-wake-share'],
    ['15 Restorative sleep', 'kpi-restorative'],
    ['16 Sleep efficiency', 'contrib-efficiency'],
    ['17 Latency', 'kpi-latency'],
    ['18 Disturbances', 'kpi-disturbances'],
    ['19 Score contributors', 'card-contributors'],
    ['20 Sleep need', 'need-total'],
    ['20 Sleep need breakdown', 'need-bar'],
    ['21 Sleep debt', 'need-debt'],
    ['23 Consistency', 'contrib-consistency'],
    ['24 Sleep regularity', 'card-regularity'],
    ['25 Heart rate through the night', 'chart-sleep-hr'],
    ['26 Heart-rate dip', 'hr-stat-dip-name'],
    ['28 Your night timeline', 'sleep-timeline'],
    ['29 Planned bedtime and wake', 'planner-bed'],
    ['30 Haptic alarm', 'planner-alarm-line'],
    ['33 Edited badge', 'night-edited'],
    ['33 Edit sleep', 'link-edit-sleep'],
    ['34 HRV', 'vital-hrv'],
    ['36 Resting heart rate', 'vital-rhr'],
    ['37 Respiratory rate', 'kpi-resp'],
    ['38 Blood oxygen', 'vital-spo2'],
    ['39 Skin temperature', 'vital-skin-temp'],
  ];

  it.each(rows)('shows row %s', async (_row, testID) => {
    await show({ days, heartRateBetween: async () => nightPoints(day), sleepStagesBetween: async () => epochs });
    await waitFor(() => expect(screen.getByTestId('hr-min')).toBeTruthy());
    expect(screen.getByTestId(testID)).toBeTruthy();
  });

  it('keeps the cards in the order of the approved board', async () => {
    await show({ days, heartRateBetween: async () => nightPoints(day) });
    const order = ['card-contributors', 'card-timeline', 'card-stages', 'card-time-in-stage', 'night-kpis', 'card-hr', 'link-need', 'card-regularity', 'card-night-vitals', 'card-planner', 'card-edit-sleep', 'sleep-coach', 'sleep-level'];
    const ids: string[] = [];
    const walk = (node: ReturnType<typeof screen.getByTestId>): void => {
      const id = node.props.testID;
      if (typeof id === 'string' && order.includes(id) && !ids.includes(id)) ids.push(id);
      for (const child of node.children) if (typeof child !== 'string') walk(child);
    };
    walk(screen.getByTestId('sleep'));
    expect(ids).toEqual(order);
  });

  it('draws the nap in the night timeline (row 27)', async () => {
    await show({ days });
    await fireEvent(screen.getByTestId('sleep-timeline'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 60 } } });
    expect(screen.getByTestId('sleep-timeline-asleep-1')).toBeTruthy();
    expect(within(screen.getByTestId('card-timeline')).getByText('Nap')).toBeTruthy();
  });

  it('shows the skin temperature change from baseline in the skin temperature row (row 40)', async () => {
    await show({ days });
    expect(within(screen.getByTestId('vital-skin-temp')).getByText(/from baseline/)).toBeTruthy();
  });

  it('opens the vital pages for the viewed day', async () => {
    const past = days[days.length - 3];
    if (past === undefined) throw new Error('fixture too short');
    mockParams = { day: past.day };
    await show({ days });
    await fireEvent.press(screen.getByTestId('vital-hrv'));
    expect(mockPush).toHaveBeenCalledWith(`/recovery/metric/hrv?day=${past.day}`);
    await fireEvent.press(screen.getByTestId('link-edit-sleep'));
    expect(mockPush).toHaveBeenCalledWith(`/sleep/edit?day=${past.day}`);
  });

  it('opens Tonight and sets the alarm through the alarm section', async () => {
    await show({ days });
    await fireEvent.press(screen.getByTestId('planner-open'));
    expect(mockPush).toHaveBeenCalledWith('/sleep/tonight');
    await fireEvent.press(screen.getByTestId('planner-set-alarm'));
    expect(String(mockPush.mock.calls[1]?.[0])).toMatch(/^\/sleep\/tonight\?section=alarm&minutes=\d+$/);
  });

  it('renders in Dutch at 360 dp and font scale 1.3', async () => {
    mockWindow = { width: 360, height: 780, scale: 3, fontScale: 1.3 };
    await show({ days, heartRateBetween: async () => nightPoints(day) }, 'nl');
    await waitFor(() => expect(screen.getByTestId('hr-min')).toBeTruthy());
    expect(within(screen.getByTestId('night-milestones')).getByText('→ Uit bed')).toBeTruthy();
    expect(within(screen.getByTestId('card-night-vitals')).getByText('Nachtwaarden')).toBeTruthy();
    expect(screen.getByText('Laagste')).toBeTruthy();
  });
});

describe('Sleep tab, Week view', () => {
  it('shows the trends charts for the range', async () => {
    mockParams = { range: 'week' };
    await show();
    await waitFor(() => expect(screen.getByTestId('sleep-trends')).toBeTruthy());
    expect(screen.getByTestId('chart-score')).toBeTruthy();
    expect(screen.getByTestId('trend-stats')).toBeTruthy();
    expect(screen.getByTestId('card-bed-wake')).toBeTruthy();
    expect(screen.getByTestId('chart-asleep')).toBeTruthy();
    expect(screen.getByTestId('card-stages-trend')).toBeTruthy();
    expect(screen.getByTestId('chart-consistency')).toBeTruthy();
    expect(screen.getByTestId('chart-debt')).toBeTruthy();
    expect(screen.queryByTestId('card-contributors')).toBeNull();
  });

  it('switches between Day and Month from the range bar', async () => {
    await show();
    expect(screen.getByTestId('card-contributors')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('range-month'));
    expect(screen.getByTestId('sleep-trends')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('range-day'));
    expect(screen.getByTestId('ring-sleep-score')).toBeTruthy();
  });
});

describe('Sleep tab without data', () => {
  it('gives a reason and keeps Tonight and Edit sleep with no days at all', async () => {
    await show({ days: [] });
    expect(screen.getByTestId('sleep-day-none')).toBeTruthy();
    expect(screen.getByTestId('planner-none')).toBeTruthy();
    expect(screen.getByTestId('link-edit-sleep')).toBeTruthy();
    expect(screen.getByTestId('range-bar')).toBeTruthy();
  });

  it('gives a reason in the Week view with no days', async () => {
    mockParams = { range: 'week' };
    await show({ days: [] });
    expect(screen.getByTestId('sleep-range-none')).toBeTruthy();
  });

  it('shows every card with a value or its reason on the first night', async () => {
    const first = fixture[fixture.length - 1];
    if (first === undefined) throw new Error('fixture has no days');
    await show({ days: [first], heartRateBetween: async () => [], sleepStagesBetween: async () => [] });
    await waitFor(() => expect(screen.getByTestId('hr-none')).toBeTruthy());
    for (const id of ['ring-sleep-score', 'card-contributors', 'card-timeline', 'card-stages', 'card-time-in-stage', 'night-kpis', 'link-need', 'card-regularity', 'card-night-vitals', 'card-planner', 'link-edit-sleep']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    expect(screen.getByTestId('regularity-needs')).toBeTruthy();
    expect(screen.queryByTestId('hr-stage-strip')).toBeNull();
  });

  it('gives a reason on a day without a night', async () => {
    const last = fixture[fixture.length - 1];
    if (last === undefined) throw new Error('fixture has no days');
    const empty: DayRecord = { ...last, sleep: { ...last.sleep, periods: [], asleepS: null, inBedS: null } };
    await show({ days: [...fixture.slice(0, -1), empty] });
    expect(screen.getByTestId('timeline-none')).toBeTruthy();
    expect(screen.getByTestId('hr-none')).toBeTruthy();
    expect(screen.getByTestId('slept')).toBeTruthy();
  });

  it('gives a reason for a recorded gap between two days', async () => {
    const gapDays = [...fixture.slice(0, -3), ...fixture.slice(-2)];
    const missing = fixture[fixture.length - 3];
    if (missing === undefined) throw new Error('fixture too short');
    mockParams = { day: missing.day };
    await show({ days: gapDays });
    expect(screen.getByTestId('sleep-day-none')).toHaveTextContent(/No night recorded/);
  });
});

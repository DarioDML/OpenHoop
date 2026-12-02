import type { DayRecord } from '@openhoop/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';

import { formatWeekday } from '@/data/activityDerived';
import { addDays, weekStart } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';
import { defaultUserData } from '@/data/userData';
import { formatNumber } from '@/lib/format';

import { FIXTURE_NOW, withAppData, type AppDataOverrides } from './support/appData';

let mockParams: Record<string, string | undefined> = {};
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), setParams: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import HomeScreen from '@/app/(tabs)/index';
import SleepScreen from '@/app/(tabs)/sleep';
import TrainingScreen from '@/app/(tabs)/training';
import ReadinessScreen from '@/app/readiness/index';

const days = createFixtureDays(FIXTURE_NOW);
const last = days.length - 1;
const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);

function at(index: number): DayRecord {
  const day = days[index];
  if (day === undefined) throw new Error('fixture too short');
  return day;
}

function withDayAt(index: number, patch: Partial<DayRecord>): DayRecord[] {
  return days.map((d, i) => (i === index ? { ...d, ...patch } : d));
}

const withLast = (patch: Partial<DayRecord>): DayRecord[] => withDayAt(last, patch);

const known = (value: number) => ({ value, reason: null, coverage: 1, algo: 'x' });
const missing = (reason: string) => ({ value: null, reason, coverage: null, algo: 'x' });

const show = (node: ReactElement, overrides: AppDataOverrides = {}, nowS = NOW_S) => render(withAppData(node, 'en', overrides, nowS));

beforeEach(() => {
  mockPush.mockClear();
  mockParams = {};
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('hero rings', () => {
  it('the Sleep ring opens the Sleep score sheet, with no range the page does not show', async () => {
    await show(<SleepScreen />, { days: withLast({ sleep: { ...at(last).sleep, score: known(80) } }) });
    await fireEvent.press(screen.getByTestId('ring-sleep-score-open'));
    expect(screen.getByTestId('detail-value')).toHaveTextContent('80');
    expect(screen.getByTestId('detail-last7-mark-6')).toBeTruthy();
    expect(screen.queryByTestId('detail-typical')).toBeNull();
  });

  it('the Sleep ring without a score opens the why sheet', async () => {
    await show(<SleepScreen />, { days: withLast({ sleep: { ...at(last).sleep, score: missing('needs-history') } }) });
    await fireEvent.press(screen.getByTestId('ring-sleep-score-why'));
    expect(screen.getByTestId('why-sheet')).toBeTruthy();
  });

  it('the Readiness ring opens the Readiness sheet', async () => {
    await show(<ReadinessScreen />, { days: withLast({ readiness: known(70), readinessCalibrating: false }) });
    await fireEvent.press(screen.getByTestId('ring-readiness-detail-open'));
    expect(screen.getByTestId('detail-value')).toHaveTextContent('70');
  });

  it('the Training ring opens the Load sheet', async () => {
    await show(<TrainingScreen />, { days: withLast({ load: known(10.5) }) });
    await fireEvent.press(screen.getByTestId('ring-load-detail-open'));
    expect(screen.getByTestId('detail-value')).toHaveTextContent('50');
  });

  it('the Training ring judges a live Load, not the stored one', async () => {
    await show(<TrainingScreen />, { days: withLast({ load: known(8) }), live: { active: true, heartRate: 120, lastRrMs: null, updatedAt: null, dayLoad: 21 } });
    await fireEvent.press(screen.getByTestId('ring-load-detail-open'));
    expect(screen.getByTestId('detail-value')).toHaveTextContent('100');
    expect(screen.getByTestId('detail-typical')).toHaveTextContent(/above/);
    expect(screen.getByTestId('detail-last7-chart').props.accessibilityLabel).toMatch(/ 100$/);
  });
});

describe('Load range and target', () => {
  const load = known(10);

  it('says the target is adjusted when readiness moves it', async () => {
    await show(<TrainingScreen />, { days: withLast({ load, readiness: known(90), readinessCalibrating: false }) });
    await fireEvent.press(screen.getByTestId('ring-load-detail-open'));
    expect(screen.getByTestId('detail-target-note')).toHaveTextContent("Today's target is this range adjusted for your readiness");
  });

  it('says nothing when the target is the range itself', async () => {
    await show(<TrainingScreen />, { days: withLast({ load, readiness: missing('needs-history'), readinessCalibrating: false }) });
    await fireEvent.press(screen.getByTestId('ring-load-detail-open'));
    expect(screen.getByTestId('detail-typical')).toBeTruthy();
    expect(screen.queryByTestId('detail-target-note')).toBeNull();
  });

  it('calls the latest day that day everywhere once midnight has passed', async () => {
    await show(<TrainingScreen />, { days: withLast({ load, readiness: known(90), readinessCalibrating: false }) }, at(last).start + 36 * 3600);
    await fireEvent.press(screen.getByTestId('ring-load-detail-open'));
    expect(screen.getByTestId('detail-label')).toHaveTextContent('That day');
    expect(screen.getByTestId('detail-target-note')).toHaveTextContent("That day's target was this range adjusted for your readiness");
  });

  it('calls it today in both places during the day', async () => {
    await show(<TrainingScreen />, { days: withLast({ load, readiness: known(90), readinessCalibrating: false }) }, at(last).start + 12 * 3600);
    await fireEvent.press(screen.getByTestId('ring-load-detail-open'));
    expect(screen.getByTestId('detail-label')).toHaveTextContent('Today');
    expect(screen.getByTestId('detail-target-note')).toHaveTextContent("Today's target is this range adjusted for your readiness");
  });

  it('does not say today on a past day', async () => {
    mockParams = { day: at(last - 2).day };
    await show(<TrainingScreen />, { days: withDayAt(last - 2, { load, readiness: known(90), readinessCalibrating: false }) });
    await fireEvent.press(screen.getByTestId('ring-load-detail-open'));
    expect(screen.getByTestId('detail-target-note')).toHaveTextContent("That day's target was this range adjusted for your readiness");
  });
});

describe('Sleep range tiles', () => {
  it.each([
    ['en', 'This chart covers the last 7 days of this window.'],
    ['nl', 'Deze grafiek toont de laatste 7 dagen van deze periode.'],
  ] as const)('restorative sleep over a month draws no band over other nights (%s)', async (language, note) => {
    mockParams = { range: 'month' };
    await render(withAppData(<SleepScreen />, language, {}, NOW_S));
    await fireEvent.press(screen.getByTestId('stat-restorative'));
    expect(screen.queryByTestId('detail-last7-band')).toBeNull();
    expect(screen.getByTestId('detail-last7-caption')).not.toHaveTextContent(/Shaded|Gearceerd/);
    expect(screen.getByTestId('detail-last7-window')).toHaveTextContent(note);
  });

  it('keeps the band when the week is exactly those 7 nights', async () => {
    mockParams = { range: 'week', day: addDays(weekStart(at(last).day), -1) };
    await show(<SleepScreen />);
    await fireEvent.press(screen.getByTestId('stat-restorative'));
    expect(screen.getByTestId('detail-last7-band')).toBeTruthy();
    expect(screen.queryByTestId('detail-last7-window')).toBeNull();
  });

  it('says nothing about the window on the debt tile, which is the latest night', async () => {
    mockParams = { range: 'month' };
    await show(<SleepScreen />);
    await fireEvent.press(screen.getByTestId('stat-debt'));
    expect(screen.queryByTestId('detail-last7-window')).toBeNull();
  });
});

describe('Training range tiles', () => {
  beforeEach(() => {
    mockParams = { range: 'month' };
  });

  it('average, on target and total open the sheet of the window, named for what they show', async () => {
    await show(<TrainingScreen />);
    for (const [id, label] of [
      ['trend-avg', 'Avg load'],
      ['trend-ontarget', 'On target'],
      ['trend-total', 'Total'],
    ] as const) {
      await fireEvent.press(screen.getByTestId(id));
      expect(screen.getByTestId('detail-label')).toHaveTextContent(new RegExp(label, 'i'));
      expect(screen.queryByTestId('detail-typical')).toBeNull();
      expect(screen.queryByTestId('detail-last7-band')).toBeNull();
      if (id !== 'trend-ontarget') {
        expect(screen.getByTestId('detail-last7-caption')).not.toHaveTextContent(/Shaded/);
        expect(screen.getByTestId('detail-last7-window')).toHaveTextContent('This chart covers the last 7 days of this window.');
      }
      await fireEvent.press(screen.getByTestId('about-sheet-close'));
    }
  });

  it('says it in Dutch too', async () => {
    await render(withAppData(<TrainingScreen />, 'nl'));
    await fireEvent.press(screen.getByTestId('trend-total'));
    expect(screen.getByTestId('detail-last7-window')).toHaveTextContent('Deze grafiek toont de laatste 7 dagen van deze periode.');
  });

  it('keeps the band for the days inside it when the tile covers exactly those 7 days', async () => {
    mockParams = { range: 'week', day: addDays(weekStart(at(last).day), -1) };
    await show(<TrainingScreen />);
    await fireEvent.press(screen.getByTestId('trend-avg'));
    expect(screen.getByTestId('detail-last7-caption')).toHaveTextContent(/Shaded = your typical range/);
    expect(screen.queryByTestId('detail-last7-window')).toBeNull();
  });

  it('highest opens the sheet of the day it happened', async () => {
    const { day } = at(last - 3);
    await show(<TrainingScreen />, { days: withDayAt(last - 3, { load: known(21) }) });
    await fireEvent.press(screen.getByTestId('trend-peak'));
    expect(screen.getByTestId('detail-value')).toHaveTextContent('100');
    expect(screen.getByTestId('detail-last7-chart').props.accessibilityLabel).toMatch(new RegExp(`${formatWeekday(day, 'en')} 100$`));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenCalledWith(`/training?range=week&day=${day}`);
  });

  it('an empty average opens the why sheet', async () => {
    await show(<TrainingScreen />, { days: days.map((d) => ({ ...d, load: missing('low-coverage'), loadSoFar: null })) });
    await fireEvent.press(screen.getByTestId('trend-avg'));
    expect(screen.getByTestId('why-sheet')).toBeTruthy();
  });
});

describe('Sleep page', () => {
  const noStages = { algo: 'x', reason: 'missing-signal', coverage: null, totals: null };

  it('the need number opens the sheet while its card keeps the link', async () => {
    await show(<SleepScreen />);
    await fireEvent.press(screen.getByTestId('need-total-open'));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenLastCalledWith('/sleep/need');
    await fireEvent.press(screen.getByTestId('link-need'));
    expect(mockPush).toHaveBeenCalledTimes(2);
  });

  it('a missing need opens the why sheet with the link to its page', async () => {
    await show(<SleepScreen />, { days: withLast({ sleep: { ...at(last).sleep, need: missing('needs-history') } }) });
    await fireEvent.press(screen.getByTestId('need-total-why'));
    await fireEvent.press(screen.getByTestId('why-open'));
    expect(mockPush).toHaveBeenCalledWith('/sleep/need');
  });

  it('an empty latency tile keeps a page link in its why sheet', async () => {
    await show(<SleepScreen />, { days: withLast({ sleep: { ...at(last).sleep, periods: [], stages: noStages } }) });
    await fireEvent.press(screen.getByTestId('kpi-latency'));
    expect(within(screen.getByTestId('why-open')).getByText('Sleep · Week')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('why-open'));
    expect(mockPush).toHaveBeenCalledWith('/sleep?range=week');
  });

  it('empty stage times open the why sheet with a page link', async () => {
    await show(<SleepScreen />, { days: withLast({ sleep: { ...at(last).sleep, stages: noStages } }) });
    await fireEvent.press(screen.getByTestId('time-in-stage-why'));
    await fireEvent.press(screen.getByTestId('why-open'));
    expect(mockPush).toHaveBeenCalledWith('/sleep?range=week');
  });

  it('shows the value and the last 7 of a past day opened with ?day=', async () => {
    const past = at(last - 5);
    mockParams = { day: past.day };
    await show(<SleepScreen />);
    await fireEvent.press(screen.getByTestId('vital-hrv'));
    const value = formatNumber(past.hrv.value ?? 0, 0, 'en');
    expect(screen.getByTestId('detail-value')).toHaveTextContent(value);
    expect(within(screen.getByTestId('about-shown')).getByText('ms')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('detail-last7-chart').props.accessibilityLabel).toMatch(new RegExp(`${formatWeekday(past.day, 'en')} ${value}$`)));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenCalledWith(`/health/vital/hrv?day=${past.day}`);
  });
});

describe('Today', () => {
  it('links the calories tile sheet to the calories page', async () => {
    await show(<HomeScreen />, { userData: { ...defaultUserData(), onboardingDone: true, dashboardTiles: ['calories'] } });
    await fireEvent.press(screen.getByTestId('tile-calories'));
    await fireEvent.press(screen.getByTestId('why-open'));
    expect(mockPush).toHaveBeenCalledWith('/training/calories');
  });
});

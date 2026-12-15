import type { DayRecord, SleepPeriodRecord } from '@openhoop/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { formatHm, mainNightSpan } from '@/data/dailyDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import type { HeartRatePoint } from '@/data/types';
import type { Language } from '@/data/types';
import { translate, type TranslationKey, type TranslationParams } from '@/i18n';
import { formatClock, formatDuration } from '@/lib/format';

import { FIXTURE_NOW, withAppData, type AppDataOverrides } from './support/appData';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();
const mockSetParams = jest.fn();
let mockWindow = { width: 412, height: 915, scale: 2, fontScale: 1 };

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), setParams: (params: unknown) => mockSetParams(params), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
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
  mockSetParams.mockClear();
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
    ['15 Deep and REM sleep', 'kpi-restorative'],
    ['16 Sleep efficiency', 'contrib-efficiency'],
    ['17 Time to fall asleep', 'kpi-latency'],
    ['18 Times awake', 'kpi-disturbances'],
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
    const order = ['card-planner', 'card-contributors', 'card-timeline', 'card-stages', 'card-time-in-stage', 'night-kpis', 'card-hr', 'link-need', 'card-regularity', 'card-night-vitals', 'card-edit-sleep', 'sleep-coach', 'sleep-level'];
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

  it('shows the skin temperature change as its own night vitals row (row 40)', async () => {
    await show({ days });
    expect(screen.getByTestId('vital-skin-temp-change')).toHaveTextContent(/Skin temp change.*°C/);
  });

  it('opens the vital pages for the viewed day', async () => {
    const past = days[days.length - 3];
    if (past === undefined) throw new Error('fixture too short');
    mockParams = { day: past.day };
    await show({ days });
    await fireEvent.press(screen.getByTestId('vital-hrv'));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenCalledWith(`/health/vital/hrv?day=${past.day}`);
    await fireEvent.press(screen.getByTestId('link-edit-sleep'));
    expect(mockPush).toHaveBeenCalledWith(`/sleep/edit?day=${past.day}`);
  });

  it('opens Tonight and sets the alarm through the alarm section', async () => {
    await show({ days });
    await fireEvent.press(screen.getByTestId('planner-open'));
    expect(mockPush).toHaveBeenCalledWith('/sleep/tonight');
    await fireEvent.press(screen.getByTestId('planner-set-alarm'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/sleep/tonight', params: { section: 'alarm', minutes: expect.stringMatching(/^\d+$/) } });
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

const en = (key: TranslationKey, params?: TranslationParams): string => translate('en', key, params);
const IMPERIAL = { language: 'en' as const, dataSource: 'demo' as const, ownerSince: null, units: 'imperial' as const };

describe('Sleep tab, review fixes', () => {
  const last = fixture[fixture.length - 1];
  if (last === undefined) throw new Error('fixture has no days');

  it('shows time in bed on a night without separate bed times', async () => {
    const plain: DayRecord = { ...last, sleep: { ...last.sleep, inBedS: 7 * 3600 + 58 * 60, periods: last.sleep.periods.map((p) => ({ ...p, bedOnset: undefined, bedOffset: undefined })) } };
    await show({ days: [...fixture.slice(0, -1), plain] });
    expect(screen.queryByTestId('sleep-timeline-in-bed-0')).toBeNull();
    expect(screen.getByTestId('night-in-bed')).toHaveTextContent(formatDuration(en, 7 * 3600 + 58 * 60), { exact: false });
    expect(screen.getByTestId('night-in-bed').props.accessibilityLabel).toContain(formatDuration(en, 7 * 3600 + 58 * 60));
  });

  it('explains a missing time in bed', async () => {
    const none: DayRecord = { ...last, sleep: { ...last.sleep, inBedS: null } };
    await show({ days: [...fixture.slice(0, -1), none] });
    expect(screen.getByTestId('night-in-bed-why')).toBeTruthy();
  });

  it('shows the four clock times of the night', async () => {
    const main = last.sleep.periods.find((p) => !p.nap);
    if (main === undefined) throw new Error('fixture night missing');
    const timed: DayRecord = { ...last, sleep: { ...last.sleep, periods: last.sleep.periods.map((p) => (p === main ? { ...p, bedOnset: p.onset - 540, bedOffset: p.offset + 780 } : p)) } };
    await show({ days: [...fixture.slice(0, -1), timed] });
    const tz = last.tzOffsetS;
    expect(screen.getByTestId('milestone-in-bed')).toHaveTextContent(formatClock(main.onset - 540, tz), { exact: false });
    expect(screen.getByTestId('milestone-asleep')).toHaveTextContent(formatClock(main.onset, tz), { exact: false });
    expect(screen.getByTestId('milestone-woke')).toHaveTextContent(formatClock(main.offset, tz), { exact: false });
    expect(screen.getByTestId('milestone-out-of-bed')).toHaveTextContent(formatClock(main.offset + 780, tz), { exact: false });
  });

  it('shows skin temperature and its usual in °F with imperial units', async () => {
    await show({ settings: IMPERIAL });
    expect(screen.getByTestId('vital-skin-temp')).toHaveTextContent(/°F/);
    const text = String(screen.getByTestId('vital-skin-temp-line').props.children);
    expect(text).toMatch(/usual/i);
    const usualPart = text.split(/usual/i).pop() ?? '';
    const numbers = usualPart.match(/\d+(?:[.,]\d+)?/g) ?? [];
    expect(numbers.length).toBeGreaterThan(0);
    for (const n of numbers) expect(Number(n.replace(',', '.'))).toBeGreaterThan(80);
  });

  it('applies the same ?range= link again after the user moved the range', async () => {
    mockParams = { range: 'week' };
    const view = await render(withAppData(<SleepScreen />));
    expect(screen.getByTestId('sleep-trends')).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ range: undefined });
    mockParams = {};
    await view.rerender(withAppData(<SleepScreen />));
    await fireEvent.press(screen.getByTestId('range-day'));
    expect(screen.getByTestId('card-contributors')).toBeTruthy();
    mockParams = { range: 'week' };
    await view.rerender(withAppData(<SleepScreen />));
    expect(screen.getByTestId('sleep-trends')).toBeTruthy();
  });

  it('gives respiratory rate its usual and opens its page for the viewed day', async () => {
    const past = fixture[fixture.length - 3];
    if (past === undefined) throw new Error('fixture too short');
    mockParams = { day: past.day };
    await show();
    expect(screen.getByTestId('kpi-resp')).toHaveTextContent(/Usual|Your usual/);
    await fireEvent.press(screen.getByTestId('kpi-resp'));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenCalledWith(`/health/vital/respiratory-rate?day=${past.day}`);
  });

  it('opens the why sheet for a missing skin temperature change', async () => {
    const none: DayRecord = { ...last, skinTempDeviationC: { value: null, reason: 'needs-history', coverage: null, algo: 'x' } };
    await show({ days: [...fixture.slice(0, -1), none] });
    await fireEvent.press(screen.getByTestId('vital-skin-temp-change-why'));
    expect(screen.getByTestId('why-sheet')).toBeTruthy();
  });

  it('adds time in bed to the time in stage card', async () => {
    const totals = { wake: 34 * 60, light: 242 * 60, deep: 88 * 60, rem: 94 * 60 };
    const staged: DayRecord = { ...last, sleep: { ...last.sleep, stages: { algo: 'x', reason: null, coverage: 0.9, totals } } };
    await show({ days: [...fixture.slice(0, -1), staged] });
    expect(screen.getByTestId('card-time-in-stage-in-bed')).toHaveTextContent(formatHm(staged.sleep.inBedS ?? 0), { exact: false });
  });

  it('shows one time in bed on the whole Day view, even when bed time is longer than the staged time', async () => {
    const totals = { wake: 34 * 60, light: 242 * 60, deep: 88 * 60, rem: 94 * 60 };
    const inBedS = 9 * 3600;
    const staged: DayRecord = { ...last, sleep: { ...last.sleep, inBedS, stages: { algo: 'x', reason: null, coverage: 0.9, totals } } };
    await show({ days: [...fixture.slice(0, -1), staged] });
    expect(screen.getByTestId('card-time-in-stage-in-bed')).toHaveTextContent(formatHm(inBedS), { exact: false });
  });

  it('keeps the level off the screen but in what screen readers say', async () => {
    await show();
    expect(within(screen.getByTestId('card-contributors')).queryByText(/^[ABCD]$/)).toBeNull();
    expect(within(screen.getByTestId('card-night-vitals')).queryByText(/^[ABCD]$/)).toBeNull();
    expect(screen.getByTestId('contrib-hours').props.accessibilityLabel).toContain('Worked out');
    expect(screen.getByTestId('contrib-consistency').props.accessibilityLabel).toContain('Estimated');
    for (const id of ['vital-hrv', 'vital-rhr', 'vital-spo2', 'vital-skin-temp', 'vital-skin-temp-change']) {
      expect(screen.getByTestId(id).props.accessibilityLabel).toMatch(/Measured|Worked out|Estimated/);
    }
  });

  it('loads the night heart rate and stages once', async () => {
    const heartRateBetween = jest.fn(async () => []);
    const sleepStagesBetween = jest.fn(async () => []);
    await show({ heartRateBetween, sleepStagesBetween });
    await waitFor(() => expect(screen.getByTestId('hr-none')).toBeTruthy());
    expect(heartRateBetween).toHaveBeenCalledTimes(1);
    expect(sleepStagesBetween.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('points to the stepper when this week has fewer nights than the last', async () => {
    mockParams = { range: 'week' };
    await show();
    expect(screen.getByTestId('sleep-range-few')).toHaveTextContent(/‹/);
  });

  it('shows the Week view with one day only', async () => {
    mockParams = { range: 'week' };
    await show({ days: [last] });
    expect(screen.getByTestId('sleep-trends')).toBeTruthy();
    expect(screen.getByTestId('chart-score')).toBeTruthy();
    expect(screen.getByTestId('sleep-range-few')).toBeTruthy();
  });
});

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { DayRecord } from '@openhoop/core';
import type { ReactNode } from 'react';
import { BackHandler } from 'react-native';

import { NO_FEELING_LOGS } from '@/data/feelingFirst';
import { createFixtureDays, createFixtureSettings } from '@/data/fixtureSource';
import { addDays } from '@/data/derived';
import {
  formatLongDay,
  formatMinutes,
  isDayString,
  monthGrid,
  planBedtime,
  readinessImpacts,
  shiftMonth,
  singleParam,
  sleepEfficiency,
  typicalAwakeInBedS,
  vitalsSummary,
  weekProgress,
} from '@/data/dailyDerived';
import { defaultHealthConnectState } from '@/data/healthConnectState';
import { formatLoad } from '@/lib/loadDisplay';
import { defaultPlan } from '@/data/weeklyPlan';
import { DEFAULT_ALARM_PLAN } from '@/data/alarm';
import { moveItem, reorderTarget, shiftFor } from '@/lib/reorder';
import { briefLines, loggedRecently, morningPlan, tonightBedtime, worstBehaviour } from '@/ui/daily/briefText';
import { translate } from '@/i18n';
import { eveningSummary, journalRows, loadReview, screensOffMinutes, stepsReview } from '@/data/eveningReview';
import { parseUserData, serializeUserData } from '@/data/userData';

import { FIXTURE_NOW, withAppData } from './support/appData';
import { expectLoadOnDisplayScale, expectNoRawLoadScale, textOf, treeText } from './support/loadScale';
import { LAST_NIGHT_HM, TONIGHT_HM, tonightDays } from './support/tonightDays';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;

jest.mock('expo-router', () => ({
  router: { push: (href: string) => mockPush(href), setParams: jest.fn(), back: jest.fn(), replace: (href: string) => mockReplace(href), canGoBack: () => mockCanGoBack },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import ActionCenterScreen from '@/app/action-center';
import HomeScreen from '@/app/(tabs)/index';
import CustomizeScreen from '@/app/home/customize';
import DatePickerScreen from '@/app/home/date-picker';
import { EveningReview } from '@/ui/daily/EveningReview';
import { MorningBrief } from '@/ui/daily/MorningBrief';
import YouScreen from '@/app/you/index';
import { latestShareHref } from '@/ui/daily/shareTarget';
import NotificationsScreen from '@/app/notifications';
import WidgetsScreen from '@/app/home/widgets';
import ReadinessScreen from '@/app/readiness/index';
import JournalScreen from '@/app/journal/index';
import VitalScreen from '@/app/health/vital/[vital]';
import SleepScreen from '@/app/(tabs)/sleep';
import { AlarmSection } from '@/ui/sleep/tonight/AlarmSection';
import { PlannerSection } from '@/ui/sleep/tonight/PlannerSection';
import { defaultUserData } from '@/data/userData';

const days = createFixtureDays(FIXTURE_NOW);
const last = days[days.length - 1];
const previous = days[days.length - 2];

beforeEach(() => {
  mockParams = {};
  mockPush.mockClear();
  mockReplace.mockClear();
});

describe('dailyDerived', () => {
  it('validates day strings and params', () => {
    expect(isDayString('2026-11-25')).toBe(true);
    expect(isDayString('2026-02-30')).toBe(false);
    expect(isDayString('nope')).toBe(false);
    expect(isDayString(null)).toBe(false);
    expect(singleParam(['a', 'b'])).toBe('a');
    expect(singleParam('x'.repeat(100))).toBeNull();
  });

  it('builds Monday-first month grids and shifts months', () => {
    const weeks = monthGrid(2026, 11);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0]?.[6]?.day).toBe('2026-11-01');
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
  });

  it('counts lying awake after waking as time in bed but not as sleep or as time to plan before sleeping', () => {
    const base = last;
    if (base === undefined) throw new Error('no fixture day');
    const onset = base.start;
    const asleepS = 8 * 3600 + 51 * 60;
    const inBedS = 10 * 3600 + 20 * 60;
    const lieIn = {
      ...base,
      sleep: {
        ...base.sleep,
        periods: [{ onset, offset: onset + asleepS - 1, asleepS, inBedS, nap: false, source: 'detected' as const, editId: null }],
        asleepS,
        inBedS,
        stages: { algo: 'x', reason: null, coverage: 1, totals: { wake: 0, light: asleepS / 2, deep: asleepS / 4, rem: asleepS / 4 } },
      },
    };
    expect(sleepEfficiency(lieIn)).toBe(86);
    expect(typicalAwakeInBedS([lieIn], 0)).toBe(0);
  });

  it('plans a bedtime from need, typical wake and time awake in bed', () => {
    const plan = planBedtime(days, days.length - 1, 8 * 3600);
    expect(plan).not.toBeNull();
    if (plan) {
      const slept = (((plan.wakeMinutes - plan.bedMinutes) % 1440) + 1440) % 1440;
      expect(Math.abs(slept - (480 + plan.awakeInBedS / 60))).toBeLessThanOrEqual(1);
    }
    expect(formatMinutes(-30)).toBe('23:30');
  });

  it('summarises vitals and weeks from real days only', () => {
    const summary = vitalsSummary(days, days.length - 1);
    expect(summary.inRange).toBeLessThanOrEqual(summary.measured);
    const week = weekProgress(days, last?.day ?? '');
    expect(week.loadDots).toHaveLength(7);
    expect(week.recorded).toBeGreaterThan(0);
  });

  it('keeps goal alerts off for people who saved notification settings before they existed', () => {
    expect(parseUserData(null).notifications.goals).toBe(true);
    expect(parseUserData(serializeUserData(defaultUserData())).notifications.goals).toBe(true);
    const older = parseUserData(JSON.stringify({ notifications: { enabled: true, morningDigest: true, syncProblems: true, quietStart: '22:00', quietEnd: '07:00' } }));
    expect(older.notifications.goals).toBe(false);
    expect(parseUserData(JSON.stringify({ notifications: { enabled: true, goals: true } })).notifications.goals).toBe(true);
  });

  it('works out where a dragged row lands and moves it there', () => {
    const heights = [56, 56, 56, 56];
    expect(reorderTarget(heights, 0, 20)).toBe(0);
    expect(reorderTarget(heights, 0, 30)).toBe(1);
    expect(reorderTarget(heights, 0, 130)).toBe(2);
    expect(reorderTarget(heights, 0, 900)).toBe(3);
    expect(reorderTarget(heights, 3, -60)).toBe(2);
    expect(reorderTarget(heights, 3, -90)).toBe(1);
    expect(reorderTarget(heights, 3, -900)).toBe(0);
    expect(reorderTarget([56, 90, 56], 0, 50)).toBe(1);
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
    expect(shiftFor(1, 0, 2, 56)).toBe(-56);
    expect(shiftFor(3, 0, 2, 56)).toBe(0);
    expect(shiftFor(1, 3, 1, 56)).toBe(56);
    expect(shiftFor(0, 0, 2, 56)).toBe(0);
  });

  it('reviews the evening from load, steps and today’s journal answers', () => {
    const index = days.length - 1;
    const load = loadReview(days, index, NO_FEELING_LOGS);
    expect(load?.value).toBe(last?.load.value);
    if (load !== null && load.low !== null && load.high !== null) {
      const expected = load.value < load.low ? 'below' : load.value > load.high ? 'above' : 'onTarget';
      expect(load.mark).toBe(expected);
    }
    expect(stepsReview(9_214, 8_000)).toEqual({ steps: 9_214, goal: 8_000, met: true });
    expect(stepsReview(5_000, null)?.met).toBe(false);
    expect(stepsReview(null, 8_000)).toBeNull();
    const journal = { '2026-11-25': { 'caffeine-late': true, 'read-before-sleep': false, alcohol: 2, sauna: true } };
    const rows = journalRows(journal, '2026-11-25', ['alcohol', 'caffeine-late', 'read-before-sleep', 'sauna']);
    expect(rows.map((row) => [row.question.id, row.mark])).toEqual([
      ['alcohol', 'watch'],
      ['caffeine-late', 'late'],
      ['sauna', null],
    ]);
    const onTarget = { value: 9.8, low: 8.2, high: 14, mark: 'onTarget' as const, weekAverage: null };
    expect(eveningSummary(onTarget, null, rows)).toEqual({ lead: 'solid', watch: [rows[0], rows[1]] });
    expect(eveningSummary({ ...onTarget, mark: 'above' }, null, []).lead).toBe('hard');
    expect(eveningSummary({ ...onTarget, mark: 'below' }, stepsReview(9_000, 8_000), []).lead).toBe('solid');
    expect(eveningSummary(null, null, []).lead).toBe('quiet');
    expect(screensOffMinutes(22 * 60 + 50)).toBe(22 * 60 + 5);
    expect(screensOffMinutes(20)).toBe(24 * 60 - 25);
  });

  it('only reports impacts with enough days in both groups', () => {
    for (const impact of readinessImpacts(days)) {
      expect(impact.nHigh).toBeGreaterThanOrEqual(4);
      expect(impact.nLow).toBeGreaterThanOrEqual(4);
    }
    expect(readinessImpacts(days.slice(0, 5))).toEqual([]);
  });
});

describe('Home', () => {
  beforeEach(() => {
    jest.useFakeTimers({
      now: FIXTURE_NOW,
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows the three rings with real values and the home cards', async () => {
    await render(withAppData(<HomeScreen />));
    expect(screen.getByTestId('ring-sleep')).toBeTruthy();
    expect(screen.getByTestId('ring-readiness')).toBeTruthy();
    expect(screen.getByTestId('ring-load')).toBeTruthy();
    expect(screen.getByTestId('card-vitals')).toBeTruthy();
    expect(screen.getByTestId('card-stress')).toBeTruthy();
    expect(screen.getByTestId('card-brief')).toBeTruthy();
    expect(screen.getByTestId('card-live')).toBeTruthy();
    expect(screen.getByTestId('dashboard-grid')).toBeTruthy();
    expect(screen.getByTestId('day-label-text')).toHaveTextContent(/^Today, /);
    expect(screen.getByTestId('synced-line')).toBeTruthy();
  });

  it('keeps Home Load on the 0–100 scale, even above the model maximum', async () => {
    if (last === undefined || previous === undefined) throw new Error('fixture');
    const heavy = [...days.slice(0, -2), { ...previous, load: { ...previous.load, value: 25 } }, { ...last, load: { ...last.load, value: 23.4 } }];
    const view = await render(withAppData(<HomeScreen />, 'en', { days: heavy }));
    expectNoRawLoadScale([treeText(screen.toJSON())]);
    const ring = textOf(screen.getByTestId('ring-load'));
    expectLoadOnDisplayScale(ring);
    expect(ring).toContain('100');
    await view.rerender(withAppData(<HomeScreen />, 'en', { days: heavy, userData: { ...defaultUserData(), onboardingDone: true, homeHero: 'compact' } }));
    expectNoRawLoadScale([treeText(screen.toJSON())]);
    expectLoadOnDisplayScale(textOf(screen.getByTestId('stat-load')));
  });

  it('shows the profile initial from user data and no invented name', async () => {
    await render(withAppData(<HomeScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, name: 'robin' } }));
    expect(screen.getByTestId('avatar-initial').props.children).toBe('R');
    expect(screen.queryByText('Dario')).toBeNull();
  });

  it('renders the compact hero when selected', async () => {
    await render(withAppData(<HomeScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, homeHero: 'compact' } }));
    expect(screen.getByTestId('hero-compact')).toBeTruthy();
    expect(screen.queryByTestId('hero-classic')).toBeNull();
  });

  it('navigates from the day switcher and the rings', async () => {
    await render(withAppData(<HomeScreen />));
    await fireEvent.press(screen.getByTestId('day-prev'));
    expect(screen.getByTestId('past-day')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('back-today'));
    await fireEvent.press(screen.getByTestId('ring-readiness'));
    expect(mockPush).toHaveBeenCalledWith('/readiness');
    await fireEvent.press(screen.getByTestId('day-label'));
    expect(mockPush).toHaveBeenCalledWith(`/home/date-picker?day=${last?.day}&mode=view`);
  });

  it('opens Find from the dashboard metric link', async () => {
    await render(withAppData(<HomeScreen />));
    await fireEvent.press(screen.getByTestId('link-all-metrics'));
    expect(mockPush).toHaveBeenCalledWith('/find');
  });

  it('draws the mockup tiles: vitals check tile, stress number tile, sleep row and the sync line under the dials', async () => {
    await render(withAppData(<HomeScreen />));
    expect(screen.getByTestId('vitals-count')).toHaveTextContent(/^\d of \d$/);
    expect(screen.getByTestId('card-vitals')).toHaveTextContent(/inside your usual/);
    expect(screen.getByTestId('stress-tile-score')).toBeTruthy();
    expect(screen.getByTestId('row-last-sleep')).toBeTruthy();
    expect(screen.getByTestId('synced-line')).toHaveTextContent(/pull to sync/);
    await fireEvent.press(screen.getByTestId('btn-add-activity'));
    expect(mockPush).toHaveBeenCalledWith('/action-center');
    await fireEvent.press(screen.getByTestId('btn-start-activity'));
    expect(mockPush).toHaveBeenCalledWith('/activity/start');
  });

  it('the tonight card, the brief and the morning plan use tonight’s need, not last night’s', async () => {
    const shown = tonightDays();
    expect(TONIGHT_HM).not.toBe(LAST_NIGHT_HM);
    await render(withAppData(<HomeScreen />, 'en', { days: shown }));
    expect(screen.getByTestId('tonight-note')).toHaveTextContent(new RegExp(`^Need tonight: ${TONIGHT_HM}`));
    const t = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) => translate('en', key, params);
    const index = shown.length - 1;
    expect(briefLines(t, 'en', shown, index).find((line) => line.id === 'bedtime')?.text).toMatch(new RegExp(`^To get ${TONIGHT_HM} of sleep`));
    expect(tonightBedtime(shown, index)?.need).toBe(TONIGHT_HM);
    expect(morningPlan(t, 'en', shown, index, NO_FEELING_LOGS, null).find((item) => item.id === 'bedtime')).toBeDefined();
  });

  it('the evening review shows tonight’s need, not last night’s', async () => {
    await render(withAppData(<EveningReview />, 'en', { days: tonightDays() }));
    expect(screen.getByTestId('evening-tonight-need')).toHaveTextContent(new RegExp(`^Need tonight: ${TONIGHT_HM} · wake around`));
  });

  it('shows tonight’s haptic alarm as a large time with its mode and band state', async () => {
    const alarm = { plan: { ...DEFAULT_ALARM_PLAN, enabled: true, minutes: 6 * 60 + 50, mode: 'goal' as const }, armed: null, events: [], problem: null, smartAvailable: true, smartLog: [] };
    await render(withAppData(<HomeScreen />, 'en', { alarm }));
    expect(screen.getByTestId('tonight-alarm-time')).toHaveTextContent('06:50');
    expect(screen.getByTestId('tonight-alarm-state')).toHaveTextContent('Not on the band yet');
    expect(screen.getByTestId('tonight-note')).toHaveTextContent(/Alarm mode: Smart wake/);
    await fireEvent.press(screen.getByTestId('tonight-alarm'));
    expect(mockPush).toHaveBeenCalledWith('/sleep/tonight?section=alarm');
    await fireEvent.press(screen.getByTestId('tonight-planner'));
    expect(mockPush).toHaveBeenCalledWith('/sleep/tonight');
  });

  it('builds the week card from the weekly plan, one row per goal', async () => {
    const plan = { ...defaultPlan(null), goals: ['loadDays' as const, 'sleepScore' as const, 'steps' as const], sleepScoreMin: 75 };
    await render(withAppData(<HomeScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, weeklyPlan: plan } }));
    expect(screen.getByTestId('week-load')).toHaveTextContent(/^\d of 3$/);
    expect(screen.getByTestId('week-sleep')).toHaveTextContent(/^\d of 4$/);
    expect(screen.getByText('Nights with Sleep score 75 or more')).toBeTruthy();
    expect(screen.getByTestId('week-steps-bar')).toBeTruthy();
    expect(screen.queryByTestId('week-strength')).toBeNull();
    expect(screen.getByTestId('week-load-bar')).toBeTruthy();
  });

  it('offers to set up the plan when it has no goals', async () => {
    await render(withAppData(<HomeScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, weeklyPlan: { ...defaultPlan(null), goals: [] } } }));
    await fireEvent.press(screen.getByTestId('week-set-up'));
    expect(mockPush).toHaveBeenCalledWith('/week/setup');
  });

  it('opens the goals of the Week review from the This week card', async () => {
    await render(withAppData(<HomeScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, weeklyPlan: defaultPlan(null) } }));
    await fireEvent.press(screen.getByTestId('card-week'));
    expect(mockPush).toHaveBeenCalledWith('/week?range=week');
  });

  it('keeps the fixed week rows with a visible sleep definition when there is no plan', async () => {
    await render(withAppData(<HomeScreen />));
    expect(screen.getByTestId('week-sleep')).toHaveTextContent(/^(1 night|(\d*[02-9]|\d{2,}) nights)$/);
    expect(screen.getByText('Nights at sleep need')).toBeTruthy();
    expect(screen.getByTestId('week-strength')).toHaveTextContent(/× · \d+ min$/);
  });

  it('moves a long week count below the dots instead of crushing them', async () => {
    await render(withAppData(<HomeScreen />));
    expect(within(screen.getByTestId('week-strength-row')).getByTestId('week-strength-trail')).toBeTruthy();
    await fireEvent(screen.getByTestId('week-strength-row'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 296, height: 28 } } });
    await fireEvent(screen.getByTestId('week-strength-trail'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 130, height: 20 } } });
    expect(within(screen.getByTestId('week-strength-row')).queryByTestId('week-strength-trail')).toBeNull();
    expect(screen.getByTestId('week-strength')).toHaveTextContent(/× · \d+ min$/);
  });

  it('says the alarm is off on the Tonight card when none is set', async () => {
    await render(withAppData(<HomeScreen />));
    expect(screen.getByTestId('tonight-alarm-time')).toHaveTextContent('Off');
    expect(screen.getByTestId('tonight-alarm-state')).toHaveTextContent('No alarm set');
  });

  it('shows the empty state without days', async () => {
    await render(withAppData(<HomeScreen />, 'en', { days: [] }));
    expect(screen.getByText('No data yet')).toBeTruthy();
  });

  it('shows how long the band was worn as a dashboard tile, measured by the band', async () => {
    const worn = days.map((d, i) => (i === days.length - 1 ? { ...d, worn: { value: 54_720, reason: null, coverage: 1, algo: 'wear.time@1' } } : d));
    await render(withAppData(<HomeScreen />, 'en', { days: worn, userData: { ...defaultUserData(), onboardingDone: true, dashboardTiles: ['wearTime'] } }));
    expect(screen.getByTestId('tile-wearTime-value')).toHaveTextContent('15 h 12 min');
    expect(within(screen.getByTestId('tile-wearTime')).getByText('Worn')).toBeTruthy();
    expect(screen.getByTestId('tile-wearTime').props.accessibilityLabel).toContain('Measured');
    expect(within(screen.getByTestId('tile-wearTime')).queryByText('A')).toBeNull();
    await fireEvent.press(screen.getByTestId('tile-wearTime'));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenCalledWith('/band');
  });

  it('says why wear time is missing on a day without wear data', async () => {
    const noWear = days.map((d, i) => (i === days.length - 1 ? { ...d, worn: undefined } : d));
    await render(withAppData(<HomeScreen />, 'en', { days: noWear, userData: { ...defaultUserData(), onboardingDone: true, dashboardTiles: ['wearTime'] } }));
    expect(screen.getByTestId('tile-wearTime-reason')).toBeTruthy();
    expect(screen.queryByTestId('tile-wearTime-value')).toBeNull();
  });

  it('shows why calories are missing and the stress tile has a value instead of a not-built notice', async () => {
    await render(withAppData(<HomeScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, dashboardTiles: ['hrv', 'calories'] } }));
    expect(screen.getByTestId('tile-calories-reason')).toHaveTextContent('Body profile incomplete');
    expect(screen.queryByText('Issue #13')).toBeNull();
    expect(screen.queryByText('Issue #15')).toBeNull();
    expect(screen.getByTestId('stress-tile-level')).toBeTruthy();
  });
});

describe('Past day', () => {
  it('opens the ring screens for the day being viewed', async () => {
    mockParams = { day: previous?.day };
    await render(withAppData(<HomeScreen />));
    await fireEvent.press(screen.getByTestId('ring-sleep'));
    expect(mockPush).toHaveBeenCalledWith(`/sleep?day=${previous?.day}`);
    await fireEvent.press(screen.getByTestId('ring-readiness'));
    expect(mockPush).toHaveBeenCalledWith(`/readiness?day=${previous?.day}`);
    await fireEvent.press(screen.getByTestId('ring-load'));
    expect(mockPush).toHaveBeenCalledWith(`/training?day=${previous?.day}`);
  });

  it('renders a recorded day and offers a way back', async () => {
    mockParams = { day: previous?.day };
    await render(withAppData(<HomeScreen />));
    expect(screen.getByTestId('past-day')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('back-today'));
    expect(screen.queryByTestId('past-day')).toBeNull();
    expect(screen.getByTestId('home')).toBeTruthy();
  });

  it('keeps the Today header with the date, day arrows, the calendar and a coach pill about that day', async () => {
    mockParams = { day: previous?.day };
    await render(withAppData(<HomeScreen />));
    const label = formatLongDay(previous?.day ?? '', 'en');
    expect(screen.getByTestId('day-label-text')).toHaveTextContent(label);
    expect(screen.getByTestId('past-day-viewing')).toHaveTextContent(label, { exact: false });
    await fireEvent.press(screen.getByTestId('day-label'));
    expect(mockPush).toHaveBeenCalledWith(`/home/date-picker?day=${previous?.day}&mode=view`);
    await fireEvent.press(screen.getByTestId('past-day-ask'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/coach', params: { ask: `Ask about ${label}` } });
    expect(screen.getByTestId('vitals-count')).toBeTruthy();
    expect(screen.getByTestId('row-last-sleep')).toBeTruthy();
    expect(screen.getByTestId('stress-tile-time')).toHaveTextContent(/ of 3 at \d\d:\d\d$/);
  });

  it('steps from day to day in place and back to today', async () => {
    await render(withAppData(<HomeScreen />));
    await fireEvent.press(screen.getByTestId('day-prev'));
    expect(screen.getByTestId('past-day')).toBeTruthy();
    expect(screen.getByTestId('day-label-text')).toHaveTextContent(formatLongDay(previous?.day ?? '', 'en'));
    await fireEvent.press(screen.getByTestId('day-next'));
    expect(screen.queryByTestId('past-day')).toBeNull();
    expect(screen.getByTestId('day-next').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
  });

  it('goes back to today from the Android back button instead of leaving the app', async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener');
    mockParams = { day: previous?.day };
    await render(withAppData(<HomeScreen />));
    const handler = add.mock.lastCall?.[1];
    const back = (): boolean | undefined => handler?.({ type: 'hardwareBackPress', timeStamp: 0 });
    mockCanGoBack = true;
    expect(back()).toBe(false);
    mockCanGoBack = false;
    await act(async () => {
      expect(back()).toBe(true);
    });
    mockCanGoBack = true;
    expect(screen.getByTestId('home')).toBeTruthy();
    jest.restoreAllMocks();
  });

  it('says there is no data on a day the band was not worn, and steps past it', async () => {
    const gap = previous?.day ?? '';
    mockParams = { day: gap };
    await render(withAppData(<HomeScreen />, 'en', { days: days.filter((d) => d.day !== gap) }));
    expect(screen.getByText('No data for this day')).toBeTruthy();
    expect(screen.getByTestId('back-today')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('day-prev'));
    expect(screen.getByTestId('ring-sleep')).toBeTruthy();
  });

  it.each(['../../etc', '2099-01-01'])('falls back to the latest day for %s', async (day) => {
    mockParams = { day };
    await render(withAppData(<HomeScreen />));
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(screen.queryByTestId('past-day')).toBeNull();
  });
});

describe('Home sub-screens', () => {
  it('picks a day from the calendar', async () => {
    await render(withAppData(<DatePickerScreen />));
    await fireEvent.press(screen.getByTestId(`cal-${previous?.day}`));
    expect(mockPush).toHaveBeenCalledWith(`/?day=${previous?.day}`);
  });

  it('marks the day being viewed, goes back to today and keeps the hint', async () => {
    mockParams = { day: previous?.day };
    await render(withAppData(<DatePickerScreen />));
    expect(screen.getByTestId(`cal-${previous?.day}`).props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    expect(screen.getByTestId(`cal-${last?.day}`).props.accessibilityState).toEqual(expect.objectContaining({ selected: false }));
    expect(screen.getByText(/^Only days with data can be opened/)).toBeTruthy();
    expect(screen.getByTestId('date-picker-close')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('picker-today'));
    expect(mockPush).toHaveBeenCalledWith('/');
  });

  it('writes the dashboard layout and keeps a previous layout', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<CustomizeScreen />, 'en', { updateUserData, userData: { ...defaultUserData(), onboardingDone: true, dashboardTiles: ['hrv', 'steps'], previousDashboardTiles: ['spo2'] } }));
    await fireEvent.press(screen.getByTestId('down-hrv'));
    expect(updateUserData).toHaveBeenCalledWith(expect.objectContaining({ dashboardTiles: ['steps', 'hrv'] }));
    await fireEvent.press(screen.getByTestId('restore-layout'));
    expect(updateUserData).toHaveBeenCalledWith(expect.objectContaining({ dashboardTiles: ['spo2'] }));
  });

  it('reorders dashboard metrics by dragging the handle', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<CustomizeScreen />, 'en', { updateUserData, userData: { ...defaultUserData(), onboardingDone: true, dashboardTiles: ['hrv', 'restingHr', 'steps', 'respiratoryRate'] } }));
    const handle = screen.getByTestId('handle-hrv', { includeHiddenElements: true });
    const event = (y: number, at: number, fromY: number, fromAt: number) => ({
      nativeEvent: { touches: [], changedTouches: [], pageX: 0, pageY: y, timestamp: at },
      touchHistory: {
        numberActiveTouches: 1,
        indexOfSingleActiveTouch: 0,
        mostRecentTimeStamp: at,
        touchBank: [{ touchActive: true, startPageX: 0, startPageY: 0, startTimeStamp: 1, currentPageX: 0, currentPageY: y, currentTimeStamp: at, previousPageX: 0, previousPageY: fromY, previousTimeStamp: fromAt }],
      },
    });
    await act(async () => {
      handle.props.onResponderGrant(event(0, 1, 0, 1));
      handle.props.onResponderMove(event(130, 2, 0, 1));
    });
    expect(screen.getByTestId('screen-scroll').props.scrollEnabled).toBe(false);
    await act(async () => {
      handle.props.onResponderRelease(event(130, 3, 130, 2));
    });
    expect(updateUserData).toHaveBeenCalledWith(expect.objectContaining({ dashboardTiles: ['restingHr', 'steps', 'hrv', 'respiratoryRate'] }));
    expect(screen.getByTestId('screen-scroll').props.scrollEnabled).toBe(true);
    updateUserData.mockClear();
    const again = screen.getByTestId('handle-hrv', { includeHiddenElements: true });
    await act(async () => {
      again.props.onResponderGrant(event(0, 4, 0, 4));
      again.props.onResponderMove(event(130, 5, 0, 4));
      again.props.onResponderTerminate(event(130, 6, 130, 5));
    });
    expect(updateUserData).not.toHaveBeenCalled();
    expect(screen.getByTestId('screen-scroll').props.scrollEnabled).toBe(true);
  });

  it('builds the morning brief from real numbers', async () => {
    await render(withAppData(<MorningBrief />));
    expect(screen.getByTestId('morning-brief')).toBeTruthy();
    expect(screen.getByTestId('line-readiness')).toBeTruthy();
    expect(screen.getByTestId('stat-readiness')).toHaveTextContent(/^Readiness \d+%$/);
    expect(screen.getByTestId('brief-plan')).toBeTruthy();
    expect(within(screen.getByTestId('line-bedtime')).getByTestId('pill-bedtime')).toHaveTextContent(/^Bedtime \d\d:\d\d$/);
    expect(screen.getByText(/own estimate, not medical advice/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('brief-ask'));
    expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/coach', params: expect.objectContaining({ ask: expect.stringMatching(/^Ask /) }) }));
  });

  it('turns a missing readiness into an explainable chip on the brief', async () => {
    await render(withAppData(<MorningBrief />, 'en', { days: days.slice(0, 2) }));
    expect(screen.getByTestId('stat-readiness')).toHaveTextContent(/^Readiness: /);
    await fireEvent.press(screen.getByTestId('stat-readiness'));
    expect(screen.getByTestId('why-sheet')).toBeTruthy();
  });

  it('adds a habit to the plan when the journal links it to lower readiness', async () => {
    const recent = days.slice(-30);
    const values = recent.map((d) => d.readiness.value).filter((v): v is number => v !== null).sort((x, y) => x - y);
    const median = values[Math.floor(values.length / 2)] ?? 50;
    const journal: Record<string, Record<string, boolean>> = {};
    recent.forEach((d, i) => {
      const next = recent[i + 1];
      if (next === undefined || next.readiness.value === null) return;
      journal[d.day] = { 'caffeine-late': next.readiness.value < median };
    });
    const today = last?.day ?? '';
    const logged = { ...journal, [today]: { 'caffeine-late': true } };
    expect(worstBehaviour(days, logged, null, today)?.questionId).toBe('caffeine-late');
    await render(withAppData(<MorningBrief />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, journal: logged } }));
    expect(screen.getByTestId('pill-habit')).toHaveTextContent(/^−\d+% readiness$/);
    expect(worstBehaviour(days, {}, null, today)).toBeNull();
  });

  it('builds the morning plan only from real values and flags a habit only when it was just logged and is not a good one', () => {
    const index = days.length - 1;
    const t = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) => translate('en', key, params);
    const plan = morningPlan(t, 'en', days, index, NO_FEELING_LOGS, null);
    expect(plan.map((item) => item.id)).toEqual(expect.arrayContaining(['readiness', 'sleep', 'bedtime']));
    expect(plan.every((item) => item.title.length > 0 && item.reason.length > 0)).toBe(true);
    expect(plan.find((item) => item.id === 'bedtime')?.pill).toEqual({ label: expect.stringMatching(/^Bedtime \d\d:\d\d$/), tone: 'purple' });
    expect(plan.some((item) => item.id === 'habit')).toBe(false);
    expect(morningPlan(t, 'en', [], 0, NO_FEELING_LOGS, null)).toEqual([]);

    const recent = days.slice(-30);
    const values = recent.map((d) => d.readiness.value).filter((v): v is number => v !== null).sort((x, y) => x - y);
    const median = values[Math.floor(values.length / 2)] ?? 50;
    const linked = (id: string): Record<string, Record<string, boolean>> => {
      const out: Record<string, Record<string, boolean>> = {};
      recent.forEach((d, i) => {
        const next = recent[i + 1];
        if (next === undefined || next.readiness.value === null) return;
        out[d.day] = { [id]: next.readiness.value < median };
      });
      return out;
    };
    const today = last?.day ?? '';
    const old = linked('caffeine-late');
    old[today] = { 'caffeine-late': false };
    old[addDays(today, -1)] = { 'caffeine-late': false };
    expect(loggedRecently(old, 'caffeine-late', today)).toBe(false);
    expect(morningPlan(t, 'en', days, index, { journal: old, feelingWellDay: null }, null).some((item) => item.id === 'habit')).toBe(false);
    const good = { ...linked('read-before-sleep'), [today]: { 'read-before-sleep': true } };
    expect(morningPlan(t, 'en', days, index, { journal: good, feelingWellDay: null }, ['read-before-sleep']).some((item) => item.id === 'habit')).toBe(false);
    const fresh = { ...linked('caffeine-late'), [addDays(today, -1)]: { 'caffeine-late': true } };
    expect(morningPlan(t, 'en', days, index, { journal: fresh, feelingWellDay: null }, null).find((item) => item.id === 'habit')?.pill?.tone).toBe('warning');
  });

  it('reviews the evening with key behaviours, wind-down tips and tonight', async () => {
    const today = last?.day ?? '';
    const userData = { ...defaultUserData(), onboardingDone: true, stepsGoal: 1_000, journal: { [today]: { 'caffeine-late': true } } };
    await render(withAppData(<EveningReview />, 'en', { userData }));
    expect(screen.getByTestId('evening-summary')).toHaveTextContent(/One thing to watch: caffeine after 14:00\.$/);
    expect(screen.getByTestId('behaviour-caffeine-late-mark')).toHaveTextContent('! late');
    expect(screen.getByTestId('stat-load')).toBeTruthy();
    expect(screen.getByTestId('stat-steps')).toBeTruthy();
    expect(screen.getByTestId('stat-readiness')).toBeTruthy();
    expect(within(screen.getByTestId('card-wind-down')).getByText(/^Keep the room around 18 °C\.$/)).toBeTruthy();
    expect(within(screen.getByTestId('card-wind-down')).getByText(/late caffeine/)).toBeTruthy();
    expect(screen.getByTestId('evening-tonight-note')).toHaveTextContent('Bedtime · No alarm set');
    expect(screen.getByTestId('evening-tonight-need')).toHaveTextContent(/^Need tonight: \d+:\d\d · wake around \d\d:\d\d$/);
    await fireEvent.press(screen.getByTestId('card-evening-tonight'));
    expect(mockPush).toHaveBeenCalledWith('/sleep/tonight');
  });

  it('reviews the steps and the Load that Today shows', async () => {
    if (last === undefined) throw new Error('fixture');
    const open: DayRecord = { ...last, steps: null, load: { ...last.load, value: null, reason: 'low-coverage' }, loadSoFar: 9 };
    const healthConnect = { availability: 'available' as const, granted: [], state: { ...defaultHealthConnectState(), steps: [{ day: last.day, steps: 5_000, origins: [] }] }, syncing: false };
    await render(withAppData(<EveningReview />, 'en', { days: [...days.slice(0, -1), open], healthConnect }));
    expect(screen.getByTestId('stat-steps')).toHaveTextContent('Steps 5000');
    expect(screen.getByTestId('behaviour-steps')).toHaveTextContent('5000', { exact: false });
    expect(screen.getByTestId('stat-load')).toHaveTextContent(`Load ${formatLoad(9, 'en')}`);
    expect(screen.getByTestId('behaviour-load')).toHaveTextContent(`Load ${formatLoad(9, 'en')}`, { exact: false });
  });

  it('asks for the journal when nothing was logged and uses imperial room temperature', async () => {
    await render(withAppData(<EveningReview />, 'en', { settings: { ...createFixtureSettings('en', FIXTURE_NOW), units: 'imperial' } }));
    expect(screen.getByTestId('behaviour-journal-empty')).toHaveTextContent(/Nothing logged in your journal today/);
    expect(within(screen.getByTestId('card-wind-down')).getByText(/^Keep the room around 64 °F\.$/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('behaviour-journal-empty'));
    expect(mockPush).toHaveBeenCalledWith('/journal');
  });

  it('no longer marks notifications or widgets as not built', async () => {
    await render(withAppData(<NotificationsScreen />));
    expect(screen.queryByTestId('not-built-notifications')).toBeNull();
    await render(withAppData(<WidgetsScreen />));
    expect(screen.queryByTestId('not-built-widgets')).toBeNull();
  });

  it('lists the quick actions and routes to them', async () => {
    await render(withAppData(<ActionCenterScreen />));
    for (const id of ['start', 'add', 'strength', 'journal', 'planner', 'logSleep', 'breathing', 'ecg', 'symptoms', 'labs']) expect(screen.getByTestId(`action-${id}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-journal'));
    expect(mockPush).toHaveBeenCalledWith('/journal');
    await fireEvent.press(screen.getByTestId('action-start'));
    expect(mockPush).toHaveBeenCalledWith('/activity/start');
    await fireEvent.press(screen.getByTestId('action-add'));
    expect(mockPush).toHaveBeenCalledWith('/activity/add');
  });

  it('draws the quick actions as a sheet with an MG badge on ECG and the band status at the bottom', async () => {
    await render(withAppData(<ActionCenterScreen />));
    expect(screen.getByTestId('action-center-close')).toBeTruthy();
    expect(within(screen.getByTestId('action-ecg')).getByText('MG')).toBeTruthy();
    expect(screen.getByTestId('action-ecg').props.accessibilityHint).toBe('Needs MG hardware');
    expect(screen.getByTestId('action-center-status')).toHaveTextContent(/stored locally$/);
  });
});

describe('Community rows on You', () => {
  it('links sharing to the latest activity, the report to the weekly report and keeps teams not built', async () => {
    const href = latestShareHref(days, []);
    await render(withAppData(<YouScreen />));
    expect(within(screen.getByTestId('setting-row-teams')).getByText('Not built')).toBeTruthy();
    expect(within(screen.getByTestId('setting-row-selfHost')).getByText('Plug-in')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('setting-row-teams'));
    expect(screen.getByTestId('provider-teams-not-built')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('community-report'));
    expect(mockPush).toHaveBeenCalledWith('/week');
    if (href !== null) {
      await fireEvent.press(screen.getByTestId('community-share'));
      expect(mockPush).toHaveBeenCalledWith(href);
    }
  });

  it('finds the newest workout to share and says when there is none', async () => {
    const withWorkout = days.findLast((d) => d.workouts.length > 0);
    const href = latestShareHref(days, []);
    if (withWorkout === undefined) expect(href).toBeNull();
    else expect(href).toEqual({ pathname: '/activity/share', params: { day: withWorkout.day, index: String(withWorkout.workouts.length - 1) } });
    const none = days.map((d) => ({ ...d, workouts: [] }));
    expect(latestShareHref(none, [])).toBeNull();
    await render(withAppData(<YouScreen />, 'en', { days: none }));
    expect(screen.getByText('No activity to share yet')).toBeTruthy();
    expect(screen.getByTestId('community-share').props.accessibilityRole).toBeUndefined();
  });
});

describe('Sleep', () => {
  it('shows the score ring, contributors and timeline', async () => {
    await render(withAppData(<SleepScreen />));
    expect(screen.getByTestId('ring-sleep-score')).toBeTruthy();
    expect(screen.getByTestId('card-contributors')).toBeTruthy();
    expect(screen.getByTestId('slept')).toBeTruthy();
  });

  it('opens Tonight, where the jet lag plan lives', async () => {
    await render(withAppData(<SleepScreen />));
    await fireEvent.press(screen.getByTestId('planner-open'));
    expect(mockPush).toHaveBeenCalledWith('/sleep/tonight');
  });

  it('shows last night with its hypnogram and stage totals', async () => {
    mockParams = { day: last?.day };
    const main = last?.sleep.periods.find((p) => !p.nap);
    const sleepStagesBetween = jest.fn(async () =>
      main === undefined ? [] : [{ t: main.onset, stage: 'wake' as const }, { t: main.onset + 30, stage: 'deep' as const }],
    );
    await render(withAppData(<SleepScreen />, 'en', { sleepStagesBetween }));
    expect(screen.getByTestId('slept')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('hypnogram')).toBeTruthy());
    expect(sleepStagesBetween).toHaveBeenCalledWith(main?.onset, (main?.offset ?? 0) + 1);
    expect(screen.getByTestId('time-in-stage-deep')).toBeTruthy();
    expect(screen.getByTestId('stage-legend')).toBeTruthy();
    expect(screen.getByText(/off by half an hour or more/)).toBeTruthy();
    expect(screen.queryByTestId('not-built-stages')).toBeNull();
  });

  it('gives the reason instead of stages for a night with too few readings', async () => {
    const thin = days.find((d) => d.sleep.stages?.reason === 'low-coverage');
    mockParams = { day: thin?.day };
    const sleepStagesBetween = jest.fn(async () => []);
    await render(withAppData(<SleepScreen />, 'en', { sleepStagesBetween }));
    expect(screen.getByTestId('stages-reason').props.children).toBe('Not enough readings');
    expect(screen.queryByTestId('stage-split')).toBeNull();
    expect(sleepStagesBetween).not.toHaveBeenCalled();
  });

  it('shows time and share for each stage on the sleep day', async () => {
    await render(withAppData(<SleepScreen />));
    expect(screen.getByTestId('card-stages')).toBeTruthy();
    expect(screen.getByTestId('time-in-stage-rem')).toBeTruthy();
    expect(screen.getByTestId('time-in-stage-rem-share')).toHaveTextContent(/% of sleep$/);
    expect(screen.getByTestId('time-in-stage-wake-share')).toHaveTextContent(/% of time in bed$/);
  });

  it('falls back to the latest night for an invalid day', async () => {
    mockParams = { day: 'abc' };
    await render(withAppData(<SleepScreen />));
    expect(screen.getByTestId('night-span')).toHaveTextContent(formatLongDay(last?.day ?? '', 'en'), { exact: false });
  });

  it('plans a bedtime and explains what it used', async () => {
    await render(withAppData(<PlannerSection onAlarm={() => undefined} />));
    expect(screen.getByTestId('plan-bed')).toBeTruthy();
    expect(screen.getByTestId('plan-basis')).toBeTruthy();
    const before = screen.getByTestId('plan-wake').props.children;
    await fireEvent.press(screen.getByTestId('wake-later'));
    expect(screen.getByTestId('plan-wake').props.children).not.toBe(before);
  });

  it('renders the trend charts and the alarm screen', async () => {
    mockParams = { range: 'week' };
    await render(withAppData(<SleepScreen />));
    expect(screen.getByTestId('chart-score')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('range-6m'));
    expect(screen.getByTestId('chart-asleep')).toBeTruthy();
    expect(screen.getByTestId('card-stages-trend')).toBeTruthy();
    expect(screen.getByTestId('stages-avg-deep')).toBeTruthy();
    await render(withAppData(<AlarmSection fromPlanner={null} />));
    expect(screen.getByTestId('alarm-status-text').props.children).toBe('Off');
  });
});

describe('Readiness', () => {
  it('shows contributions and baseline rows', async () => {
    await render(withAppData(<ReadinessScreen />));
    expect(screen.getByTestId('ring-readiness-detail')).toBeTruthy();
    expect(screen.getByTestId('card-contributions')).toBeTruthy();
    expect(screen.getByTestId('row-hrv')).toBeTruthy();
  });

  it('renders trends and an honest impacts screen', async () => {
    mockParams = { range: 'week' };
    await render(withAppData(<ReadinessScreen />));
    expect(screen.getByTestId('card-band-counts')).toBeTruthy();
    mockParams = { tab: 'impacts' };
    await render(withAppData(<JournalScreen />, 'en', { days: days.slice(0, 5) }));
    expect(screen.getByTestId('impacts-empty')).toBeTruthy();
  });

  it('shows the vital page with a normal range for each vital', async () => {
    for (const vital of ['hrv', 'resting-heart-rate', 'respiratory-rate', 'blood-oxygen', 'skin-temperature']) {
      mockParams = { vital };
      await render(withAppData(<VitalScreen />));
      expect(screen.getByTestId(`vital-${vital}`)).toBeTruthy();
      expect(screen.getByTestId('card-baseline')).toBeTruthy();
      expect(screen.getByTestId('night-curve')).toBeTruthy();
    }
  });

  it('rejects an unknown metric', async () => {
    mockParams = { vital: 'bp' };
    await render(withAppData(<VitalScreen />));
    expect(screen.getByText('This metric does not exist.')).toBeTruthy();
  });
});

describe('home sections', () => {
  it('shows only the chosen sections in the chosen order', async () => {
    const userData = { ...defaultUserData(), onboardingDone: true, homeSections: ['week' as const, 'brief' as const] };
    await render(withAppData(<HomeScreen />, 'en', { userData }));
    expect(screen.getByTestId('card-week')).toBeTruthy();
    expect(screen.getByTestId('card-brief')).toBeTruthy();
    expect(screen.queryByTestId('card-tonight')).toBeNull();
    expect(screen.queryByTestId('card-vitals')).toBeNull();
  });

  it('saves section changes from the customize screen', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<CustomizeScreen />, 'en', { updateUserData }));
    fireEvent(screen.getByTestId('section-toggle-coach'), 'valueChange', false);
    expect(updateUserData).toHaveBeenCalledWith(expect.objectContaining({ homeSections: expect.not.arrayContaining(['coach']) }));
  });
});

import { loadFromSum } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { NO_FEELING_LOGS } from '@/data/feelingFirst';
import { useAppData } from '@/data/context';
import { createFixtureDays } from '@/data/fixtureSource';
import { defaultLoadBuzzPrefs } from '@/data/loadBuzz';
import { periodStats } from '@/data/activityDerived';
import { addDays, daysInWeek, visibleReadiness, weekStart } from '@/data/derived';
import { aimAt, daysOnTarget, isoWeekNumber } from '@/data/loadDerived';
import { defaultHealthConnectState } from '@/data/healthConnectState';
import { defaultUserData } from '@/data/userData';
import { deviceTzOffsetS, unixToIsoDate } from '@/lib/dates';
import { toDisplayLoad } from '@/lib/loadDisplay';

import { FIXTURE_NOW, withAppData } from './support/appData';
import { expectLoadOnDisplayScale, expectNoRawLoadScale, textOf, treeText } from './support/loadScale';
import { event, trainingDays } from './support/trainingDays';

jest.mock('@/lib/platform', () => ({ isIos: jest.fn(() => false) }));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import LoadScreen from '@/app/(tabs)/training';
import LoadTargetScreen from '@/app/training/target';
import RecoveryScreen from '@/app/training/recovery';
import { TrendsView } from '@/ui/training/TrendsView';
import { WeekView } from '@/ui/training/WeekView';
import StepsScreen from '@/app/training/steps';
import { EveningReview } from '@/ui/daily/EveningReview';

const days = createFixtureDays(FIXTURE_NOW);

function LoadTrendsScreen({ length = 7 }: { length?: number }) {
  const { days: list } = useAppData();
  const to = list[list.length - 1]?.day ?? '2026-11-25';
  return <TrendsView span={{ from: addDays(to, 1 - length), to, days: length }} />;
}

function LoadWeekScreen() {
  const { days: list } = useAppData();
  return <WeekView start={weekStart(list[list.length - 1]?.day ?? '2026-11-25')} />;
}

function lastDay(list: readonly DayRecord[] = days): DayRecord {
  const day = list[list.length - 1];
  if (day === undefined) throw new Error('fixture');
  return day;
}

function withLoad(value: number): DayRecord[] {
  const last = lastDay();
  return [...days.slice(0, -1), { ...last, load: { ...last.load, value } }];
}

function todayClock(day: DayRecord): number {
  const noon = day.start + 12 * 3600;
  expect(unixToIsoDate(noon, deviceTzOffsetS(new Date(noon * 1000)))).toBe(day.day);
  return noon;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Load screen', () => {
  it('shows the ring with the target range and how far there is to go', async () => {
    const list = withLoad(1);
    const aim = aimAt(list, list.length - 1, NO_FEELING_LOGS);
    expect(aim).not.toBeNull();
    await render(withAppData(<LoadScreen />, 'en', { days: list }, (list[list.length - 1]?.start ?? 0) + 12 * 3600));
    expect(screen.getByTestId('ring-load-detail-target')).toBeTruthy();
    const ring = within(screen.getByTestId('ring-load-detail'));
    expect(ring.getByText('of 100')).toBeTruthy();
    expect(ring.getByText('5')).toBeTruthy();
    expect(ring.queryByText(/21/)).toBeNull();
    expect(screen.getByTestId('load-target-pill-text')).toHaveTextContent('Target 33–46, 28 to go');
    await fireEvent.press(screen.getByTestId('load-target-pill'));
    expect(router.push).toHaveBeenCalledWith('/training/target');
  });

  it('keeps the Training tab on the 0–100 Load scale, even above the model maximum', async () => {
    await render(withAppData(<LoadScreen />, 'en', { days: withLoad(24) }));
    expectNoRawLoadScale([treeText(screen.toJSON())]);
    const ring = textOf(screen.getByTestId('ring-load-detail'));
    expect(ring).toContain('100');
    expectLoadOnDisplayScale(ring.replace('of 100', ''));
    expectLoadOnDisplayScale(textOf(screen.getByTestId('load-target-pill-text')));
  });

  it('gives a time-based advice below the target and plain advice inside or above it', async () => {
    const view = await render(withAppData(<LoadScreen />, 'en', { days: withLoad(1) }, todayClock(lastDay())));
    expect(screen.getByTestId('load-ready-advice')).toHaveTextContent(/minutes in zone 2 or 3 brings you into today's target/);
    expect(screen.getByTestId('load-ready-basis')).toHaveTextContent(/^Estimated at \d+ bpm, your usual heart rate in zone 2–3\.$/);
    await view.rerender(withAppData(<LoadScreen />, 'en', { days: withLoad(20.5) }, todayClock(lastDay())));
    expect(screen.getByTestId('load-ready-advice')).toHaveTextContent("You're past the top of today's target. Keep the rest of the day easy so you recover for tomorrow.");
    expect(screen.getByTestId('load-target-pill-text')).toHaveTextContent(/past the top$/);
    expect(screen.queryByTestId('load-ready-basis')).toBeNull();
    expect(screen.getByTestId('load-usual-status')).toHaveTextContent('Today is above it.');
    expect(screen.getByTestId('load-usual-range')).toHaveTextContent(/^\S+ before today's readiness\. Today is (inside|above|below) it\.$/);
  });

  it('says the target is calibrating with too few days', async () => {
    const short = days.slice(0, 3);
    await render(withAppData(<LoadScreen />, 'en', { days: short }));
    expect(screen.getByTestId('load-target-pill-text')).toHaveTextContent('Your target appears after a few days of load');
    expect(screen.getByTestId('load-ready-advice')).toHaveTextContent(/needs a few more days of load/);
    expect(screen.queryByTestId('ring-load-detail-target')).toBeNull();
  });

  it('starts an activity from the ready card', async () => {
    await render(withAppData(<LoadScreen />));
    await fireEvent.press(screen.getByTestId('load-start'));
    expect(router.push).toHaveBeenCalledWith('/activity/start');
  });

  it('turns Buzz at target on and marks a threshold already passed today', async () => {
    const list = withLoad(20);
    const updateUserData = jest.fn(async () => true);
    const nowS = todayClock(lastDay(list));
    await render(withAppData(<LoadScreen />, 'en', { days: list, updateUserData }, nowS));
    expect(screen.getByTestId('load-buzz').props.accessibilityState).toEqual({ checked: false });
    expect(screen.queryByTestId('load-buzz-note')).toBeNull();
    await fireEvent.press(screen.getByTestId('load-buzz'));
    expect(updateUserData).toHaveBeenCalledWith({ loadBuzz: { ...defaultLoadBuzzPrefs(), atTarget: true, lastTarget: lastDay(list).day } });
  });

  it('turns Buzz at target off and says when it can run', async () => {
    const updateUserData = jest.fn(async () => true);
    const userData = { ...defaultUserData(), loadBuzz: { ...defaultLoadBuzzPrefs(), atTarget: true } };
    await render(withAppData(<LoadScreen />, 'en', { userData, updateUserData }));
    expect(screen.getByTestId('load-buzz').props.accessibilityState).toEqual({ checked: true });
    expect(screen.getByTestId('load-buzz-note')).toHaveTextContent(/Checks after every sync and during a live activity\. .*Demo data/);
    await fireEvent.press(screen.getByTestId('load-buzz'));
    expect(updateUserData).toHaveBeenCalledWith({ loadBuzz: defaultLoadBuzzPrefs() });
  });

  it('asks to pair a band before buzzing on band data', async () => {
    const userData = { ...defaultUserData(), loadBuzz: { ...defaultLoadBuzzPrefs(), atTarget: true } };
    await render(
      withAppData(<LoadScreen />, 'en', {
        userData,
        settings: { language: 'en', dataSource: 'band', ownerSince: null, units: 'metric' },
        device: { name: null, model: null, firmware: null, batteryPercent: null, lastSyncAt: null, backlogPages: null, lastSyncCounts: null, lockState: 'unknown', connection: 'disconnected', configSnapshot: null, batteryPack: null, band: null, hrBroadcast: null },
      }),
    );
    expect(screen.getByTestId('load-buzz-note')).toHaveTextContent('Pair your band first. Until then nothing can buzz.');
  });

  it('shows the live day load during an activity', async () => {
    const list = withLoad(3);
    const nowS = todayClock(lastDay(list));
    await render(withAppData(<LoadScreen />, 'en', { days: list, live: { active: true, heartRate: 150, lastRrMs: 400, updatedAt: nowS * 1000, dayLoad: 6.4 } }, nowS));
    const ring = within(screen.getByTestId('ring-load-detail'));
    expect(ring.getByText('30')).toBeTruthy();
    expect(ring.getByText('of 100, live')).toBeTruthy();
  });

  it('says Load rests on an age estimate until a maximum heart rate is entered', async () => {
    await render(withAppData(<LoadScreen />, 'en', { profile: { birthYear: 1990, maxHeartRate: null }, observedMaxHr: null }));
    expect(screen.getByTestId('load-level')).toHaveTextContent(/Cardio load only.*maximum heart rate worked out from your age \(183 bpm\)/);
    await render(withAppData(<LoadScreen />, 'en', { profile: { birthYear: 1990, maxHeartRate: 191 } }));
    expect(screen.getByTestId('load-level')).toHaveTextContent(/Cardio load only/);
    expect(screen.getByTestId('load-level')).not.toHaveTextContent(/worked out from your age/);
  });

  it('keeps zones, heart rate, steps, calories, history and links', async () => {
    await render(withAppData(<LoadScreen />, 'en', { userData: { ...defaultUserData(), stepsGoal: 8000 } }));
    for (const zone of [1, 2, 3, 4, 5]) expect(screen.getByTestId(`load-zone-${zone}`)).toBeTruthy();
    expect(screen.getByTestId('hr-avg')).toBeTruthy();
    expect(screen.getByTestId('steps-card-value')).toHaveTextContent(String(lastDay().steps));
    expect(screen.getByText(new RegExp(`^${Math.round(((lastDay().steps ?? 0) / 8000) * 100)}% of 8000$`))).toBeTruthy();
    expect(screen.getByTestId('calories-tile')).toBeTruthy();
    expect(screen.getByTestId('calories-split')).toBeTruthy();
    expect(screen.getByText('Load, last 14 days')).toBeTruthy();
    expect(screen.getByTestId('range-month')).toBeTruthy();
    expect(screen.getByTestId('load-level')).toHaveTextContent(/Cardio load only/);
    await fireEvent.press(screen.getByTestId('steps-card'));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(router.push).toHaveBeenCalledWith('/training/steps');
    await fireEvent.press(screen.getByTestId('load-target-card'));
    expect(router.push).toHaveBeenCalledWith('/training/target');
  });
});

describe('Load target screen', () => {
  it('shows progress to the target with a time estimate', async () => {
    const list = withLoad(1);
    await render(withAppData(<LoadTargetScreen />, 'en', { days: list }, todayClock(lastDay(list))));
    expect(within(screen.getByTestId('target-ring')).getByText('5')).toBeTruthy();
    expect(screen.getByTestId('target-progress-percent')).toHaveTextContent('15%');
    expect(screen.getByTestId('target-estimate')).toHaveTextContent(/^About \d+ min in zone 2–3 gets you there\.$/);
    expect(screen.getByTestId('target-basis')).toHaveTextContent(/^Estimated at \d+ bpm/);
    expect(screen.getByTestId('target-pill-text')).toHaveTextContent(/to go$/);
    expect(screen.getByTestId('target-today')).toHaveTextContent("Today's target: 33–46");
  });

  it('says when the target is reached or passed', async () => {
    const list = withLoad(20.9);
    const aim = aimAt(list, list.length - 1, NO_FEELING_LOGS);
    const view = await render(withAppData(<LoadTargetScreen />, 'en', { days: list }, todayClock(lastDay(list))));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent("You went past the top of today's target of 33 to 46.");
    expect(screen.getByTestId('target-progress-percent')).toHaveTextContent('100%');
    expect(screen.queryByTestId('target-basis')).toBeNull();
    const inside = withLoad(((aim?.low ?? 0) + (aim?.high ?? 0)) / 2);
    await view.rerender(withAppData(<LoadTargetScreen />, 'en', { days: inside }, todayClock(lastDay(inside))));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent(/^You reached today's target of \d+ to \d+\./);
  });

  it('says the target needs more days while calibrating', async () => {
    await render(withAppData(<LoadTargetScreen />, 'en', { days: days.slice(0, 3) }));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent(/needs a few more days of load/);
    expect(screen.queryByTestId('target-progress-percent')).toBeNull();
    expect(screen.getByTestId('buzz-availability')).toHaveTextContent('There is no target yet, so nothing buzzes until your target appears.');
  });

  it('stores both buzz switches', async () => {
    const updateUserData = jest.fn(async () => true);
    const view = await render(withAppData(<LoadTargetScreen />, 'en', { days: withLoad(1), updateUserData }));
    await fireEvent(screen.getByTestId('buzz-target'), 'valueChange', true);
    expect(updateUserData).toHaveBeenLastCalledWith({ loadBuzz: { ...defaultLoadBuzzPrefs(), atTarget: true } });
    await fireEvent(screen.getByTestId('buzz-top'), 'valueChange', true);
    expect(updateUserData).toHaveBeenLastCalledWith({ loadBuzz: { ...defaultLoadBuzzPrefs(), overTop: true } });
    expect(screen.getByTestId('buzz-availability')).toHaveTextContent(/Checks after every sync/);
    const list = withLoad(9);
    const nowS = todayClock(lastDay(list));
    const userData = { ...defaultUserData(), loadBuzz: { atTarget: true, overTop: true, lastTarget: lastDay(list).day, lastTop: null } };
    await view.rerender(withAppData(<LoadTargetScreen />, 'en', { days: list, userData }, nowS));
    expect(screen.getByText(/· done today$/)).toBeTruthy();
    expect(screen.getByText(/^Two buzzes, warns above \d/)).toBeTruthy();
  });

  it('names the last sync when a real band is paired', async () => {
    await render(withAppData(<LoadTargetScreen />, 'en', { settings: { language: 'en', dataSource: 'band', ownerSince: null, units: 'metric' } }));
    expect(screen.getByTestId('buzz-availability')).toHaveTextContent(/^Checks after every sync and during a live activity\. The band must be connected\. Last sync \d{2}:\d{2}\.$/);
  });

  it('keeps the explanations and the start button', async () => {
    await render(withAppData(<LoadTargetScreen />));
    expect(screen.getByText('Where this range comes from')).toBeTruthy();
    expect(screen.getByTestId('target-usual')).toHaveTextContent(/^Usually between/);
    expect(screen.getByTestId('target-advice')).toBeTruthy();
    expect(screen.getByTestId('target-level')).toHaveTextContent(/Muscular load is not included yet/);
    await fireEvent.press(screen.getByTestId('target-progress-name'));
    expect(screen.getByTestId('about-sheet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('target-start'));
    expect(router.push).toHaveBeenCalledWith('/activity/start');
  });
});

describe('Steps screen', () => {
  it('shows a ring against the goal, the hours of today and this week', async () => {
    const last = lastDay();
    const goal = 20_000;
    await render(withAppData(<StepsScreen />, 'en', { userData: { ...defaultUserData(), stepsGoal: goal } }));
    expect(screen.getByTestId('steps-today')).toHaveTextContent(String(last.steps));
    const steps = last.steps ?? 0;
    expect(screen.getByTestId('steps-goal-line')).toHaveTextContent(`${Math.round((steps / goal) * 100)}% of ${goal} · ${goal - steps} to go`);
    const hours = last.stepsByHour ?? [];
    expect(hours.length).toBeGreaterThan(0);
    for (const hour of hours) expect(screen.getByTestId(`steps-by-hour-${hour.t}`)).toBeTruthy();
    expect(screen.getByTestId(`steps-by-hour-${hours[0]?.t}`).props.accessibilityLabel).toBe(`7:00: ${hours[0]?.steps}`);
    const chart = within(screen.getByTestId('steps-by-hour'));
    for (const tick of ['0', '6', '12', '18']) expect(chart.getByText(tick, { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('steps-by-hour-h0', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('steps-by-hour-h0')).toBeNull();
    const week = days.filter((d) => d.day >= weekStart(last.day));
    for (const day of week) expect(screen.getByTestId(`steps-week-${day.day}`)).toBeTruthy();
    expect(screen.getByTestId(`steps-week-${last.day}`)).toHaveTextContent(new RegExp(`^${(Math.round(steps / 100) / 10).toFixed(1).replace('.', '\\.')}`));
    expect(screen.getByTestId('steps-avg-short')).toHaveTextContent(/^avg \d+\.\dk$/);
    expect(screen.getByTestId('steps-level')).toHaveTextContent(/not measured yet/);
  });

  it('says the goal is reached', async () => {
    await render(withAppData(<StepsScreen />, 'en', { userData: { ...defaultUserData(), stepsGoal: 1000 } }));
    expect(screen.getByTestId('steps-goal-line')).toHaveTextContent(/goal reached$/);
  });

  it('explains a missing split per hour', async () => {
    const last = lastDay();
    const view = await render(withAppData(<StepsScreen />, 'en', { days: [...days.slice(0, -1), { ...last, stepsByHour: undefined }] }));
    expect(screen.getByTestId('steps-hour-note')).toHaveTextContent('The split per hour appears after the next sync.');
    await view.rerender(withAppData(<StepsScreen />, 'en', { days: [...days.slice(0, -1), { ...last, steps: null, stepsByHour: [] }] }));
    expect(screen.getByTestId('steps-today-none')).toBeTruthy();
    expect(screen.getByTestId('steps-hour-note')).toHaveTextContent('The band has not counted any steps yet today.');
    const healthConnect = { availability: 'available' as const, granted: [], state: { ...defaultHealthConnectState(), steps: [{ day: last.day, steps: 4_321, origins: [] }] }, syncing: false };
    await view.rerender(withAppData(<StepsScreen />, 'en', { days: [...days.slice(0, -1), { ...last, steps: null }], healthConnect }));
    expect(screen.getByTestId('steps-hour-note')).toHaveTextContent(/Health Connect only gives a day total/);
  });

  it('switches to the month', async () => {
    await render(withAppData(<StepsScreen />));
    await fireEvent.press(screen.getByTestId('range-month'));
    expect(screen.getByText('This month')).toBeTruthy();
    expect(screen.queryByTestId('steps-week')).toBeNull();
  });
});

describe('Load trends screen', () => {
  it('draws load against readiness with a legend and four tiles', async () => {
    const week = days.slice(-7);
    const stats = periodStats(week);
    const target = daysOnTarget(days, days.length - 7, days.length, NO_FEELING_LOGS);
    await render(withAppData(<LoadTrendsScreen />));
    expect(screen.getByTestId('trend-chart').props.children).toBeTruthy();
    expect(screen.getByLabelText('Load and readiness over 7 days')).toBeTruthy();
    expect(screen.getByTestId('trend-chart-avg')).toHaveTextContent('avg 36');
    expect(screen.getByTestId('trend-legend')).toHaveTextContent(`Load (0–100)Readiness (%) · avg ${Math.round(stats.readiness ?? 0)}`);
    expect(screen.getByTestId('trend-avg-value')).toHaveTextContent('36');
    expect(screen.getByTestId('trend-peak-value')).toHaveTextContent('58');
    expect(screen.getByTestId('trend-ontarget-value')).toHaveTextContent(`${target.on}/${target.measured}`);
    expect(screen.getByText(`${Math.round((target.on / target.measured) * 100)}% on target`)).toBeTruthy();
    expect(screen.getByTestId('trend-total-value')).toHaveTextContent('249');
    expect(screen.getByTestId('trend-loaddays')).toHaveTextContent(/^\d of 7 days were load days\.$/);
    expect(screen.getByText('A load day is a day with a load of 33 or more.')).toBeTruthy();
  });

  it('leaves readiness out of the legend when no readiness line is drawn', async () => {
    const noReadiness = days.map((d) => ({ ...d, readiness: { ...d.readiness, value: null, reason: 'needs-history' } }));
    await render(withAppData(<LoadTrendsScreen />, 'en', { days: noReadiness }));
    expect(screen.getByTestId('trend-legend')).toHaveTextContent('Load (0–100)');
    expect(screen.getByTestId('trend-legend')).not.toHaveTextContent(/Readiness/);
  });

  it('shows the start and end date on longer ranges', async () => {
    await render(withAppData(<LoadTrendsScreen length={30} />));
    expect(screen.getByLabelText('Load and readiness over 30 days')).toBeTruthy();
    const month = days.slice(-30);
    expect(screen.getByText(`${Number(month[0]?.day.slice(5, 7))}/${Number(month[0]?.day.slice(8))}`)).toBeTruthy();
  });

  it('says on-target days need history', async () => {
    await render(withAppData(<LoadTrendsScreen />, 'en', { days: days.slice(0, 3) }));
    expect(screen.getByTestId('trends-few')).toBeTruthy();
    expect(screen.getByTestId('trend-ontarget-reason')).toBeTruthy();
  });
});

describe('Weekly overview', () => {
  it('shows the week number, a combined chart and daily blocks', async () => {
    const start = weekStart(lastDay().day);
    const week = daysInWeek(days, start);
    await render(withAppData(<LoadWeekScreen />));
    expect(screen.getByText(`Week ${isoWeekNumber(start)}`)).toBeTruthy();
    expect(screen.getByTestId('week-chart')).toBeTruthy();
    week.forEach((d, i) => {
      const load = d?.load.value ?? null;
      expect(screen.getByTestId(`week-load-${i}`, { includeHiddenElements: true })).toHaveTextContent(load === null ? '·' : String(toDisplayLoad(load)));
      const readiness = d === null ? null : visibleReadiness(d).value;
      expect(screen.getByTestId(`week-readiness-${i}`)).toHaveTextContent(readiness === null ? '·' : String(Math.round(readiness)));
    });
    expect(week).toHaveLength(7);
    for (let i = 0; i < 7; i++) expect(screen.getByTestId(`week-day-${i}`)).toBeTruthy();
    expect(screen.getByTestId('week-legend')).toHaveTextContent(/^Readiness \(%\) · avg \d+Load$/);
    expect(screen.getByTestId('week-row-readiness')).toHaveTextContent('Readiness %');
    expect(screen.getByTestId('week-row-load')).toHaveTextContent('Load');
    expect(screen.queryByTestId('week-day-load-0')).toBeNull();
    expect(screen.getByTestId('week-day-load-0', { includeHiddenElements: true })).toBeTruthy();
    const firstDay = week[0] ?? null;
    if (firstDay !== null) expect(screen.getByTestId('week-day-0').props.accessibilityLabel).toMatch(/readiness .*, load /);
    week.forEach((d, i) => {
      const date = addDays(start, i);
      if (d === null && date > lastDay().day) expect(screen.getByTestId(`week-gap-${date}`)).toHaveTextContent(/: still to come$/);
    });
    const index = week.findIndex((d) => d !== null);
    await fireEvent.press(screen.getByTestId(`week-day-${index}`));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/', params: { day: addDays(start, index) } });
  });

  it('gives each empty block its own reason', async () => {
    const start = weekStart(lastDay().day);
    const monday = days.find((d) => d.day === start);
    if (monday === undefined) throw new Error('fixture week');
    const index = days.indexOf(monday);
    const latest = { ...lastDay(), load: { ...lastDay().load, value: null, reason: 'low-coverage' }, loadSoFar: 4.2 };
    const list = [
      ...days.slice(0, index),
      { ...monday, readinessCalibrating: true, load: { ...monday.load, value: null, reason: 'no-data' } },
      ...days.slice(index + 2, -1),
      latest,
    ];
    await render(withAppData(<LoadWeekScreen />, 'en', { days: list }));
    expect(screen.getByTestId(`week-gap-${start}`)).toHaveTextContent(/^Mo: load: no data, readiness calibrating$/);
    expect(screen.getByTestId(`week-gap-${addDays(start, 1)}`)).toHaveTextContent(/^Tu: no data$/);
    expect(screen.getByTestId(`week-gap-${latest.day}`)).toHaveTextContent(/: load still open, 20 so far$/);
    await fireEvent.press(screen.getByTestId('week-info'));
    expect(screen.getByText(/each line on its own scale/)).toBeTruthy();
  });

  it('goes to the previous week and opens the explanation', async () => {
    const start = weekStart(lastDay().day);
    await render(withAppData(<LoadScreen />));
    await fireEvent.press(screen.getByTestId('range-week'));
    await fireEvent.press(screen.getByTestId('range-earlier'));
    expect(screen.getByText(`Week ${isoWeekNumber(addDays(start, -7))}`)).toBeTruthy();
    expect(screen.getByTestId('trend-total')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('week-info'));
    expect(within(screen.getByTestId('week-about')).getByText('About this week')).toBeTruthy();
  });
});

describe('training trend rows', () => {
  it('the steps screen shows brisk and vigorous minutes', async () => {
    const last = lastDay();
    const list = [...days.slice(0, -1), { ...last, cadence: { algo: 'cadence.minute@1', briskMin: 34, vigorousMin: 12, measuredMin: 960 } }];
    await render(withAppData(<StepsScreen />, 'en', { days: list }));
    expect(screen.getByTestId('steps-cadence-brisk')).toHaveTextContent(/^100\+ steps a minute34\s*min$/);
    expect(screen.getByTestId('steps-cadence-vigorous')).toHaveTextContent(/^130\+ steps a minute12\s*min$/);
    expect(screen.getByTestId('steps-cadence-measured')).toHaveTextContent('Out of 960 minutes with step data');
    await fireEvent.press(screen.getByTestId('steps-cadence-name'));
    expect(screen.getByText("Counted from the band's step counter, minute by minute. The thresholds are rules of thumb for adults; your pace may differ.")).toBeTruthy();
    await render(withAppData(<StepsScreen />, 'en', { days }));
    expect(screen.queryByTestId('steps-cadence')).toBeNull();
  });

  it('the steps screen shows moving minutes and says how they are counted', async () => {
    const last = lastDay();
    const list = [...days.slice(0, -1), { ...last, moving: { algo: 'moving.motion3m@1', minutes: 85, measuredMin: 910 } }];
    await render(withAppData(<StepsScreen />, 'en', { days: list }));
    expect(screen.getByTestId('steps-moving-minutes')).toHaveTextContent(/^85\s*min$/);
    expect(screen.getByTestId('steps-moving-measured')).toHaveTextContent('Out of 910 awake minutes with movement data');
    await fireEvent.press(screen.getByTestId('steps-moving-name'));
    expect(screen.getByText('Walking, housework, cycling and other movement, not only brisk steps.')).toBeTruthy();
    await render(withAppData(<StepsScreen />, 'nl', { days: list }));
    expect(screen.getByText('Beweegminuten')).toBeTruthy();
    await render(withAppData(<StepsScreen />, 'en', { days }));
    expect(screen.queryByTestId('steps-moving')).toBeNull();
  });

  it('confirming a possible workout twice saves it once', async () => {
    const last = lastDay();
    const start = last.start + 10 * 3_600;
    const possible = { start, end: start + 1_200, zoneSeconds: [0, 0, 1_200, 0, 0, 0], avgHr: 140, maxHr: 150, source: 'auto' as const, label: null, trigger: 'hr' as const, possible: true };
    let finish: (id: number) => void = () => undefined;
    const saveActivity = jest.fn(() => new Promise<number>((resolve) => (finish = resolve)));
    await render(withAppData(<LoadScreen />, 'en', { days: [...days.slice(0, -1), { ...last, workouts: [possible] }], activities: [], saveActivity }));
    const confirm = screen.getByTestId(`entry-w:${start}-confirm`);
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    expect(saveActivity).toHaveBeenCalledTimes(1);
    finish(7);
  });

  it('a possible workout shows its label and confirm action', async () => {
    const last = lastDay();
    const start = last.start + 10 * 3_600;
    const possible = { start, end: start + 1_200, zoneSeconds: [0, 0, 1_200, 0, 0, 0], avgHr: 140, maxHr: 150, source: 'auto' as const, label: null, trigger: 'hr' as const, possible: true };
    const saveActivity = jest.fn(async () => 7);
    await render(withAppData(<LoadScreen />, 'en', { days: [...days.slice(0, -1), { ...last, workouts: [possible] }], activities: [], saveActivity }));
    const row = screen.getByTestId(`entry-w:${start}`);
    expect(within(row).getByText('Possible workout')).toBeTruthy();
    await fireEvent.press(within(row).getByTestId(`entry-w:${start}-confirm`));
    expect(saveActivity).toHaveBeenCalledWith({ source: 'auto', detectedStart: start, type: 'other', start, end: start + 1_200, paused: [], note: null });
    await render(withAppData(<LoadScreen />, 'en', { days: [...days.slice(0, -1), { ...last, workouts: [{ ...possible, possible: false, trigger: 'hr+motion' as const }] }], activities: [] }));
    expect(screen.queryByText('Possible workout')).toBeNull();
  });
});

describe('training trend cards', () => {
  const trendDays = (state: 'building' | 'steady' | 'easing', fatigue: number) =>
    trainingDays(Array.from({ length: 100 }, () => ({ dose: 300, trend: { reason: null, fatigue, fitness: 300, state } })));

  it('the trend card shows building, steady or easing', async () => {
    await render(withAppData(<LoadScreen />, 'en', { days: trendDays('building', 420) }));
    const card = screen.getByTestId('card-load-trend');
    expect(within(card).getByText('Building')).toBeTruthy();
    expect(within(card).getByText('Your last 7 days are above your 6-week level.')).toBeTruthy();
    expect(screen.getByTestId('load-trend-short')).toHaveTextContent('Last 7 days');
    expect(screen.getByTestId('load-trend-long')).toHaveTextContent('Last 6 weeks');
    expect(JSON.stringify(card)).not.toContain(loadFromSum(420).toFixed(1));
    expect(JSON.stringify(card)).not.toMatch(/per day/);
    expect(screen.getByTestId('load-trend-chart')).toBeTruthy();
    expect(within(card).getByText('Today')).toBeTruthy();
    await render(withAppData(<LoadScreen />, 'nl', { days: trendDays('easing', 200) }));
    expect(within(screen.getByTestId('card-load-trend')).getByText('Afbouwen')).toBeTruthy();
    await render(withAppData(<LoadScreen />, 'en', { days: trendDays('steady', 300) }));
    expect(within(screen.getByTestId('card-load-trend')).getByText('Steady')).toBeTruthy();
  });

  it('the trend card says how long calibrating takes', async () => {
    const days16 = trainingDays(Array.from({ length: 16 }, () => ({ dose: 200 })));
    await render(withAppData(<LoadScreen />, 'en', { days: days16 }));
    const card = within(screen.getByTestId('card-load-trend'));
    expect(card.getByText('Calibrating')).toBeTruthy();
    expect(card.getByText('Load trend compares your last 7 days with your last 6 weeks, so it needs 4 weeks of wear first. You have 15 full days.')).toBeTruthy();
    expect(screen.getByTestId('load-trend-progress').props.accessibilityLabel).toBe('15 of 28 days');
    expect(screen.getByTestId('load-trend-expected')).toHaveTextContent(/^From /);
    expect(screen.queryByTestId('load-trend-so-far')).toBeNull();
    expect(screen.queryByTestId('load-trend-chart')).toBeNull();
    expect(JSON.stringify(screen.getByTestId('card-load-trend'))).not.toMatch(/per day/);
  });

  it('the trend card waits with the chart until the trend has a week of days', async () => {
    const fresh = trainingDays(
      Array.from({ length: 40 }, (_, i) => ({ dose: 300, trend: i >= 37 ? { reason: null, fatigue: 320, fitness: 300, state: 'steady' as const } : { reason: 'needs-history' } })),
    );
    for (const [language, text] of [
      ['en', 'The chart starts once the trend has 7 days. It has 3.'],
      ['nl', 'De grafiek begint zodra de trend 7 dagen heeft. Hij heeft er 3.'],
    ] as const) {
      await render(withAppData(<LoadScreen />, language, { days: fresh }));
      expect(screen.getByTestId('load-trend-state')).toHaveTextContent(language === 'en' ? 'Steady' : 'Stabiel');
      expect(screen.queryByTestId('load-trend-chart')).toBeNull();
      expect(screen.getByTestId('load-trend-chart-soon')).toHaveTextContent(text);
    }
  });

  it('the trend card has no injury or risk wording', async () => {
    for (const language of ['en', 'nl'] as const) {
      await render(withAppData(<LoadScreen />, language, { days: trendDays('building', 420) }));
      await fireEvent.press(screen.getByTestId('load-trend-name'));
      const text = JSON.stringify(screen.getByTestId('card-load-trend')) + JSON.stringify(screen.getByTestId('load-trend-sheet'));
      expect(text).not.toMatch(/injury|risk|blessure|risico/i);
      expect(text).not.toMatch(/per day|per dag/);
      expect(screen.getByTestId('load-trend-sheet-basis')).toHaveTextContent(language === 'en' ? 'Based on: Kontro 2025; Calvert 1976' : 'Gebaseerd op: Kontro 2025; Calvert 1976');
    }
  });

  it('the recovery card shows the personal trend without an age rating', async () => {
    const days10 = trainingDays(Array.from({ length: 10 }, (_, i) => ({ dose: 200, events: [event(0, 172, 20 + 2 * i, 40 + i)] })).map((d) => d));
    const withStops = days10.map((d) => ({ ...d, hrRecovery: { algo: 'hrr.post-effort@1', events: (d.hrRecovery?.events ?? []).map((e) => ({ ...e, stopT: d.start + 3_600 })) } }));
    await render(withAppData(<RecoveryScreen />, 'en', { days: withStops }));
    const card = screen.getByTestId('card-hr-recovery');
    expect(within(card).getByText(/^Quicker than (in|on) /)).toBeTruthy();
    expect(within(card).getByText('The first 3 of your last 8 hard efforts dropped 26 bpm on average in 1 minute, the last 3 36 bpm. Less than 8 bpm apart counts as the same, because one reading easily varies that much.')).toBeTruthy();
    expect(screen.getByTestId('hrr-after1')).toHaveTextContent(/38\s*bpm/);
    expect(screen.getByTestId('hrr-after1')).toHaveTextContent(/172 to 134/);
    expect(screen.getByTestId('hrr-after2')).toHaveTextContent(/49\s*bpm/);
    expect(JSON.stringify(card)).not.toMatch(/\bage\b|for your age|mortality|risk/i);
    await fireEvent.press(screen.getByTestId('hrr-name'));
    expect(screen.getByTestId('hrr-sheet-basis')).toHaveTextContent('Based on: Fecchio 2019; Mongin 2023');
    expect(screen.getByTestId('hrr-sheet-average')).toHaveTextContent(/31/);
  });

  it('the recovery card shows the curve but no comparison between three and five efforts', async () => {
    const four = trainingDays([20, 40, 20, 40].map((drop) => ({ dose: 200, events: [event(0, 172, drop, 45)] })));
    const withStops = four.map((d) => ({ ...d, hrRecovery: { algo: 'hrr.post-effort@1', events: (d.hrRecovery?.events ?? []).map((e) => ({ ...e, stopT: d.start + 3_600 })) } }));
    await render(withAppData(<RecoveryScreen />, 'en', { days: withStops }));
    const card = within(screen.getByTestId('card-hr-recovery'));
    expect(card.getByText('Your latest reading')).toBeTruthy();
    expect(card.queryByText(/Quicker|Slower/)).toBeNull();
    expect(card.getByTestId('hrr-chart')).toBeTruthy();
    expect(card.getByTestId('hrr-progress').props.accessibilityLabel).toBe('4 of 6 efforts');
    await fireEvent.press(card.getByTestId('hrr-name'));
    expect(screen.getByTestId('hrr-sheet-average')).toHaveTextContent(/30 bpm/);
  });

  it('the recovery card says what it needs before the first reading', async () => {
    await render(withAppData(<RecoveryScreen />, 'en', { days: trainingDays([{ dose: 200 }, { dose: 200 }]) }));
    const card = within(screen.getByTestId('card-hr-recovery'));
    expect(card.getByText('No reading yet')).toBeTruthy();
    expect(card.getByText('At least 3 minutes in zone 4 or 5.')).toBeTruthy();
    const one = trainingDays([{ dose: 200 }, { dose: 200 }]);
    const last1 = one[1];
    if (last1 === undefined) throw new Error('day');
    const withOne = [one[0] ?? last1, { ...last1, hrRecovery: { algo: 'hrr.post-effort@1', events: [event(last1.start + 3_600, 172, 28, 41)] } }];
    await render(withAppData(<RecoveryScreen />, 'en', { days: withOne }));
    expect(within(screen.getByTestId('card-hr-recovery')).getByText('Your first reading')).toBeTruthy();
    expect(screen.getByTestId('hrr-progress').props.accessibilityLabel).toBe('1 of 6 efforts');
  });
});

describe('possible workouts in counts', () => {
  it('the evening review leaves possible workouts out', async () => {
    const last = lastDay();
    const start = last.start + 10 * 3_600;
    const base = { start, end: start + 1_200, zoneSeconds: [0, 0, 1_200, 0, 0, 0], avgHr: 140, maxHr: 150, source: 'auto' as const, label: null };
    const possibleDays = [...days.slice(0, -1), { ...last, workouts: [{ ...base, trigger: 'hr' as const, possible: true }] }];
    await render(withAppData(<EveningReview />, 'en', { days: possibleDays, activities: [] }));
    expect(screen.queryByTestId('behaviour-workouts')).toBeNull();
    await render(withAppData(<EveningReview />, 'en', { days: [...days.slice(0, -1), { ...last, workouts: [{ ...base, trigger: 'hr+cadence' as const, possible: false }] }], activities: [] }));
    expect(screen.getByTestId('behaviour-workouts')).toBeTruthy();
  });
});

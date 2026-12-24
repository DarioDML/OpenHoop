import type { DayRecord, StrengthSession } from '@openhoop/core';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import { NO_FEELING_LOGS } from '@/data/feelingFirst';
import { addDays, weekStart } from '@/data/derived';
import { caloriesForDay } from '@/data/energyDerived';
import { activeMinutesOf } from '@/data/healthspanDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import { isLoadDay, loadTargetBand, periodStats } from '@/data/activityDerived';
import { aimAt, daysOnTarget, isoWeekNumber } from '@/data/loadDerived';
import { formatLoad, toDisplayLoad } from '@/lib/loadDisplay';
import type { Profile } from '@/data/types';
import { defaultUserData, type UserData } from '@/data/userData';
import { formatNumber } from '@/lib/format';

import { FIXTURE_NOW, withAppData } from './support/appData';
import { expectNoRawLoadScale, treeText } from './support/loadScale';

let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import TrainingScreen from '@/app/(tabs)/training';

const days = createFixtureDays(FIXTURE_NOW);
const PROFILE: Profile = { birthYear: 1990, maxHeartRate: null };
const BODY: UserData = { ...defaultUserData(), onboardingDone: true, heightCm: 180, weightKg: 80, sex: 'male' };

function lastDay(list: readonly DayRecord[] = days): DayRecord {
  const day = list[list.length - 1];
  if (day === undefined) throw new Error('fixture');
  return day;
}

function strengthSession(day: DayRecord): StrengthSession {
  const startedAt = day.start + 17 * 3600;
  return {
    id: 5,
    templateId: null,
    name: 'Upper body',
    day: day.day,
    startedAt,
    endedAt: startedAt + 40 * 60,
    sessionRpe: null, motionCursor: null, tombstones: [],
    exercises: [],
    sets: [
      { id: 51, sessionId: 5, doneAt: startedAt + 300, exerciseKey: 'lib:bench', exerciseName: 'Bench press', muscle: 'chest', reps: 8, weightKg: 60, rpe: null, source: 'manual', detected: null },
      { id: 52, sessionId: 5, doneAt: startedAt + 600, exerciseKey: 'lib:bench', exerciseName: 'Bench press', muscle: 'chest', reps: 8, weightKg: 60, rpe: null, source: 'manual', detected: null },
    ],
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
});

describe('Training tab, Day', () => {
  it('shows the range bar and every Day card in board order', async () => {
    await render(withAppData(<TrainingScreen />, 'en', { userData: BODY, profile: PROFILE }));
    for (const id of [
      'range-bar',
      'ring-load-detail',
      'load-target-pill',
      'load-ready',
      'load-zones',
      'steps-card',
      'calories-tile',
      'training-hr',
      'hr-min',
      'hr-max',
      'hr-avg',
      'training-active-minutes',
      'hrr-summary',
      'card-load-trend',
      'load-history',
      'training-strength',
      'load-level',
    ]) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    expectNoRawLoadScale([treeText(screen.toJSON())]);
  });

  it('opens the Load target, steps, calories, recovery and strength pages', async () => {
    await render(withAppData(<TrainingScreen />, 'en', { userData: BODY, profile: PROFILE }));
    await fireEvent.press(screen.getByTestId('load-target-pill'));
    expect(router.push).toHaveBeenLastCalledWith('/training/target');
    await fireEvent.press(screen.getByTestId('load-target-card'));
    expect(router.push).toHaveBeenLastCalledWith('/training/target');
    await fireEvent.press(screen.getByTestId('steps-card'));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(router.push).toHaveBeenLastCalledWith('/training/steps');
    await fireEvent.press(screen.getByTestId('calories-tile'));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(router.push).toHaveBeenLastCalledWith('/training/calories');
    await fireEvent.press(screen.getByTestId('hrr-summary'));
    expect(router.push).toHaveBeenLastCalledWith('/training/recovery');
    await fireEvent.press(screen.getByTestId('training-strength'));
    expect(router.push).toHaveBeenLastCalledWith('/strength');
  });

  it('shows the resting and active calorie split on the calories tile', async () => {
    const estimate = caloriesForDay(lastDay(), BODY, 80, PROFILE).estimate;
    if (estimate === null) throw new Error('fixture has no estimate');
    await render(withAppData(<TrainingScreen />, 'en', { userData: BODY, profile: PROFILE }));
    expect(screen.getByTestId('calories-total')).toHaveTextContent(`${formatNumber(estimate.totalKcal, 0, 'en')} kcal`);
    expect(screen.getByTestId('calories-estimate')).toHaveTextContent('Estimate');
    expect(screen.getByTestId('calories-tile').props.accessibilityLabel).toMatch(/^Calories, [\d,.]+ kcal, Estimate$/);
    expect(screen.getByTestId('calories-split')).toHaveTextContent(`resting ${formatNumber(estimate.restingKcal, 0, 'en')} + active ${formatNumber(estimate.activeKcal, 0, 'en')}`);
  });

  it('lists a strength session of the day among the activities and opens its summary', async () => {
    const day = lastDay();
    await render(withAppData(<TrainingScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [strengthSession(day)] } }, day.start + 20 * 3600));
    const row = screen.getByTestId('entry-s:5');
    expect(within(row).getByText('Upper body')).toBeTruthy();
    expect(within(row).getByText(/2 sets/)).toBeTruthy();
    await fireEvent.press(row);
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/strength/summary', params: { id: '5' } });
    expect(screen.getByTestId('training-strength')).toHaveTextContent(/1 session this week · 40 min/);
  });

  it('captions a band workout that is the same lifting session and counts it once', async () => {
    const day = [...days].reverse().find((d) => d.workouts.some((w) => w.source === 'auto'));
    if (day === undefined) throw new Error('fixture has no detected workout');
    const workout = day.workouts.find((w) => w.source === 'auto');
    if (workout === undefined) throw new Error('fixture');
    mockParams = { day: day.day };
    const session = { ...strengthSession(day), startedAt: workout.start, endedAt: workout.end };
    await render(withAppData(<TrainingScreen />, 'nl', { strength: { customExercises: [], templates: [], sessions: [session] } }));
    expect(screen.getByTestId(`entry-w:${workout.start}`)).toHaveTextContent(/Zelfde sessie als Upper body/);
    expect(screen.getByTestId('entry-s:5')).toBeTruthy();
  });

  it('says today only on the calendar day and names the viewed week on a past day', async () => {
    const latest = lastDay();
    const view = await render(withAppData(<TrainingScreen />, 'en', {}, latest.start + 12 * 3600));
    expect(screen.getByTestId('training-hr-link')).toHaveTextContent(/00:00 – now/);
    expect(screen.getByTestId('training-active-minutes')).toHaveTextContent(/ today · .* this week/);
    expect(screen.getByTestId('training-strength')).toHaveTextContent(/this week/);
    const past = days[days.length - 9];
    if (past === undefined) throw new Error('fixture');
    mockParams = { day: past.day };
    await view.rerender(withAppData(<TrainingScreen />, 'en', {}, latest.start + 12 * 3600));
    expect(screen.getByTestId('training-hr-link')).toHaveTextContent(/00:00 – 24:00/);
    expect(screen.getByTestId('training-active-minutes')).not.toHaveTextContent(/today|this week/);
    expect(screen.getByTestId('training-strength')).toHaveTextContent(/that week/);
  });

  it('counts active minutes over the whole week of a past day, like Strength', async () => {
    const latest = lastDay();
    const past = [...days].reverse().find((d) => d.day < weekStart(latest.day) && addDays(weekStart(d.day), 6) !== d.day && weekStart(d.day) !== d.day);
    if (past === undefined) throw new Error('fixture');
    const start = weekStart(past.day);
    let week = 0;
    for (let d = start; d <= addDays(start, 6); d = addDays(d, 1)) week += activeMinutesOf(days.find((r) => r.day === d) ?? null) ?? 0;
    mockParams = { day: past.day };
    await render(withAppData(<TrainingScreen />, 'en', {}, latest.start + 12 * 3600));
    expect(screen.getByTestId('training-active-minutes')).toHaveTextContent(`· ${week} that week (aim 150–300)`, { exact: false });
  });

  it('does not call the latest synced day today once the calendar has moved on', async () => {
    const latest = lastDay();
    await render(withAppData(<TrainingScreen />, 'en', {}, latest.start + 36 * 3600));
    expect(screen.getByTestId('training-hr-link')).toHaveTextContent(/00:00 – 24:00/);
  });

  it('words the ready card for a past day and takes its usual range up to that day', async () => {
    const latest = lastDay();
    const index = days.length - 6;
    const past = days[index];
    if (past === undefined) throw new Error('fixture');
    mockParams = { day: past.day };
    await render(withAppData(<TrainingScreen />, 'en', {}, latest.start + 12 * 3600));
    const card = screen.getByTestId('load-ready');
    expect(card).not.toHaveTextContent(/today/i);
    expect(screen.queryByTestId('load-ready-basis')).toBeNull();
    expect(card).not.toHaveTextContent(/Ready to perform/);
    const usual = loadTargetBand(days.slice(0, index + 1));
    if (usual === null) throw new Error('the fixture has no usual range');
    expect(screen.getByTestId('load-usual-range')).toHaveTextContent(`${formatLoad(usual.low, 'en')}–${formatLoad(usual.high, 'en')}`, { exact: false });
  });

  it.each([
    ['en', 'Readiness was high that day', 'Ready to perform'],
    ['nl', 'Die dag was je paraatheid hoog', 'Klaar om te presteren'],
  ] as const)('titles a good past day as that day, and today as today (%s)', async (language, was, now) => {
    const latest = lastDay();
    const noon = latest.start + 12 * 3600;
    const good = days.map((d) => ({ ...d, readiness: { ...d.readiness, value: 80, reason: null } }));
    const past = good[good.length - 6];
    if (past === undefined) throw new Error('fixture');
    mockParams = { day: past.day };
    const view = await render(withAppData(<TrainingScreen />, language, { days: good }, noon));
    expect(within(screen.getByTestId('load-ready')).getByText(was)).toBeTruthy();
    await view.unmount();
    mockParams = { day: latest.day };
    await render(withAppData(<TrainingScreen />, language, { days: good }, noon));
    expect(within(screen.getByTestId('load-ready')).getByText(now)).toBeTruthy();
  });

  it('drops the distance to go from the header pill on a past day', async () => {
    const latest = lastDay();
    const index = days.length - 6;
    const aim = aimAt(days, index, NO_FEELING_LOGS);
    const past = days[index];
    if (past === undefined || aim === null) throw new Error('fixture');
    const low = days.map((d, i) => (i === index ? { ...d, load: { ...d.load, value: Math.max(0.5, aim.low - 2), reason: null } } : d));
    mockParams = { day: past.day };
    await render(withAppData(<TrainingScreen />, 'en', { days: low }, latest.start + 12 * 3600));
    expect(screen.getByTestId('load-target-pill-text')).toHaveTextContent(/^Target \d+–\d+$/);
  });

  it('words the ready card for a past day in Dutch', async () => {
    const latest = lastDay();
    const past = days[days.length - 6];
    if (past === undefined) throw new Error('fixture');
    mockParams = { day: past.day };
    await render(withAppData(<TrainingScreen />, 'nl', {}, latest.start + 12 * 3600));
    expect(screen.getByTestId('load-ready')).not.toHaveTextContent(/vandaag/i);
  });

  it('opens the activity pillar from the active minutes', async () => {
    await render(withAppData(<TrainingScreen />));
    await fireEvent.press(screen.getByTestId('training-active-minutes'));
    expect(router.push).toHaveBeenLastCalledWith('/health/body-age?sheet=pillar&id=activity');
  });

  it('shows a past day from ?day= and keeps it in the heart-rate link', async () => {
    const past = days[days.length - 3];
    if (past === undefined) throw new Error('fixture');
    mockParams = { day: past.day };
    await render(withAppData(<TrainingScreen />));
    expect(screen.getByTestId('hr-min')).toHaveTextContent(new RegExp(past.heartRate.min === null ? '–' : formatNumber(past.heartRate.min, 0, 'en')));
    await fireEvent.press(screen.getByTestId('training-hr-link'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/health/heart-rate', params: { day: past.day } });
  });
});

describe('Training tab, Week and longer', () => {
  it('shows the week number, chart and day blocks on Week, as the old weekly overview did', async () => {
    mockParams = { range: 'week' };
    await render(withAppData(<TrainingScreen />));
    const start = weekStart(lastDay().day);
    expect(screen.getByTestId('week-title')).toHaveTextContent(`Week ${isoWeekNumber(start)}`);
    expect(screen.getByTestId('week-chart')).toBeTruthy();
    expect(screen.getByTestId('week-blocks')).toBeTruthy();
    expect(screen.getByTestId('week-day-0')).toBeTruthy();
    expect(screen.queryByTestId('ring-load-detail')).toBeNull();
    await fireEvent.press(screen.getByTestId('week-day-0'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/', params: { day: start } });
  });

  it('keeps the 7-day Load stats of the old 1W trends on Week', async () => {
    mockParams = { range: 'week' };
    await render(withAppData(<TrainingScreen />));
    const start = weekStart(lastDay().day);
    const startIndex = days.findIndex((d) => d.day >= start);
    const week = days.slice(startIndex).filter((d) => d.day <= addDays(start, 6));
    const stats = periodStats(week);
    const target = daysOnTarget(days, startIndex, startIndex + week.length, NO_FEELING_LOGS);
    expect(screen.getByTestId('trend-avg-value')).toHaveTextContent(String(toDisplayLoad(stats.load ?? 0)));
    expect(screen.getByTestId('trend-peak-value')).toHaveTextContent(String(toDisplayLoad(stats.peakLoad?.value ?? 0)));
    expect(screen.getByTestId('trend-ontarget-value')).toHaveTextContent(`${target.on}/${target.measured}`);
    expect(screen.getByTestId('trend-ontarget-note')).toBeTruthy();
    const total = week.reduce((sum, d) => sum + (d.load.value === null ? 0 : toDisplayLoad(d.load.value)), 0);
    expect(screen.getByTestId('trend-total-value')).toHaveTextContent(String(total));
    expect(screen.getByTestId('trend-loaddays')).toHaveTextContent(`${week.filter((d) => isLoadDay(d)).length} of ${week.length} days were load days.`);
    expect(screen.queryByTestId('week-summary')).toBeNull();
    expect(screen.getAllByText(/load days/).length).toBe(1);
    expect(screen.getByTestId('week-legend')).toHaveTextContent(`Readiness (%) · avg ${Math.round(stats.readiness ?? 0)}`, { exact: false });
    expectNoRawLoadScale([treeText(screen.toJSON())]);
  });

  it('shows the Load and readiness lines with the four tiles on Month', async () => {
    mockParams = { range: 'month' };
    await render(withAppData(<TrainingScreen />));
    expect(screen.getByTestId('trend-chart')).toBeTruthy();
    expect(screen.getByTestId('trend-legend')).toBeTruthy();
    for (const id of ['trend-avg', 'trend-peak', 'trend-ontarget', 'trend-total', 'trend-loaddays']) expect(screen.getByTestId(id)).toBeTruthy();
    expectNoRawLoadScale([treeText(screen.toJSON())]);
  });

  it('switches from Day to 6M with the range bar', async () => {
    await render(withAppData(<TrainingScreen />));
    await fireEvent.press(screen.getByTestId('range-6m'));
    expect(screen.getByTestId('trend-chart')).toBeTruthy();
    expect(screen.queryByTestId('load-ready')).toBeNull();
  });
});

describe('Training tab without data', () => {
  it('gives a reason instead of cards when there are no days', async () => {
    await render(withAppData(<TrainingScreen />, 'en', { days: [] }));
    expect(screen.getByTestId('training-empty')).toHaveTextContent(/No data yet/);
    expect(screen.getByTestId('range-bar')).toBeTruthy();
  });

  it('gives the same reason on Week and Month when there are no days', async () => {
    mockParams = { range: 'week' };
    const view = await render(withAppData(<TrainingScreen />, 'en', { days: [] }));
    expect(screen.getByTestId('week-empty')).toBeTruthy();
    mockParams = { range: 'month' };
    await view.rerender(withAppData(<TrainingScreen />, 'en', { days: [] }));
    expect(screen.getByTestId('trends-empty')).toBeTruthy();
  });

  it('renders every range with one day only and says the target is calibrating', async () => {
    const one = [lastDay()];
    await render(withAppData(<TrainingScreen />, 'en', { days: one }));
    expect(screen.getByTestId('ring-load-detail')).toBeTruthy();
    expect(screen.getByTestId('load-target-pill-text')).toHaveTextContent('Your target appears after a few days of load');
    expect(screen.getByTestId('hrr-summary')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('range-week'));
    expect(screen.getByTestId('week-blocks')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('range-month'));
    expect(screen.getByTestId('trends-few')).toHaveTextContent('There are 1 days of data. The rest follows as you keep wearing the band.');
    const only = one[0];
    if (only === undefined || only.load.value === null) throw new Error('fixture day has no load');
    expect(screen.getByTestId('trend-avg-value')).toHaveTextContent(String(toDisplayLoad(only.load.value)));
    expect(screen.getByTestId('trend-peak-value')).toHaveTextContent(String(toDisplayLoad(only.load.value)));
    expect(screen.getByTestId('trend-loaddays')).toHaveTextContent(`${isLoadDay(only) ? 1 : 0} of 1 days were load days.`);
  });

  it('says a day without a record has no data and still offers the range bar', async () => {
    const gapDay = addDays(lastDay().day, -1);
    const list = days.filter((d) => d.day !== gapDay);
    mockParams = { day: gapDay };
    await render(withAppData(<TrainingScreen />, 'en', { days: list }));
    expect(screen.getByTestId('training-day-none')).toBeTruthy();
    expect(screen.getByTestId('range-bar')).toBeTruthy();
  });

  it('shows the Dutch Day without leftover English labels', async () => {
    await render(withAppData(<TrainingScreen />, 'nl', { userData: BODY, profile: PROFILE }));
    expect(screen.getByTestId('calories-split')).toHaveTextContent(/^rust .+ \+ actief .+$/);
    expect(screen.getByTestId('training-active-minutes')).toHaveTextContent(/Actieve minuten/);
  });
});

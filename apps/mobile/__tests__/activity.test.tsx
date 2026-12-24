import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import {
  achievements,
  effectiveMaxHr,
  formatElapsed,
  liveZone,
  parseActivityType,
  parseDecimal,
  parseDayParam,
  parseIndexParam,
  parseWholeNumber,
  periodStats,
  periodWindows,
  resolveWorkout,
  stepsStats,
  trendOf,
} from '@/data/activityDerived';
import { mergeSteps, stepsForDay } from '@/data/activityDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import { defaultHealthConnectState } from '@/data/healthConnectState';
import { defaultUserData } from '@/data/userData';
import { defaultPlan } from '@/data/weeklyPlan';

import { FIXTURE_NOW, withAppData } from './support/appData';

let mockParams: Record<string, string> = {};

jest.mock('@/lib/platform', () => ({ isIos: jest.fn(() => false) }));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import AddActivityScreen from '@/app/activity/add';
import ActivityDetailsScreen from '@/app/activity/details';
import LiveActivityScreen from '@/app/activity/live';
import StartActivityScreen from '@/app/activity/start';
import LoadScreen from '@/app/(tabs)/training';
import LoadTargetScreen from '@/app/training/target';
import WeekReviewScreen from '@/app/week/index';
import { MonthReviewScreen as MonthlyReportScreen } from './support/weekReview';
import PlanSetupScreen from '@/app/week/setup';
import AchievementsScreen from '@/app/you/achievements';
import EditProfileScreen from '@/app/you/edit';
import ProfileScreen from '@/app/you/index';
import ProgressScreen from '@/app/you/progress';
import StepsScreen from '@/app/training/steps';

const days = createFixtureDays(FIXTURE_NOW);

beforeEach(() => {
  mockParams = {};
  jest.clearAllMocks();
});

describe('activityDerived', () => {
  it('validates route params', () => {
    const withWorkout = days.find((d) => d.workouts.length > 0);
    expect(withWorkout).toBeDefined();
    expect(parseDayParam('nope', days)).toBeNull();
    expect(parseDayParam(['2026-11-25'], days)).toBeNull();
    expect(parseDayParam('1999-01-01', days)).toBeNull();
    expect(parseIndexParam('-1', 3)).toBeNull();
    expect(parseIndexParam('3', 3)).toBeNull();
    expect(parseIndexParam('2', 3)).toBe(2);
    expect(resolveWorkout(days, withWorkout?.day, '99')).toBeNull();
    expect(resolveWorkout(days, withWorkout?.day, '0')?.workout).toBe(withWorkout?.workouts[0]);
    expect(parseActivityType('<script>')).toBe('other');
    expect(parseActivityType('running')).toBe('running');
  });

  it('computes live zones from the heart-rate reserve', () => {
    const ref = { rest: 50, max: 190 };
    expect(liveZone(105, ref)).toBeNull();
    expect(liveZone(106, ref)).toBe(1);
    expect(liveZone(134, ref)).toBe(2);
    expect(liveZone(162, ref)).toBe(4);
    expect(liveZone(176, ref)).toBe(5);
    expect(liveZone(150, { ...ref, zoneFloors: [100, 120, 140, 160, 180] })).toBe(3);
    expect(liveZone(150, { rest: 190, max: 50 })).toBeNull();
    expect(effectiveMaxHr({ birthYear: null, maxHeartRate: 185 }, 2026)).toBe(185);
    expect(effectiveMaxHr({ birthYear: 1996, maxHeartRate: null }, 2026)).toBeCloseTo(187);
  });

  it('parses numbers strictly', () => {
    expect(parseWholeNumber('182')).toBe(182);
    expect(parseWholeNumber('18x')).toBeNull();
    expect(parseDecimal('72,5')).toBe(72.5);
    expect(parseDecimal('72.555')).toBeNull();
  });

  it('formats elapsed time', () => {
    expect(formatElapsed(65)).toBe('01:05');
    expect(formatElapsed(3725)).toBe('1:02:05');
  });

  it('compares periods and flags trends', () => {
    const { current, previous } = periodWindows(days, 7);
    expect(current).toHaveLength(7);
    expect(previous).toHaveLength(7);
    expect(periodStats(current).days).toBe(7);
    expect(trendOf(10, 10)).toBe('stable');
    expect(trendOf(12, 10)).toBe('up');
    expect(trendOf(8, 10)).toBe('down');
  });

  it('derives steps statistics and achievements from real days', () => {
    const stats = stepsStats(days.slice(-7), 8000);
    expect(stats.daysWithData).toBe(7);
    expect(stats.goalDays).not.toBeNull();
    expect(stepsStats(days.slice(-7), null).goalDays).toBeNull();
    const list = achievements(days);
    expect(list.every((a) => a.unlocked === a.current >= a.target)).toBe(true);
    expect(achievements([]).some((a) => a.unlocked)).toBe(false);
  });
});

describe('load screens', () => {
  it('shows the real load, zones and workouts on /load', async () => {
    await render(withAppData(<LoadScreen />));
    const latest = days[days.length - 1];
    expect(screen.getByTestId('hr-max')).toBeTruthy();
    expect(screen.getByText(/^Time in each heart-rate zone/)).toBeTruthy();
    expect(screen.getByTestId('load-zone-1')).toBeTruthy();
    expect(screen.getByTestId('calories-tile').props.accessibilityLabel).toBe('Calories');
    if (latest && latest.workouts.length > 0) expect(screen.getByTestId(`entry-w:${latest.workouts[0]?.start}`)).toBeTruthy();
    else expect(screen.getByText('No workouts on this day.')).toBeTruthy();
  });

  it('shows the target, trends and week screens', async () => {
    await render(withAppData(<LoadTargetScreen />));
    expect(screen.getByTestId('target-advice')).toBeTruthy();
    expect(screen.queryByTestId('not-built-activities')).toBeNull();
    await fireEvent.press(screen.getByTestId('target-start'));
    expect(router.push).toHaveBeenCalledWith('/activity/start');
  });

  it('switches trend ranges', async () => {
    mockParams = { range: 'month' };
    await render(withAppData(<LoadScreen />));
    expect(screen.getByTestId('trend-avg')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('range-6m'));
    expect(screen.getByTestId('trends-few')).toBeTruthy();
  });

  it('renders the weekly overview', async () => {
    mockParams = { range: 'week' };
    await render(withAppData(<LoadScreen />));
    expect(screen.getByTestId('week-title')).toBeTruthy();
    expect(screen.getByTestId('week-load-0', { includeHiddenElements: true })).toBeTruthy();
  });
});

describe('activity screens', () => {
  it('filters the activity list and rejects unknown types', async () => {
    await render(withAppData(<AddActivityScreen />));
    await fireEvent.changeText(screen.getByTestId('activity-search'), 'yoga');
    expect(screen.getByTestId('activity-type-yoga')).toBeTruthy();
    expect(screen.queryByTestId('activity-type-running')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('activity-search'), 'zzzz');
    expect(screen.getByTestId('activity-none')).toBeTruthy();
  });

  it('starts an activity with a validated type', async () => {
    mockParams = { type: 'running' };
    await render(withAppData(<StartActivityScreen />));
    expect(screen.getByTestId('start-type').props.children).toBe('Running');
    expect(screen.getByTestId('start-gps')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('start-begin'));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/activity/gps', params: expect.objectContaining({ type: 'running', start: '1' }) });
  });

  it('shows live heart rate and the zone', async () => {
    mockParams = { type: 'running' };
    const startLive = jest.fn(async () => undefined);
    const stopLive = jest.fn(async () => undefined);
    await render(
      withAppData(<LiveActivityScreen />, 'en', {
        live: { active: true, heartRate: 150, lastRrMs: 400, updatedAt: 1 },
        profile: { birthYear: null, maxHeartRate: 200 },
        startLive,
        stopLive,
      }),
    );
    expect(screen.getByTestId('live-hr')).toBeTruthy();
    expect(screen.getByTestId('live-hr')).toHaveTextContent(/150/);
    expect(screen.getByText('Zone 2')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('live-begin'));
    await waitFor(() => expect(startLive).toHaveBeenCalled());
    await fireEvent(screen.getByTestId('live-stop'), 'longPress');
    await waitFor(() => expect(stopLive).toHaveBeenCalled());
    expect(await screen.findByTestId('live-short')).toBeTruthy();
  });

  it('names custom zones on the live screen instead of the reserve', async () => {
    mockParams = { type: 'running' };
    await render(
      withAppData(<LiveActivityScreen />, 'en', {
        live: { active: true, heartRate: 150, lastRrMs: 400, updatedAt: 1 },
        profile: { birthYear: null, maxHeartRate: 200, zoneMode: 'custom', zoneFloors: [100, 120, 140, 160, 180] },
      }),
    );
    expect(screen.getByText('Your custom zones start at 100 · 120 · 140 · 160 · 180 bpm')).toBeTruthy();
    expect(screen.getByText('Zone 3')).toBeTruthy();
    expect(screen.queryByText(/heart rate reserve/)).toBeNull();
  });

  it('shows the real workout on the details screen', async () => {
    const withWorkout = days.find((d) => d.workouts.length > 0);
    const workout = withWorkout?.workouts[0];
    mockParams = { day: withWorkout?.day ?? '', index: '0' };
    await render(withAppData(<ActivityDetailsScreen />));
    expect(screen.getByTestId('detail-avg')).toBeTruthy();
    expect(screen.getByTestId('detail-avg')).toHaveTextContent(new RegExp(String(workout?.avgHr)));
  });

  it('does not crash on invalid details params', async () => {
    mockParams = { day: 'x', index: '9' };
    await render(withAppData(<ActivityDetailsScreen />));
    expect(screen.getByText('Activity not found')).toBeTruthy();
  });
});

describe('steps', () => {
  it('shows today steps and asks for a goal when none is set', async () => {
    await render(withAppData(<StepsScreen />));
    expect(screen.getByTestId('steps-today')).toBeTruthy();
    expect(screen.getByTestId('steps-set-goal')).toBeTruthy();
  });

  it('lets band steps win and fills only days without band steps from Health Connect', () => {
    const last = days[days.length - 1];
    const previous = days[days.length - 2];
    if (last === undefined || previous === undefined) throw new Error('fixture');
    const gap = { ...previous, steps: null };
    const imported = [
      { day: '2020-01-01', steps: 4_000, origins: [] },
      { day: gap.day, steps: 5_000, origins: ['com.phone'] },
      { day: last.day, steps: 1, origins: ['com.phone'] },
    ];
    const merged = mergeSteps([gap, last], imported);
    expect(merged.map((entry) => [entry.day, entry.steps, entry.source])).toEqual([
      ['2020-01-01', 4_000, 'healthConnect'],
      [gap.day, 5_000, 'healthConnect'],
      [last.day, last.steps, 'band'],
    ]);
    expect(stepsForDay(gap, imported)).toEqual({ day: gap.day, steps: 5_000, source: 'healthConnect', origins: ['com.phone'] });
    expect(stepsForDay(last, imported).source).toBe('band');
    expect(stepsForDay({ ...last, steps: null }, []).source).toBeNull();
  });

  it('shows steps from Health Connect on a day without band steps, labelled with the app', async () => {
    const shown = days.map((day, index) => (index === days.length - 1 ? { ...day, steps: null } : day));
    const today = shown[shown.length - 1]?.day ?? '';
    const healthConnect = {
      availability: 'available' as const,
      granted: [],
      syncing: false,
      state: { ...defaultHealthConnectState(), steps: [{ day: today, steps: 6_543, origins: ['com.sec.android.app.shealth'] }] },
    };
    await render(withAppData(<StepsScreen />, 'en', { days: shown, healthConnect }));
    expect(screen.getByText(/^6\D?543$/).props.testID).toBe('steps-today');
    expect(screen.getByTestId('steps-today-source').props.children).toBe('From Health Connect (Samsung Health)');
    expect(screen.getByTestId('steps-hc-days')).toHaveTextContent(/^Raw\. Days from Health Connect: 1\./);
  });

  it('shows goal progress when a goal is set', async () => {
    await render(withAppData(<StepsScreen />, 'en', { userData: { ...defaultUserData(), stepsGoal: 8000 } }));
    expect(screen.queryByTestId('steps-set-goal')).toBeNull();
    expect(screen.getByTestId('steps-goal-days')).toBeTruthy();
  });
});

describe('plan', () => {
  it('shows a call to action without a plan', async () => {
    await render(withAppData(<WeekReviewScreen />));
    expect(screen.getByTestId('plan-empty')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('plan-cta'));
    expect(router.push).toHaveBeenCalledWith('/week/setup');
  });

  it('shows progress against the plan', async () => {
    await render(withAppData(<WeekReviewScreen />, 'en', { userData: { ...defaultUserData(), weeklyPlan: { ...defaultPlan(null), goals: ['loadDays', 'sleepScore'] } } }));
    expect(screen.getByTestId('plan-goal-loadDays')).toBeTruthy();
    expect(screen.getByTestId('plan-goal-sleepScore')).toBeTruthy();
  });

  it('saves the plan through updateUserData', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<PlanSetupScreen />, 'en', { updateUserData }));
    await fireEvent.press(screen.getByTestId('plan-load-days-plus'));
    await fireEvent.press(screen.getByTestId('plan-save'));
    await waitFor(() => expect(updateUserData).toHaveBeenCalledWith({ weeklyPlan: { ...defaultPlan(null), loadDays: 4 } }));
  });

  it('raises the weekly strength minutes in steps of 15 for the Home week card', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<PlanSetupScreen />, 'en', { updateUserData }));
    await fireEvent.press(screen.getByTestId('plan-strength-plus'));
    await fireEvent.press(screen.getByTestId('plan-strength-plus'));
    await fireEvent.press(screen.getByTestId('plan-save'));
    await waitFor(() => expect(updateUserData).toHaveBeenCalledWith({ weeklyPlan: { ...defaultPlan(null), strengthMinutes: defaultPlan(null).strengthMinutes + 30 } }));
  });

  it('builds the weekly and monthly reports from real days', async () => {
    await render(withAppData(<WeekReviewScreen />));
    expect(screen.getByTestId('report-readiness')).toBeTruthy();
    expect(screen.getByTestId('report-loaddays')).toBeTruthy();
    await render(withAppData(<MonthlyReportScreen />));
    expect(screen.getAllByTestId('report-readiness').length).toBeGreaterThan(0);
  });

  it('is honest when there are too few days', async () => {
    await render(withAppData(<WeekReviewScreen />, 'en', { days: days.slice(-2) }));
    expect(screen.getByTestId('report-few')).toBeTruthy();
    expect(screen.queryByTestId('report-readiness')).toBeNull();
  });
});

describe('profile', () => {
  it('shows the name and initial from user data', async () => {
    await render(withAppData(<ProfileScreen />, 'en', { userData: { ...defaultUserData(), name: 'Sam' } }));
    expect(screen.getByTestId('profile-edit')).toHaveTextContent(/Sam/);
    expect(screen.getByTestId('profile-initial').props.children).toBe('S');
    await render(withAppData(<ProgressScreen />, 'en', { userData: { ...defaultUserData(), name: 'Sam' } }));
    expect(screen.getByTestId('life-nights')).toBeTruthy();
  });

  it('does not invent a name', async () => {
    await render(withAppData(<ProfileScreen />));
    expect(screen.queryByTestId('profile-initial')).toBeNull();
    expect(screen.getByText('No name set')).toBeTruthy();
  });

  it('lists achievements computed from the data', async () => {
    await render(withAppData(<AchievementsScreen />));
    expect(screen.getByTestId('ach-nights-7')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Locked' }));
    expect(screen.queryByTestId('ach-nights-7-never')).toBeNull();
    expect(screen.queryAllByText('Unlocked').filter((n) => n.props.accessibilityRole !== 'tab' && n.parent?.props.accessibilityRole !== 'tab')).toHaveLength(0);
  });

  it('rejects invalid profile input and saves valid input', async () => {
    const updateUserData = jest.fn(async () => true);
    const updateProfile = jest.fn(async () => undefined);
    await render(withAppData(<EditProfileScreen />, 'en', { updateUserData, updateProfile }));
    await fireEvent.changeText(screen.getByTestId('profile-height-input'), '20');
    await fireEvent.press(screen.getByTestId('profile-save'));
    await waitFor(() => expect(screen.getByTestId('profile-invalid')).toBeTruthy());
    expect(updateUserData).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('profile-height-input'), '180');
    await fireEvent.changeText(screen.getByTestId('profile-weight-input'), '72,5');
    await fireEvent.changeText(screen.getByTestId('profile-birth-input'), '1990');
    await fireEvent.changeText(screen.getByTestId('profile-maxhr-input'), '190');
    await fireEvent.press(screen.getByTestId('profile-save'));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ birthYear: 1990, birthDate: null, maxHeartRate: 190, restingHeartRate: null, zoneMode: 'auto', zoneFloors: null }));
    expect(updateUserData).toHaveBeenCalledWith({ name: null, heightCm: 180, weightKg: 72.5, sex: null, stepsGoal: null, goals: [] });
  });
});

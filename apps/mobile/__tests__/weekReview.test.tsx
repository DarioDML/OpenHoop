import type { StrengthSession } from '@openhoop/core';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { NO_FEELING_LOGS } from '@/data/feelingFirst';
import { createFixtureDays } from '@/data/fixtureSource';
import type { Language } from '@/data/types';
import { defaultUserData } from '@/data/userData';
import { defaultPlan, planWeek, type PlanInput, type WeeklyPlan } from '@/data/weeklyPlan';

import { FIXTURE_NOW, withAppData, type AppDataOverrides } from './support/appData';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockSetParams = jest.fn();
let mockWindow = { width: 412, height: 915, scale: 2, fontScale: 1 };

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), replace: (href: unknown) => mockReplace(href), setParams: (params: unknown) => mockSetParams(params), back: jest.fn(), canGoBack: () => true },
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

import WeekReviewScreen from '@/app/week/index';
import WeekSetupScreen from '@/app/week/setup';

const days = createFixtureDays(FIXTURE_NOW);
const plan: WeeklyPlan = { ...defaultPlan(null), goals: ['loadDays', 'sleepScore', 'strength'] };
const withPlan: AppDataOverrides = { userData: { ...defaultUserData(), weeklyPlan: plan } };

const LAST_SUNDAY = '2026-11-22';

function pastWeek(input: Partial<PlanInput>, target: WeeklyPlan = plan) {
  return planWeek(target, { days, sessions: [], activities: [], steps: [], logs: NO_FEELING_LOGS, today: LAST_SUNDAY, nowS: FIXTURE_NOW.getTime() / 1000, tzOffsetS: 0, closed: true, ...input });
}

function oneShort(): WeeklyPlan {
  const done = pastWeek({});
  const count = (goal: 'loadDays' | 'sleepScore'): number => done.goals.find((g) => g.goal === goal)?.done ?? 0;
  return { ...plan, loadDays: count('loadDays') + 1, sleepNights: count('sleepScore') + 1 };
}

async function show(overrides: AppDataOverrides = withPlan, language: Language = 'en'): Promise<void> {
  await render(withAppData(<WeekReviewScreen />, language, overrides));
}

beforeEach(() => {
  mockParams = {};
  mockPush.mockClear();
  mockReplace.mockClear();
  mockSetParams.mockClear();
  mockWindow = { width: 412, height: 915, scale: 2, fontScale: 1 };
});

describe('Week review, Week range', () => {
  it('offers only Week and Month', async () => {
    await show();
    expect(screen.getByTestId('range-week')).toBeTruthy();
    expect(screen.getByTestId('range-month')).toBeTruthy();
    for (const range of ['day', '6m', 'year']) expect(screen.queryByTestId(`range-${range}`)).toBeNull();
    expect(screen.getByTestId('app-header-title')).toHaveTextContent('Week review');
  });

  it('shows the plan goals, then the weekly report cards', async () => {
    await show();
    for (const goal of ['loadDays', 'sleepScore', 'strength']) expect(screen.getByTestId(`plan-goal-${goal}`)).toBeTruthy();
    expect(screen.getByTestId('plan-summary')).toHaveTextContent(/of 3/);
    expect(screen.getByTestId('plan-left')).toBeTruthy();
    expect(screen.getByTestId('plan-coach')).toBeTruthy();
    expect(screen.getByTestId('weekly-report')).toBeTruthy();
    for (const card of ['report-verdict', 'report-balance', 'report-bedtimes', 'report-readiness', 'report-load', 'report-sleep', 'report-plan', 'report-row-readiness', 'report-loaddays']) {
      expect(screen.getByTestId(card)).toBeTruthy();
    }
    expect(screen.queryByTestId('monthly-report')).toBeNull();
    expect(screen.queryByTestId('plan-link-weekly')).toBeNull();
    expect(screen.queryByTestId('plan-link-monthly')).toBeNull();
    expect(screen.getByTestId('plan-link-week')).toBeTruthy();
  });

  it('opens set-up from the edit button', async () => {
    await show();
    await fireEvent.press(screen.getByTestId('week-edit'));
    expect(mockPush).toHaveBeenCalledWith('/week/setup');
  });

  it('shares the weekly report from the header', async () => {
    await show();
    expect(screen.queryByTestId('report-share-sheet-send')).toBeNull();
    await fireEvent.press(screen.getByTestId('week-share'));
    expect(screen.getByTestId('report-share-sheet-send')).toBeTruthy();
    expect(within(screen.getByTestId('report-share-sheet')).getByText(/^OpenHoop · Weekly report · /)).toBeTruthy();
  });

  it('shows the set-up prompt without a plan, and still the report', async () => {
    await show({ userData: defaultUserData() });
    expect(screen.getByTestId('plan-empty')).toBeTruthy();
    expect(screen.queryByTestId('week-edit')).toBeNull();
    await fireEvent.press(screen.getByTestId('plan-cta'));
    expect(mockPush).toHaveBeenCalledWith('/week/setup');
    expect(screen.getByTestId('report-balance')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('report-plan'));
    expect(mockPush).toHaveBeenCalledWith('/week/setup');
  });

  it('reads a finished week when stepping back', async () => {
    await show();
    await fireEvent.press(screen.getByTestId('range-earlier'));
    expect(screen.getByTestId('plan-days')).toHaveTextContent('Week finished');
    expect(screen.getByTestId('plan-summary-label')).toHaveTextContent('goals met');
    expect(screen.queryByTestId('plan-left')).toBeNull();
    expect(screen.queryByTestId('plan-coach')).toBeNull();
    expect(screen.getByTestId('report-plan')).toHaveTextContent(/That week, Monday to Sunday$/);
  });

  it('closes a past week that ended one short: no live states and no partial dot', async () => {
    const short = oneShort();
    await show({ userData: { ...defaultUserData(), weeklyPlan: short } });
    await fireEvent.press(screen.getByTestId('range-earlier'));
    const goals = screen.getByTestId('plan-goals');
    expect(within(goals).queryByText('On track')).toBeNull();
    expect(within(goals).queryByText(/more day|more night|to go|min left/)).toBeNull();
    for (const goal of ['loadDays', 'sleepScore']) {
      expect(screen.getByTestId(`plan-state-${goal}`)).toHaveTextContent('Missed');
      expect(screen.queryByTestId(`plan-dots-${goal}-6-partial`)).toBeNull();
    }
    expect(screen.getByTestId('plan-summary')).toHaveTextContent(`${pastWeek({}, short).met} of 3`);
  });

  it('counts the same goals in the plan tile as in the header for a past week without its Sunday', async () => {
    const start = Date.UTC(2026, 10, 22, 10) / 1000;
    const session: StrengthSession = { id: 1, templateId: null, name: 'Legs', day: LAST_SUNDAY, startedAt: start, endedAt: start + 95 * 60, sessionRpe: null, motionCursor: null, tombstones: [], exercises: [], sets: [] };
    const noSunday = days.filter((d) => d.day !== LAST_SUNDAY);
    const strength = { customExercises: [], templates: [], sessions: [session] };
    const met = pastWeek({ days: noSunday, sessions: [session] }).met;
    await show({ ...withPlan, days: noSunday, strength });
    await fireEvent.press(screen.getByTestId('range-earlier'));
    expect(screen.getByTestId('plan-state-strength')).toHaveTextContent('Reached');
    expect(screen.getByTestId('plan-summary')).toHaveTextContent(`${met} of 3`);
    expect(screen.getByTestId('report-plan')).toHaveTextContent(new RegExp(`^Plan${met}/3`));
  });

  it('keeps sharing after stepping back', async () => {
    await show();
    await fireEvent.press(screen.getByTestId('range-earlier'));
    await fireEvent.press(screen.getByTestId('week-share'));
    expect(screen.getByTestId('report-share-sheet-send')).toBeTruthy();
  });

  it('names the true span of the report on a Wednesday', async () => {
    await show();
    expect(screen.getByTestId('range-label')).toHaveTextContent('23 – 29 Nov');
    expect(screen.getByTestId('report-verdict-cap')).toHaveTextContent('Last 7 recorded days · 19–25 Nov');
  });

  it('opens the weekly overview on the Training Week range', async () => {
    await show();
    await fireEvent.press(screen.getByTestId('plan-link-week'));
    expect(mockPush).toHaveBeenCalledWith('/training?range=week');
  });
});

describe('Week review ?range= landings', () => {
  it('opens the monthly report from ?range=month, clears it and lands again', async () => {
    mockParams = { range: 'month' };
    const view = await render(withAppData(<WeekReviewScreen />, 'en', withPlan));
    expect(screen.getByTestId('monthly-report')).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ range: undefined });

    mockParams = {};
    await view.rerender(withAppData(<WeekReviewScreen />, 'en', withPlan));
    await fireEvent.press(screen.getByTestId('range-week'));
    expect(screen.getByTestId('weekly-report')).toBeTruthy();

    mockParams = { range: 'month' };
    await view.rerender(withAppData(<WeekReviewScreen />, 'en', withPlan));
    expect(screen.getByTestId('monthly-report')).toBeTruthy();
  });

  it('opens the goals from ?range=week', async () => {
    mockParams = { range: 'week' };
    await show();
    expect(screen.getByTestId('plan-goal-loadDays')).toBeTruthy();
  });
});

describe('Week review, Month range', () => {
  it('shows the five pages of the monthly report', async () => {
    await show();
    await fireEvent.press(screen.getByTestId('range-month'));
    expect(screen.getByTestId('monthly-report')).toBeTruthy();
    expect(screen.queryByTestId('weekly-report')).toBeNull();
    expect(screen.queryByTestId('plan-goal-loadDays')).toBeNull();
    for (const page of [1, 2, 3, 4, 5]) expect(screen.getByTestId(`report-page-${page}`)).toBeTruthy();
    expect(screen.getByTestId('report-page-label')).toHaveTextContent(/^Page 1 of 5 · /);
    for (const page of [2, 3, 4, 5]) {
      await fireEvent.press(screen.getByTestId('report-next'));
      expect(screen.getByTestId('report-page-label')).toHaveTextContent(new RegExp(`^Page ${page} of 5 · `));
    }
    expect(screen.getByTestId('report-done')).toBeTruthy();
  });

  it('names the span of the monthly report and hides Edit, which belongs to the goals', async () => {
    await show();
    await fireEvent.press(screen.getByTestId('range-month'));
    expect(screen.queryByTestId('week-edit')).toBeNull();
    expect(screen.getByTestId('report-page-label')).toHaveTextContent('Page 1 of 5 · Last 30 recorded days · 27 Oct – 25 Nov');
  });

  it('shares the monthly report', async () => {
    await show();
    await fireEvent.press(screen.getByTestId('range-month'));
    await fireEvent.press(screen.getByTestId('week-share'));
    expect(screen.getByTestId('report-share-sheet-send')).toBeTruthy();
    expect(within(screen.getByTestId('report-share-sheet')).getByText(/^OpenHoop · Monthly report · /)).toBeTruthy();
  });
});

describe('Week review without much data', () => {
  it('explains an empty history in both ranges and still offers set-up', async () => {
    await show({ days: [], userData: defaultUserData() });
    expect(screen.getByTestId('week-none')).toBeTruthy();
    expect(screen.getByTestId('plan-empty')).toBeTruthy();
    expect(screen.queryByTestId('week-share')).toBeNull();
    await fireEvent.press(screen.getByTestId('range-month'));
    expect(screen.getByTestId('week-none')).toBeTruthy();
  });

  it('shows the goals at zero under the empty-history card', async () => {
    await show({ ...withPlan, days: [] });
    expect(screen.getByTestId('week-none')).toBeTruthy();
    expect(screen.getByTestId('plan-goal-loadDays')).toBeTruthy();
    expect(screen.getByTestId('plan-count-loadDays')).toHaveTextContent(/^0\//);
    expect(screen.getByTestId('plan-count-strength')).toHaveTextContent(/^0\//);
  });

  it('keeps the goals and says a report needs more days with one day only', async () => {
    const one = days.slice(-1);
    await show({ ...withPlan, days: one });
    expect(screen.getByTestId('plan-goal-loadDays')).toBeTruthy();
    expect(screen.getByTestId('report-few')).toHaveTextContent(/only 1 day/);
    expect(screen.queryByTestId('week-share')).toBeNull();
    await fireEvent.press(screen.getByTestId('range-month'));
    expect(screen.getByTestId('report-few')).toBeTruthy();
  });
});

describe('Week review at 360 dp and font scale 1.3', () => {
  it('renders in Dutch', async () => {
    mockWindow = { width: 360, height: 780, scale: 3, fontScale: 1.3 };
    await show(withPlan, 'nl');
    expect(screen.getByTestId('app-header-title')).toHaveTextContent('Weekterugblik');
    expect(screen.getByTestId('range-week')).toBeTruthy();
    expect(screen.getByTestId('week-edit')).toBeTruthy();
    expect(screen.getByTestId('week-share')).toBeTruthy();
    expect(screen.getByTestId('plan-goal-loadDays')).toBeTruthy();
    expect(screen.getByTestId('report-balance')).toBeTruthy();
    const title = screen.getByTestId('app-header-title');
    expect(title.props.numberOfLines).toBe(1);
    expect(title.props.adjustsFontSizeToFit).toBe(true);
    expect(title.props.minimumFontScale).toBe(0.7);
    expect(screen.getByTestId('battery-chip')).toBeTruthy();
  });
});

describe('Week set-up', () => {
  it('returns to the Week review after saving', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<WeekSetupScreen />, 'en', { updateUserData }));
    await fireEvent.press(screen.getByTestId('plan-save'));
    await new Promise((resolve) => setImmediate(resolve));
    expect(mockReplace).toHaveBeenCalledWith('/week?range=week');
  });
});

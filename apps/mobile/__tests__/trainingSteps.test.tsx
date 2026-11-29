import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import { addDays, weekStart } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';
import { defaultUserData } from '@/data/userData';
import { clampTarget } from '@/data/weeklyPlan';

import { FIXTURE_NOW, withAppData } from './support/appData';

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

import StepsScreen from '@/app/training/steps';

const days = createFixtureDays(FIXTURE_NOW);
const latest = days[days.length - 1]?.day ?? '';

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
});

describe('Training › Steps', () => {
  it('uses the shared range bar with Week and Month, opening on Week', async () => {
    await render(withAppData(<StepsScreen />));
    expect(screen.getByTestId('range-week')).toBeTruthy();
    expect(screen.getByTestId('range-month')).toBeTruthy();
    expect(screen.queryByTestId('range-day')).toBeNull();
    const start = weekStart(latest);
    for (let i = 0; i < 7; i++) {
      const day = addDays(start, i);
      if (day <= latest) expect(screen.getByTestId(`steps-week-${day}`)).toBeTruthy();
    }
    await fireEvent.press(screen.getByTestId('range-month'));
    expect(screen.queryByTestId('steps-week')).toBeNull();
    expect(screen.getByTestId('steps-days-title')).toHaveTextContent('This month');
  });

  it('edits an existing steps goal in place with the plan stepper', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<StepsScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, stepsGoal: 8000 }, updateUserData }));
    expect(screen.getByTestId('steps-goal-value')).toHaveTextContent('8000');
    await fireEvent.press(screen.getByTestId('steps-goal-plus'));
    expect(updateUserData).toHaveBeenLastCalledWith({ stepsGoal: 8500 });
    await fireEvent.press(screen.getByTestId('steps-goal-minus'));
    expect(updateUserData).toHaveBeenLastCalledWith({ stepsGoal: 7500 });
  });

  it('shows a stored goal as it is and rounds only on a tap', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<StepsScreen />, 'en', { userData: { ...defaultUserData(), stepsGoal: 8250 }, updateUserData }));
    expect(screen.getByTestId('steps-goal-value')).toHaveTextContent('8250');
    expect(updateUserData).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('steps-goal-plus'));
    expect(updateUserData).toHaveBeenLastCalledWith({ stepsGoal: clampTarget('steps', 8750) });
  });

  it('keeps the goal inside the plan limits', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<StepsScreen />, 'en', { userData: { ...defaultUserData(), stepsGoal: 1000 }, updateUserData }));
    expect(screen.getByTestId('steps-goal-minus').props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(screen.getByTestId('steps-goal-plus'));
    expect(updateUserData).toHaveBeenLastCalledWith({ stepsGoal: 1500 });
  });

  it('sends a missing goal to the profile instead of inventing one', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<StepsScreen />, 'en', { userData: { ...defaultUserData(), stepsGoal: null }, updateUserData }));
    expect(screen.queryByTestId('steps-goal-plus')).toBeNull();
    expect(screen.getByTestId('steps-goal-row')).toHaveTextContent(/Set one in your profile/);
    await fireEvent.press(screen.getByTestId('steps-set-goal'));
    expect(router.push).toHaveBeenLastCalledWith('/you/edit');
    expect(updateUserData).not.toHaveBeenCalled();
  });

  it('highlights the viewed day in the week bars', async () => {
    const past = days[days.length - 2];
    if (past === undefined) throw new Error('fixture');
    mockParams = { day: past.day };
    await render(withAppData(<StepsScreen />));
    expect(screen.getByTestId(`steps-week.bar.${past.day}`)).toHaveStyle({ borderWidth: 2 });
    expect(screen.getByTestId(`steps-week.bar.${days[days.length - 1]?.day ?? ''}`)).not.toHaveStyle({ borderWidth: 2 });
  });

  it('shows a past day from ?day=', async () => {
    const past = days[days.length - 2];
    if (past === undefined) throw new Error('fixture');
    mockParams = { day: past.day };
    await render(withAppData(<StepsScreen />));
    expect(screen.getByTestId('steps-today')).toHaveTextContent(String(past.steps));
  });

  it('renders with one day and with no days', async () => {
    const one = days.slice(-1);
    const view = await render(withAppData(<StepsScreen />, 'en', { days: one }));
    expect(screen.getByTestId('steps-ring')).toBeTruthy();
    await view.rerender(withAppData(<StepsScreen />, 'en', { days: [] }));
    expect(screen.getByTestId('steps-today-none')).toBeTruthy();
    expect(screen.getByTestId('steps-set-goal')).toBeTruthy();
  });
});

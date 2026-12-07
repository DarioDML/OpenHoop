import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useState, type ReactNode } from 'react';

import { addDays } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';
import type { Language } from '@/data/types';
import { defaultUserData, type UserData } from '@/data/userData';
import { defaultPlan } from '@/data/weeklyPlan';

import { FIXTURE_NOW, withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), setParams: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import HomeScreen from '@/app/(tabs)/index';
import BriefScreen from '@/app/brief';

const days = createFixtureDays(FIXTURE_NOW);
const last = days[days.length - 1];
if (last === undefined) throw new Error('the fixture has no days');
const today = last.day;
const ill: UserData = { ...defaultUserData(), onboardingDone: true, journal: { [addDays(today, -1)]: { 'feeling-ill': true } } };
const saved = jest.fn();

function Stateful({ screen: Screen, language }: { screen: () => ReactNode; language: Language }) {
  const [userData, setUserData] = useState(ill);
  const updateUserData = async (patch: Partial<UserData>): Promise<boolean> => {
    saved(patch);
    setUserData((current) => ({ ...current, ...patch }));
    return true;
  };
  return withAppData(<Screen />, language, { userData, updateUserData });
}

beforeEach(() => {
  saved.mockClear();
  const now = new Date(FIXTURE_NOW);
  now.setHours(9, 0, 0, 0);
  jest.useFakeTimers({ now, doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  jest.useRealTimers();
});

const sheet = () => within(screen.getByTestId('easy-sheet'));

describe('an easy day on screen', () => {
  it('changes only the words of the brief card on Today', async () => {
    await render(<Stateful screen={HomeScreen} language="en" />);
    expect(screen.getByTestId('card-brief-text')).toHaveTextContent(/^You logged feeling ill, so keep today easy, day 1 of 3\./);
  });

  it('marks no goal met on Today when easy days leave nothing to reach', async () => {
    const userData: UserData = { ...ill, weeklyPlan: { ...defaultPlan(null), goals: ['loadDays'] } };
    await render(withAppData(<HomeScreen />, 'en', { userData }));
    expect(screen.getByTestId('week-load')).toHaveTextContent('0 of 0');
    expect(screen.queryByTestId('week-load-seal')).toBeNull();
  });

  it('opens the why from the first line of the plan', async () => {
    await render(<Stateful screen={BriefScreen} language="en" />);
    expect(screen.queryByTestId('easy-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('line-feeling'));
    expect(sheet().getByText('Why today is easy')).toBeTruthy();
    expect(sheet().getByText('How you feel comes first')).toBeTruthy();
    expect(sheet().getByText(/^You logged feeling ill on Tue,? 24 Nov\. For three days the advice stays easy/)).toBeTruthy();
    expect(sheet().getByText(/^Wed,? 25 Nov, today$/)).toBeTruthy();
    expect(sheet().getAllByText('Easy')).toHaveLength(3);
    expect(within(sheet().getByTestId('easy-day-2026-11-28')).getByText('Usual advice')).toBeTruthy();
    expect(sheet().getByTestId('easy-readiness')).toHaveTextContent(/Readiness stays as measured.*it is not changed\./);
    expect(sheet().getByTestId('easy-means')).toHaveTextContent(/What easy means.*Walking and stretching fit\./);
    expect(sheet().getByText('Ends the easy days now. Your journal entry stays.')).toBeTruthy();
    expect(sheet().getByText('A suggestion, not medical advice. See a doctor if you get worse.')).toBeTruthy();
  });

  it('ends the easy days with I feel well again, and Undo brings them back', async () => {
    await render(<Stateful screen={BriefScreen} language="en" />);
    await fireEvent.press(screen.getByTestId('line-feeling'));
    await act(async () => {
      await fireEvent.press(sheet().getByTestId('easy-well'));
    });
    expect(saved).toHaveBeenLastCalledWith({ feelingWellDay: today });
    expect(sheet().getByText('Easy days ended')).toBeTruthy();
    expect(sheet().getByText('Glad you feel better')).toBeTruthy();
    expect(sheet().getByText(/Your journal entry for Tue,? 24 Nov stays\.$/)).toBeTruthy();
    expect(screen.queryByTestId('line-feeling')).toBeNull();

    await act(async () => {
      await fireEvent.press(sheet().getByTestId('easy-undo'));
    });
    expect(saved).toHaveBeenLastCalledWith({ feelingWellDay: null });
    expect(sheet().getByText('Why today is easy')).toBeTruthy();
    expect(screen.getByTestId('line-feeling')).toBeTruthy();
  });

  it('closes from Done', async () => {
    await render(<Stateful screen={BriefScreen} language="en" />);
    await fireEvent.press(screen.getByTestId('line-feeling'));
    await act(async () => {
      await fireEvent.press(sheet().getByTestId('easy-well'));
    });
    await fireEvent.press(sheet().getByTestId('easy-done'));
    expect(screen.queryByTestId('easy-sheet')).toBeNull();
  });

  it('speaks Dutch', async () => {
    await render(<Stateful screen={BriefScreen} language="nl" />);
    await fireEvent.press(screen.getByTestId('line-feeling'));
    expect(sheet().getByText('Waarom vandaag rustig is')).toBeTruthy();
    expect(sheet().getByText('Ik voel me weer goed')).toBeTruthy();
  });
});

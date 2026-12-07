import type { DayRecord, SetAsideItem } from '@openhoop/core';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import { addDays } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';
import type { Language } from '@/data/types';

import { withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), setParams: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import HistoryScreen from '@/app/you/history';

const template = createFixtureDays()[0];

function steps(from: string, length: number, count: number | null = 5000): DayRecord[] {
  if (template === undefined) throw new Error('no fixture day');
  return Array.from({ length }, (_, index) => ({ ...template, day: addDays(from, index), steps: count }));
}

const gappy = [...steps('2027-01-01', 5), ...steps('2027-03-01', 5)];

async function show(days: DayRecord[], language: Language = 'en'): Promise<void> {
  await render(withAppData(<HistoryScreen />, language, { days }));
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2027, 5, 1, 12), doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('your history', () => {
  it('counts each value against the calendar days, week by week', async () => {
    await show(gappy);
    expect(screen.getByTestId('history-days')).toHaveTextContent('10');
    expect(screen.getByTestId('history-since')).toHaveTextContent('Since Fri 1 Jan 2027');
    expect(screen.getByTestId('history-steps-count')).toHaveTextContent('10 of 64 days');
    expect(screen.getByTestId('history-steps-reason')).toHaveTextContent('No data: 54 days.');
    expect(screen.getByTestId('history-steps-strip').props.accessibilityLabel).toMatch(/^Steps, week by week over 10 weeks: 1 of 1, 4 of 7/);
    expect(screen.getByTestId('history-steps-strip-week-9')).toBeTruthy();
    expect(screen.queryByTestId('history-steps-strip-week-10')).toBeNull();
  });

  it('opens the why sheet for a patchy value, also when its days have no record', async () => {
    await show(gappy);
    await fireEvent.press(screen.getByTestId('history-steps-why'));
    expect(screen.getByTestId('why-sheet')).toBeTruthy();
    expect(screen.queryByTestId('why-open')).toBeNull();
    await fireEvent.press(screen.getByTestId('why-about'));
    expect(screen.queryByTestId('why-sheet')).toBeNull();
  });

  it('opens the why sheet on the day with the reason', async () => {
    await show(steps('2027-01-01', 10, null));
    await fireEvent.press(screen.getByTestId('history-steps-why'));
    expect(screen.getByTestId('why-sheet')).toBeTruthy();
  });

  it('gives no reason line for a full value and no why for a nearly full one', async () => {
    await show(steps('2027-01-01', 20));
    expect(screen.queryByTestId('history-steps-reason')).toBeNull();
    await screen.unmount();
    await show([...steps('2027-01-01', 19), ...steps('2027-01-20', 1, null)]);
    expect(screen.getByTestId('history-steps-reason')).toHaveTextContent('No data: 1 day.');
    expect(screen.queryByTestId('history-steps-why')).toBeNull();
  });

  it('keeps every week of a long history', async () => {
    await show(steps('2025-01-01', 400));
    expect(screen.getByTestId('history-steps-strip-week-57')).toBeTruthy();
  });

  it('links to the set-aside values only when there are some', async () => {
    await show(gappy);
    expect(screen.queryByTestId('history-set-aside')).toBeNull();
    await screen.unmount();
    const aside: SetAsideItem[] = [
      { kind: 'heart-rate', day: '2027-01-01', field: 'min', value: 3, reason: 'heart-rate-out-of-range' },
      { kind: 'heart-rate', day: '2027-01-02', field: 'min', value: 3, reason: 'heart-rate-out-of-range' },
    ];
    await render(withAppData(<HistoryScreen />, 'en', { days: gappy, setAside: aside }));
    expect(screen.getByTestId('history-set-aside')).toHaveTextContent(/Set-aside values.*2 values kept but not counted/);
    await fireEvent.press(screen.getByTestId('history-set-aside'));
    expect(router.push).toHaveBeenCalledWith('/you/set-aside');
    await screen.unmount();
    await render(withAppData(<HistoryScreen />, 'nl', { days: gappy, setAside: aside.slice(0, 1) }));
    expect(screen.getByTestId('history-set-aside')).toHaveTextContent(/1 waarde bewaard maar niet meegeteld/);
  });

  it('says so when there is no history', async () => {
    await show([]);
    expect(screen.getByTestId('history-empty')).toBeTruthy();
  });

  it('reads in Dutch', async () => {
    await show(gappy, 'nl');
    expect(screen.getByTestId('history-steps-count')).toHaveTextContent('10 van 64 dagen');
    expect(screen.getByTestId('history-steps-reason')).toHaveTextContent('Geen data: 54 dagen.');
  });
});

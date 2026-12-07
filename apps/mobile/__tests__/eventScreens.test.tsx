import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { TrainingEvent } from '@/data/event';
import type { Language } from '@/data/types';
import { defaultUserData } from '@/data/userData';

import { withAppData, type AppDataOverrides } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), setParams: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { EventSection } from '@/ui/plan/EventSection';

const event: TrainingEvent = { name: 'Spring run', date: '2027-03-30', goal: 'Finish it' };
const updateUserData = jest.fn(() => Promise.resolve(true));

async function show(stored: TrainingEvent | null, language: Language = 'en', overrides: AppDataOverrides = {}): Promise<void> {
  await render(withAppData(<EventSection />, language, { userData: { ...defaultUserData(), event: stored }, updateUserData, ...overrides }));
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2027, 2, 10, 12), doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
  updateUserData.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('event row in the Week review', () => {
  it('invites to add one when there is none', async () => {
    await show(null);
    expect(screen.getByTestId('event-row-title')).toHaveTextContent('Training for an event?');
    expect(screen.getByTestId('event-row-detail')).toHaveTextContent('Add a name and a date to count down.');
    expect(screen.queryByTestId('event-row-count')).toBeNull();
    expect(screen.queryByTestId('event-note')).toBeNull();
    expect(screen.queryByTestId('event-sheet')).toBeNull();
  });

  it('counts down and says it changes no advice', async () => {
    await show(event);
    expect(screen.getByTestId('event-row-title')).toHaveTextContent('Spring run');
    expect(screen.getByTestId('event-row-detail')).toHaveTextContent('Tue 30 Mar · goal: Finish it');
    expect(screen.getByTestId('event-row-count')).toHaveTextContent('20days to go');
    expect(screen.getByTestId('event-note')).toHaveTextContent(/does not change your advice or scores/);
    expect(screen.getByLabelText('Your event, Spring run, Tue 30 Mar · goal: Finish it, 20 days to go. Edit')).toBeTruthy();
  });

  it('says today on the day itself and over afterwards', async () => {
    await show({ ...event, date: '2027-03-10', goal: null });
    expect(screen.getByTestId('event-row-count')).toHaveTextContent('today');
    await screen.unmount();
    await show({ ...event, date: '2027-03-09', goal: null });
    expect(screen.getByTestId('event-row-detail')).toHaveTextContent('Tue 9 Mar · over');
    expect(screen.queryByTestId('event-row-count')).toBeNull();
    expect(screen.queryByTestId('event-note')).toBeNull();
  });
});

describe('event sheet', () => {
  it('adds an event once it has a name and a day from tomorrow on', async () => {
    await show(null);
    await fireEvent.press(screen.getByTestId('event-row'));
    expect(screen.getByText('Add an event')).toBeTruthy();
    expect(screen.queryByTestId('event-remove')).toBeNull();
    expect(screen.getByTestId('event-save')).toBeDisabled();
    expect(screen.getByTestId('event-date-hint')).toHaveTextContent('Pick a day from tomorrow on.');

    await fireEvent.changeText(screen.getByTestId('event-name'), '  Spring run ');
    expect(screen.getByTestId('event-save')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('event-date'));
    expect(screen.getByTestId('event-day-2027-03-10')).toBeDisabled();
    expect(screen.getByTestId('event-month-prev')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('event-day-2027-03-11'));
    expect(screen.queryByTestId('event-calendar')).toBeNull();
    expect(screen.getByTestId('event-date-hint')).toHaveTextContent('1 day from today.');
    await fireEvent.press(screen.getByTestId('event-save'));
    expect(updateUserData).toHaveBeenCalledWith({ event: { name: 'Spring run', date: '2027-03-11', goal: null } });
    expect(screen.queryByTestId('event-sheet')).toBeNull();
  });

  it('edits the stored event', async () => {
    await show(event);
    await fireEvent.press(screen.getByTestId('event-row'));
    expect(screen.getByTestId('event-name').props.value).toBe('Spring run');
    expect(screen.getByTestId('event-name').props.maxLength).toBe(60);
    expect(screen.getByTestId('event-goal').props.maxLength).toBe(120);
    expect(screen.getByTestId('event-date-hint')).toHaveTextContent('20 days from today.');
    await fireEvent.changeText(screen.getByTestId('event-name'), '   ');
    expect(screen.getByTestId('event-save')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('event-name'), 'Autumn run');
    await fireEvent.changeText(screen.getByTestId('event-goal'), '');
    await fireEvent.press(screen.getByTestId('event-save'));
    expect(updateUserData).toHaveBeenCalledWith({ event: { name: 'Autumn run', date: '2027-03-30', goal: null } });
  });

  it('removes the event', async () => {
    await show(event);
    await fireEvent.press(screen.getByTestId('event-row'));
    expect(screen.queryByTestId('event-cancel')).toBeNull();
    await fireEvent.press(screen.getByTestId('event-remove'));
    expect(updateUserData).toHaveBeenCalledWith({ event: null });
  });

  it('stays open when saving fails', async () => {
    await show(event, 'en', { updateUserData: () => Promise.resolve(false) });
    await fireEvent.press(screen.getByTestId('event-row'));
    await fireEvent.press(screen.getByTestId('event-save'));
    expect(screen.getByTestId('event-sheet')).toBeTruthy();
  });

  it('reads in Dutch', async () => {
    await show(event, 'nl');
    expect(screen.getByTestId('event-row-count')).toHaveTextContent('20dagen te gaan');
    await fireEvent.press(screen.getByTestId('event-row'));
    expect(screen.getByTestId('event-date-hint')).toHaveTextContent('20 dagen vanaf vandaag.');
    expect(screen.getByText('Wat het verandert')).toBeTruthy();
  });
});

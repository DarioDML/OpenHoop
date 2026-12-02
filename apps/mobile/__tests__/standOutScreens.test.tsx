import type { DayRecord } from '@openhoop/core';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { addDays } from '@/data/derived';
import { buildSearchIndex, search } from '@/data/searchIndex';
import { judgeFor } from '@/data/standOut';
import { standOutView } from '@/data/standOutView';
import { defaultUserData, HOME_SECTIONS, parseUserData, serializeUserData } from '@/data/userData';
import { translate } from '@/i18n';

import { withAppData } from './support/appData';
import { FIRST_DAY, standOutDay, usualDays } from './support/standOutDays';

let mockParams: Record<string, string> = {};
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), setParams: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => effect(),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import HomeScreen from '@/app/(tabs)/index';
import BriefScreen from '@/app/brief';
import CustomizeScreen from '@/app/home/customize';
import StoodOutScreen from '@/app/stood-out';

const BEFORE = 31;
const DAY = addDays(FIRST_DAY, BEFORE);
const NOW_S = Math.floor(Date.parse(`${addDays(DAY, 1)}T20:00:00Z`) / 1000);

function daysWith(values: Parameters<typeof standOutDay>[1]): DayRecord[] {
  return [...usualDays(BEFORE), standOutDay(DAY, values), standOutDay(addDays(DAY, 1))];
}

const QUIET = daysWith({});
const LOUD = daysWith({ restingHr: 62, steps: 21_000 });

beforeEach(() => {
  mockParams = {};
  mockPush.mockClear();
});

describe('the What stood out page', () => {
  it('says what stood out, how far, and which values were like your own days', async () => {
    mockParams = { day: DAY };
    await render(withAppData(<StoodOutScreen />, 'en', { days: LOUD }, NOW_S));
    expect(screen.getByTestId('stood-out-headline')).toHaveTextContent('2 values were different from your own days');
    expect(screen.getByTestId('stood-out-strip-restingHr-stood')).toBeTruthy();
    expect(screen.getByTestId('stood-out-strip-hrv-like')).toBeTruthy();
    const rhr = screen.getByTestId('stood-out-row-restingHr');
    expect(within(rhr).getByTestId('stood-out-row-restingHr-delta')).toHaveTextContent(/^\+\d+/);
    expect(screen.getByTestId('stood-out-row-restingHr-rank')).toHaveTextContent(/usual nights\.$/);
    expect(screen.getByTestId('stood-out-like-hrv')).toBeTruthy();
    expect(screen.queryByTestId('stood-out-like-restingHr')).toBeNull();
    await fireEvent.press(rhr);
    expect(mockPush).toHaveBeenCalledWith(`/health/vital/resting-heart-rate?day=${DAY}`);
  });

  it('says plainly when nothing stood out and keeps the same parts', async () => {
    mockParams = { day: DAY };
    await render(withAppData(<StoodOutScreen />, 'en', { days: QUIET }, NOW_S));
    expect(screen.getByTestId('stood-out-headline')).toHaveTextContent('Nothing stood out');
    expect(screen.queryByTestId('stood-out-findings')).toBeNull();
    expect(screen.getByTestId('stood-out-like')).toBeTruthy();
    expect(screen.getByTestId('stood-out-decided')).toBeTruthy();
  });

  it('steps to another day and opens a day from the list of other days', async () => {
    mockParams = { day: addDays(DAY, 1) };
    await render(withAppData(<StoodOutScreen />, 'en', { days: LOUD }, NOW_S));
    await fireEvent.press(screen.getByTestId('day-prev'));
    expect(screen.getByTestId('stood-out-headline')).toHaveTextContent('2 values were different from your own days');
    await fireEvent.press(screen.getByTestId('day-next'));
    const history = screen.getByTestId(`stood-out-history-${DAY}`);
    await fireEvent.press(history);
    expect(screen.getByTestId('stood-out-headline')).toHaveTextContent('2 values were different from your own days');
  });

  it('explains how it is decided in a sheet', async () => {
    mockParams = { day: DAY };
    await render(withAppData(<StoodOutScreen />, 'en', { days: QUIET }, NOW_S));
    await fireEvent.press(screen.getByTestId('stood-out-method'));
    expect(within(screen.getByTestId('stood-out-method-sheet')).getByText(translate('en', 'standOut.how'))).toBeTruthy();
  });

  it('speaks Dutch', async () => {
    mockParams = { day: DAY };
    await render(withAppData(<StoodOutScreen />, 'nl', { days: LOUD }, NOW_S));
    expect(screen.getByTestId('stood-out-headline')).toHaveTextContent('2 waarden weken af van je eigen dagen');
    expect(screen.getAllByText('Viel op').length).toBeGreaterThan(0);
  });
});

describe('What stood out on Today', () => {
  it('is the second section, opens the page on its day and can be hidden', async () => {
    expect(HOME_SECTIONS.slice(0, 2)).toEqual(['brief', 'stoodOut']);
    await render(withAppData(<HomeScreen />, 'en', { days: QUIET }, NOW_S));
    const card = screen.getByTestId('card-stood-out');
    expect(screen.getByTestId('card-stood-out-text')).toHaveTextContent(/^Nothing stood out\./);
    expect(screen.getByTestId('card-stood-out-strip')).toBeTruthy();
    await fireEvent.press(card);
    expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/stood-out' }));
  });

  it('stays away when hidden', async () => {
    const userData = { ...defaultUserData(), onboardingDone: true, homeSections: defaultUserData().homeSections.filter((section) => section !== 'stoodOut') };
    await render(withAppData(<HomeScreen />, 'en', { days: QUIET, userData }, NOW_S));
    expect(screen.queryByTestId('card-stood-out')).toBeNull();
  });

  it('is listed among the sections to show or hide', async () => {
    await render(withAppData(<CustomizeScreen />, 'en', { days: QUIET }, NOW_S));
    expect(screen.getAllByText('What stood out').length).toBeGreaterThan(0);
  });

  it('comes in after the brief for a layout saved before it existed, and stays hidden once hidden', () => {
    const old = { ...JSON.parse(serializeUserData(defaultUserData())), homeSections: ['brief', 'summary', 'dashboard'], homeLayoutVersion: 1 };
    expect(parseUserData(JSON.stringify(old)).homeSections).toEqual(['brief', 'stoodOut', 'summary', 'dashboard']);
    const hidden = { ...old, homeSections: ['brief', 'summary'], homeLayoutVersion: 2 };
    expect(parseUserData(JSON.stringify(hidden)).homeSections).toEqual(['brief', 'summary']);
    const noBrief = { ...old, homeSections: ['summary'], homeLayoutVersion: 1 };
    expect(parseUserData(JSON.stringify(noBrief)).homeSections).toEqual(['stoodOut', 'summary']);
  });
});

describe('the cost after a sync', () => {
  const text = { t: (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) => translate('en', key, params), language: 'en' as const, units: 'metric' as const };

  it('judges each list of days once and each day once, for Today, the brief and the page together', () => {
    const days = daysWith({ restingHr: 62 });
    const judge = judgeFor(days);
    expect(judgeFor(days)).toBe(judge);
    expect(judge.at(BEFORE)).toBe(judge.at(BEFORE));
  });

  it('leaves the other days out on Today and in the brief', () => {
    const days = daysWith({ restingHr: 62 });
    const judge = judgeFor(days);
    const history = jest.spyOn(judge, 'history');
    const quiet = jest.spyOn(judge, 'quiet');
    const view = standOutView({ days, index: BEFORE + 1, journal: {}, questions: null }, text, { history: false });
    expect(view.history).toEqual([]);
    expect(view.quiet).toBeNull();
    expect(history).not.toHaveBeenCalled();
    expect(quiet).not.toHaveBeenCalled();
    expect(standOutView({ days, index: BEFORE + 1, journal: {}, questions: null }, text).history.map((entry) => entry.day)).toEqual([DAY]);
  });
});

describe('ways in', () => {
  it('has a row in the morning brief, about the night just past', async () => {
    mockParams = { slot: 'morning' };
    await render(withAppData(<BriefScreen />, 'en', { days: LOUD.slice(0, BEFORE + 1) }, NOW_S));
    expect(screen.getByTestId('brief-stood-out')).toHaveTextContent(/1 value was different from your own days\. Resting heart rate was higher\./);
  });

  it('is found by search in both languages', () => {
    for (const [language, query] of [
      ['en', 'stood out'],
      ['nl', 'opviel'],
    ] as const) {
      const index = buildSearchIndex({ t: (key, params) => translate(language, key, params), language });
      expect(search(index, query).slice(0, 3).map((entry) => entry.id)).toContain('page-stoodOut');
    }
  });
});

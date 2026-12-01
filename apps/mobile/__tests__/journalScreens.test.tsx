import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import JournalCustomizeScreen from '@/app/journal/customize';
import JournalScreen from '@/app/journal/index';
import { addDays } from '@/data/derived';
import { JOURNAL_CATEGORIES, JOURNAL_QUESTIONS } from '@/data/journalQuestions';
import { defaultUserData } from '@/data/userData';
import { translate } from '@/i18n';
import { todayIso } from '@/lib/format';

import { FIXTURE_NOW, withAppData } from './support/appData';
import { createFixtureDays } from '@/data/fixtureSource';

const mockPush = jest.fn();
let mockParams: Record<string, string | undefined> = {};

jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const base = { ...defaultUserData(), onboardingDone: true };

beforeEach(() => {
  mockPush.mockClear();
  mockParams = {};
});

describe('journal day screen', () => {
  it('switches between today and yesterday and saves under the chosen day', async () => {
    const today = todayIso(new Date());
    const yesterday = addDays(today, -1);
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<JournalScreen />, 'en', { updateUserData, userData: { ...base, journal: { [yesterday]: { alcohol: 2 } } } }));
    expect(screen.getByTestId('journal-day')).toHaveTextContent('Today');
    expect(screen.queryByTestId('journal-alcohol-count')).toBeNull();
    await fireEvent.press(screen.getByTestId('journal-yesterday'));
    expect(screen.getByTestId('journal-day')).toHaveTextContent('Yesterday');
    expect(screen.getByTestId('journal-alcohol-count')).toHaveTextContent('2');
    await fireEvent.press(screen.getByTestId('journal-alcohol-plus'));
    await fireEvent.press(screen.getByTestId('journal-sauna-no'));
    await fireEvent.press(screen.getByTestId('journal-save'));
    await waitFor(() => expect(updateUserData).toHaveBeenCalledWith({ journal: { [yesterday]: { alcohol: 3, sauna: false } } }));
    await fireEvent.press(screen.getByTestId('journal-today'));
    expect(screen.getByTestId('journal-day')).toHaveTextContent('Today');
  });

  it('keeps the older days reachable with the pager', async () => {
    await render(withAppData(<JournalScreen />, 'en', { userData: base }));
    await fireEvent.press(screen.getByTestId('journal-prev'));
    await fireEvent.press(screen.getByTestId('journal-prev'));
    expect(screen.getByTestId('journal-day')).not.toHaveTextContent('Yesterday');
    await fireEvent.press(screen.getByTestId('journal-next'));
    expect(screen.getByTestId('journal-day')).toHaveTextContent('Yesterday');
  });

  it('opens the voice log for the chosen day and the customize screen from the header', async () => {
    const yesterday = addDays(todayIso(new Date()), -1);
    await render(withAppData(<JournalScreen />, 'en', { userData: base }));
    await fireEvent.press(screen.getByTestId('journal-yesterday'));
    await fireEvent.press(screen.getByTestId('journal-voice'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/journal/log', params: { day: yesterday } });
    await fireEvent.press(screen.getByTestId('journal-edit'));
    expect(mockPush).toHaveBeenCalledWith('/journal/customize');
    await fireEvent.press(screen.getByTestId('journal-tab-history'));
    expect(screen.getByTestId('journal-history')).toBeTruthy();
  });

  it('also shows answers saved for behaviours that are not in the journal, such as voice entries', async () => {
    const today = todayIso(new Date());
    await render(withAppData(<JournalScreen />, 'en', { userData: { ...base, journal: { [today]: { caffeine: 2 } } } }));
    expect(screen.getByTestId('journal-q-caffeine')).toBeTruthy();
    expect(screen.getByTestId('journal-caffeine-count')).toHaveTextContent('2');
  });

  it('asks new catalogue behaviours as questions', async () => {
    await render(withAppData(<JournalScreen />, 'nl', { userData: { ...base, journalQuestions: ['cold-plunge'] } }));
    expect(screen.getByText('IJsbad?')).toBeTruthy();
    expect(screen.getByText('Of vertel gewoon wat er gebeurde…')).toBeTruthy();
  });
});

describe('customize journal', () => {
  it('groups the catalogue by category and searches it', async () => {
    await render(withAppData(<JournalCustomizeScreen />, 'en', { userData: base }));
    expect(screen.getByText('Body and rest')).toBeTruthy();
    expect(screen.getByPlaceholderText(`Search ${JOURNAL_QUESTIONS.length} behaviours`)).toBeTruthy();
    expect(screen.getByTestId('customize-count')).toHaveTextContent('6 in your journal · up to 40');
    for (const category of JOURNAL_CATEGORIES) expect(screen.getByText(translate('en', `journal.cat.${category}`))).toBeTruthy();
    expect(screen.getByTestId('customize-more-nutrition')).toHaveTextContent(`Show all ${JOURNAL_QUESTIONS.filter((q) => q.category === 'nutrition').length}`);
    expect(screen.queryByTestId('customize-fish')).toBeNull();
    await fireEvent.press(screen.getByTestId('customize-more-nutrition'));
    expect(screen.getByTestId('customize-fish')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('customize-less-nutrition'));
    expect(screen.queryByTestId('customize-fish')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('customize-search'), 'plunge');
    expect(screen.getByTestId('customize-cold-plunge')).toBeTruthy();
    expect(screen.queryByTestId('customize-alcohol')).toBeNull();
    expect(screen.queryByText('Nutrition')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('customize-search'), 'qqqq');
    expect(screen.getByTestId('customize-no-results')).toBeTruthy();
  });

  it('adds and removes behaviours in catalogue order', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<JournalCustomizeScreen />, 'en', { userData: base, updateUserData }));
    expect(screen.getByLabelText('Remove Alcohol')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('customize-more-body'));
    await fireEvent.press(screen.getByTestId('customize-toggle-cold-plunge'));
    expect(updateUserData).toHaveBeenLastCalledWith({ journalQuestions: ['alcohol', 'caffeine-late', 'screens-bed', 'read-before-sleep', 'sauna', 'melatonin', 'cold-plunge'] });
    await fireEvent.press(screen.getByTestId('customize-toggle-alcohol'));
    expect(updateUserData).toHaveBeenLastCalledWith({ journalQuestions: ['caffeine-late', 'screens-bed', 'read-before-sleep', 'sauna', 'melatonin'] });
    await fireEvent.press(screen.getByTestId('customize-reset'));
    expect(updateUserData).toHaveBeenLastCalledWith({ journalQuestions: null });
  });

  it('stops adding at the limit but still allows removing', async () => {
    const updateUserData = jest.fn(async () => true);
    const many = JOURNAL_QUESTIONS.slice(0, 40).map((q) => q.id);
    await render(withAppData(<JournalCustomizeScreen />, 'en', { userData: { ...base, journalQuestions: many }, updateUserData }));
    expect(screen.getByTestId('customize-count')).toHaveTextContent(/the most at one time/);
    const last = JOURNAL_QUESTIONS[45];
    if (!last) throw new Error('catalogue too small');
    if (screen.queryByTestId(`customize-more-${last.category}`) !== null) await fireEvent.press(screen.getByTestId(`customize-more-${last.category}`));
    expect(screen.getByTestId(`customize-toggle-${last.id}`).props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('customize-toggle-alcohol'));
    expect(updateUserData).toHaveBeenCalledWith({ journalQuestions: many.filter((id) => id !== 'alcohol') });
  });
});

describe('behaviour history segment', () => {
  beforeEach(() => {
    mockParams = { tab: 'history' };
    // The calendar shows one month, so the days before must lie in the same month as today.
    jest.useFakeTimers({
      now: new Date(2026, 5, 17, 12),
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  function journalFor(today: string) {
    const out: Record<string, Record<string, boolean>> = {};
    for (let i = 1; i <= 3; i++) out[addDays(today, -i)] = { 'read-before-sleep': true, sauna: i === 2 };
    out[addDays(today, -4)] = { 'read-before-sleep': false, sauna: false };
    return out;
  }

  it('shows streak, month, best, the calendar and weekly bars for one behaviour', async () => {
    const today = todayIso(new Date());
    await render(withAppData(<JournalScreen />, 'en', { userData: { ...base, journal: journalFor(today) } }));
    expect(screen.getByTestId('trend-title')).toHaveTextContent('Read before sleep');
    expect(screen.getByLabelText('Streak: 3')).toBeTruthy();
    expect(screen.getByLabelText('Best: 3')).toBeTruthy();
    expect(screen.getByTestId(`trend-day-${today}`)).toBeTruthy();
    expect(screen.getByTestId(`trend-dot-${addDays(today, -1)}`)).toBeTruthy();
    expect(screen.queryByTestId(`trend-dot-${addDays(today, -4)}`)).toBeNull();
    expect(screen.getByTestId('trend-week-bars')).toBeTruthy();
    expect(screen.getByTestId('trend-read-before-sleep-rate')).toHaveTextContent('Yes on 3 of 4 answered days');
  });

  it('switches behaviour from the picker and the overview', async () => {
    const today = todayIso(new Date());
    await render(withAppData(<JournalScreen />, 'en', { userData: { ...base, journal: journalFor(today) } }));
    await fireEvent.press(screen.getByTestId('trend-pick-sauna'));
    expect(screen.getByTestId('trend-title')).toHaveTextContent('Sauna');
    expect(screen.getByLabelText('Streak: 0')).toBeTruthy();
    expect(screen.getByLabelText('Best: 1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('trend-read-before-sleep'));
    expect(screen.getByTestId('trend-title')).toHaveTextContent('Read before sleep');
  });

  it('keeps the honest empty state without answers', async () => {
    await render(withAppData(<JournalScreen />, 'en', { userData: base }));
    expect(screen.getByTestId('trends-empty')).toBeTruthy();
    expect(screen.queryByTestId('trend-stats')).toBeNull();
  });
});

describe('behaviour impacts segment', () => {
  beforeEach(() => {
    mockParams = { tab: 'impacts' };
  });

  const days = createFixtureDays(FIXTURE_NOW);

  function journal(): Record<string, Record<string, boolean>> {
    const out: Record<string, Record<string, boolean>> = {};
    days.slice(0, -1).forEach((day, index) => {
      out[day.day] = { sauna: index % 2 === 0, ...(index >= days.length - 4 ? { 'cold-plunge': true } : {}) };
    });
    return out;
  }

  it('ranks behaviours by effect and lists the ones that need more logs', async () => {
    await render(withAppData(<JournalScreen />, 'en', { days, userData: { ...base, journal: journal() } }));
    expect(screen.getByTestId('impacts-ranked')).toBeTruthy();
    expect(screen.getByTestId('behaviour-sauna-value')).toHaveTextContent(/%$/);
    expect(screen.getByTestId('behaviour-sauna-bar')).toBeTruthy();
    expect(screen.getByTestId('needs-cold-plunge')).toHaveTextContent(/3 of 5 days logged/);
    expect(screen.getByText(/Needs more entries/)).toBeTruthy();
    expect(screen.getByText(/the morning after days with and without/)).toBeTruthy();
  });

  it('switches the outcome between readiness, sleep and HRV', async () => {
    await render(withAppData(<JournalScreen />, 'en', { days, userData: { ...base, journal: journal() } }));
    const readiness = String(screen.getByTestId('behaviour-sauna').props.accessibilityLabel);
    expect(readiness).toContain('readiness');
    await fireEvent.press(screen.getByTestId('impacts-metric-hrv'));
    expect(String(screen.getByTestId('behaviour-sauna').props.accessibilityLabel)).toContain('HRV');
    await fireEvent.press(screen.getByTestId('impacts-metric-sleepScore'));
    expect(String(screen.getByTestId('behaviour-sauna').props.accessibilityLabel)).toContain('sleep score');
  });
});

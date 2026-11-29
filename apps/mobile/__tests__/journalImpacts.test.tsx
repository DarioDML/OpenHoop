import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { addDays, visibleReadiness } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';
import type { JournalAnswer } from '@/data/userData';
import { defaultUserData } from '@/data/userData';
import { todayIso } from '@/lib/format';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };
let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import JournalScreen from '@/app/journal/index';

const days = createFixtureDays(FIXTURE_NOW);
const base = { ...defaultUserData(), onboardingDone: true };

beforeEach(() => {
  mockPush.mockClear();
  mockParams = {};
});

afterEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
});

function taggedJournal(): Record<string, Record<string, JournalAnswer>> {
  const journal: Record<string, Record<string, JournalAnswer>> = {};
  const scored = days.map((d) => visibleReadiness(d).value).filter((v): v is number => v !== null).sort((a, b) => a - b);
  const median = scored[Math.floor(scored.length / 2)] ?? 60;
  let tagged = 0;
  for (const d of days) {
    const value = visibleReadiness(d).value;
    if (value === null) continue;
    journal[addDays(d.day, -1)] = { sauna: value >= median, alcohol: value < median ? 2 : 0, ...(tagged < 2 ? { 'late-meal': true } : {}) };
    tagged += 1;
  }
  return journal;
}

describe('Journal & impacts segments', () => {
  it('opens on Log with the three segments', async () => {
    await render(withAppData(<JournalScreen />, 'en', { userData: base }));
    for (const id of ['log', 'impacts', 'history']) expect(screen.getByTestId(`journal-tab-${id}`)).toBeTruthy();
    expect(screen.getByTestId('journal-questions')).toBeTruthy();
    expect(screen.getByTestId('journal-save')).toBeTruthy();
    expect(screen.queryByTestId('journal-trends')).toBeNull();
    expect(screen.queryByTestId('journal-insights')).toBeNull();
  });

  it('opens the segment named in the link', async () => {
    mockParams = { tab: 'impacts' };
    const { rerender } = await render(withAppData(<JournalScreen />, 'en', { userData: base }));
    expect(screen.getByTestId('journal-impacts')).toBeTruthy();
    expect(screen.queryByTestId('journal-save')).toBeNull();
    mockParams = { tab: 'history' };
    await rerender(withAppData(<JournalScreen />, 'en', { userData: base }));
    expect(screen.getByTestId('journal-history')).toBeTruthy();
  });

  it('switches segments in place', async () => {
    await render(withAppData(<JournalScreen />, 'en', { userData: base }));
    await fireEvent.press(screen.getByTestId('journal-tab-impacts'));
    expect(screen.getByTestId('journal-impacts')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('journal-tab-history'));
    expect(screen.getByTestId('journal-history')).toBeTruthy();
  });
});

describe('Impacts', () => {
  it('ranks every behaviour in one list with the bar, the confidence and both averages', async () => {
    mockParams = { tab: 'impacts' };
    await render(withAppData(<JournalScreen />, 'en', { days, userData: { ...base, journal: taggedJournal() } }));
    const list = within(screen.getByTestId('impacts-ranked'));
    expect(list.getByTestId('behaviour-sauna-value')).toHaveTextContent(/^\+\d+%$/);
    expect(list.getByTestId('behaviour-alcohol-value')).toHaveTextContent(/^−\d+%$/);
    expect(list.getByTestId('behaviour-sauna-bar')).toBeTruthy();
    expect(list.getByTestId('behaviour-sauna-caption')).toHaveTextContent(/^\d+ logged days · (High|Medium|Low) confidence$/);
    expect(list.getByTestId('behaviour-sauna-detail')).toHaveTextContent(/^With: \d+ · without: \d+ · \d+ days with · \d+ days without$/);
    expect(screen.queryByTestId('card-behaviours')).toBeNull();
    expect(screen.queryByTestId('insights-ranked')).toBeNull();
    const order = list.getAllByTestId(/^behaviour-[a-z]+$/).map((row) => row.props.testID);
    expect(order.indexOf('behaviour-sauna')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('behaviour-sauna')).toBeLessThan(order.indexOf('behaviour-alcohol'));
  });

  it('lists the behaviours that need more logs', async () => {
    mockParams = { tab: 'impacts' };
    await render(withAppData(<JournalScreen />, 'en', { days, userData: { ...base, journal: taggedJournal() } }));
    expect(screen.getByTestId('needs-late-meal')).toHaveTextContent(/Late meal.*2 of 5 days logged/);
    expect(screen.queryByTestId('needs-melatonin')).toBeNull();
  });

  it('switches the outcome between readiness, sleep score and HRV', async () => {
    mockParams = { tab: 'impacts' };
    await render(withAppData(<JournalScreen />, 'en', { days, userData: { ...base, journal: taggedJournal() } }));
    expect(String(screen.getByTestId('behaviour-sauna').props.accessibilityLabel)).toContain('readiness');
    await fireEvent.press(screen.getByTestId('impacts-metric-hrv'));
    expect(String(screen.getByTestId('behaviour-sauna').props.accessibilityLabel)).toContain('HRV');
    await fireEvent.press(screen.getByTestId('impacts-metric-sleepScore'));
    expect(String(screen.getByTestId('behaviour-sauna').props.accessibilityLabel)).toContain('sleep score');
  });

  it('keeps the load and sleep the day before cards', async () => {
    mockParams = { tab: 'impacts' };
    await render(withAppData(<JournalScreen />, 'en', { days, userData: base }));
    expect(screen.getByTestId('impact-load')).toBeTruthy();
    expect(screen.getByTestId('impact-sleep')).toBeTruthy();
    expect(screen.getByTestId('impact-load-text')).toHaveTextContent(/next-day readiness averaged \d+%/);
    expect(within(screen.getByTestId('impact-sleep')).getByText(/points next day$/)).toBeTruthy();
  });

  it('sends an empty journal to Log and still shows the computed comparison', async () => {
    mockParams = { tab: 'impacts' };
    await render(withAppData(<JournalScreen />, 'en', { days, userData: base }));
    expect(screen.getByTestId('behaviours-empty')).toBeTruthy();
    await fireEvent.press(screen.getByText('Open journal'));
    expect(screen.getByTestId('journal-questions')).toBeTruthy();
  });

  it('explains how impacts work', async () => {
    mockParams = { tab: 'impacts' };
    await render(withAppData(<JournalScreen />, 'en', { days, userData: base }));
    await fireEvent.press(screen.getByTestId('impacts-info'));
    expect(within(screen.getByTestId('impacts-info-sheet')).getByText('Correlation, not proof')).toBeTruthy();
  });

  it('keeps the recent notes and the method line', async () => {
    mockParams = { tab: 'impacts' };
    await render(withAppData(<JournalScreen />, 'en', { days, userData: base }));
    expect(screen.getByTestId('insights-notes-empty')).toBeTruthy();
    expect(screen.getByText(/the morning after days with and without/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('insights-notes-all'));
    expect(mockPush).toHaveBeenCalledWith('/journal/log');
  });

  it('gives reasons without any band days or with one day', async () => {
    mockParams = { tab: 'impacts' };
    const { rerender } = await render(withAppData(<JournalScreen />, 'en', { days: [], userData: base }));
    expect(screen.getByTestId('impacts-empty')).toHaveTextContent(/You have 0 days so far/);
    await rerender(withAppData(<JournalScreen />, 'en', { days: days.slice(-1), userData: { ...base, journal: taggedJournal() } }));
    expect(screen.getByTestId('impacts-empty')).toHaveTextContent(/You have 1 day so far/);
  });
});

describe('History', () => {
  it('opens a linked behaviour', async () => {
    const today = todayIso(new Date());
    mockParams = { tab: 'history', q: 'sauna' };
    await render(withAppData(<JournalScreen />, 'en', { userData: { ...base, journal: { [today]: { sauna: true, 'read-before-sleep': true } } } }));
    expect(screen.getByTestId('trend-title')).toHaveTextContent('Sauna');
  });
});

describe('Journal & impacts at 360 dp, font 1.3, in Dutch', () => {
  it('keeps the segment labels on one line each', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<JournalScreen />, 'nl', { userData: base }));
    for (const label of ['Invullen', 'Invloeden', 'Geschiedenis']) expect(screen.getByText(label)).toBeTruthy();
  });
});

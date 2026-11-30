import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createFixtureDays } from '@/data/fixtureSource';
import type { Language } from '@/data/types';
import { defaultUserData, type JournalAnswer } from '@/data/userData';

import { FIXTURE_NOW, withAppData, type AppDataOverrides } from './support/appData';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), setParams: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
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

function at(hours: number, minutes = 0): void {
  const now = new Date(FIXTURE_NOW);
  now.setHours(hours, minutes, 0, 0);
  jest.useFakeTimers({ now, doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
}

async function open(language: Language = 'en', overrides: AppDataOverrides = {}): Promise<void> {
  await render(withAppData(<BriefScreen />, language, overrides));
}

beforeEach(() => {
  mockParams = {};
  mockPush.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('the brief follows the clock', () => {
  const cases: [Language, string, string][] = [
    ['en', 'Morning brief', 'Evening review'],
    ['nl', 'Ochtendoverzicht', 'Avondoverzicht'],
  ];

  it.each(cases)('shows the morning brief before 18:00 (%s)', async (language, morning) => {
    at(17, 59);
    await open(language);
    expect(screen.getByTestId('morning-brief')).toBeTruthy();
    expect(screen.queryByTestId('evening-review')).toBeNull();
    expect(screen.getAllByText(morning).length).toBeGreaterThan(0);
    expect(screen.getByTestId('brief-plan')).toBeTruthy();
  });

  it.each(cases)('shows the evening review from 18:00 (%s)', async (language, _morning, evening) => {
    at(18);
    await open(language);
    expect(screen.getByTestId('evening-review')).toBeTruthy();
    expect(screen.queryByTestId('morning-brief')).toBeNull();
    expect(screen.getAllByText(evening).length).toBeGreaterThan(0);
    expect(screen.getByTestId('card-behaviours')).toBeTruthy();
    expect(screen.getByTestId('card-wind-down')).toBeTruthy();
  });

  it('keeps the other one a tap away at any hour', async () => {
    at(20);
    await open();
    await fireEvent.press(screen.getByTestId('brief-slot-morning'));
    expect(screen.getByTestId('morning-brief')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('brief-slot-evening'));
    expect(screen.getByTestId('evening-review')).toBeTruthy();
  });

  it('does not flip an open brief at 18:00', async () => {
    at(17, 59);
    const view = await render(withAppData(<BriefScreen />));
    at(18, 1);
    await view.rerender(withAppData(<BriefScreen />));
    expect(screen.getByTestId('morning-brief')).toBeTruthy();
    await view.unmount();
    await open();
    expect(screen.getByTestId('evening-review')).toBeTruthy();
  });

  it('opens the one an old link asked for, whatever the hour', async () => {
    at(8);
    mockParams = { slot: 'evening' };
    await open();
    expect(screen.getByTestId('evening-review')).toBeTruthy();
  });

  it('opens the morning brief for an old link after 18:00', async () => {
    at(21);
    mockParams = { slot: 'morning' };
    await open();
    expect(screen.getByTestId('morning-brief')).toBeTruthy();
  });

  it('falls back to the clock for an unknown slot', async () => {
    at(8);
    mockParams = { slot: 'noon' };
    await open();
    expect(screen.getByTestId('morning-brief')).toBeTruthy();
  });

  it.each([8, 20])('explains that there is no data yet at %s:00', async (hour) => {
    at(hour);
    await open('en', { days: [] });
    expect(screen.getByTestId('brief-none')).toBeTruthy();
  });

  it.each([8, 20])('holds with one day of data at %s:00', async (hour) => {
    at(hour);
    await open('en', { days: days.slice(0, 1) });
    expect(screen.getByTestId(hour < 18 ? 'morning-brief' : 'evening-review')).toBeTruthy();
  });
});

describe('plan items open what they are about', () => {
  it('links training, sleep and tonight', async () => {
    at(8);
    await open();
    await fireEvent.press(screen.getByTestId('line-readiness'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/training', params: { day: last.day, range: 'day' } });
    await fireEvent.press(screen.getByTestId('line-sleep'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/sleep', params: { day: last.day, range: 'day' } });
    await fireEvent.press(screen.getByTestId('line-bedtime'));
    expect(mockPush).toHaveBeenLastCalledWith('/sleep/tonight');
  });

  it('links a watched habit to its impact in the journal', async () => {
    at(8);
    const recent = days.slice(-30);
    const values = recent
      .map((d) => d.readiness.value)
      .filter((v): v is number => v !== null)
      .sort((x, y) => x - y);
    const median = values[Math.floor(values.length / 2)] ?? 50;
    const journal: Record<string, Record<string, JournalAnswer>> = {};
    recent.forEach((d, i) => {
      const next = recent[i + 1];
      if (next !== undefined && next.readiness.value !== null) journal[d.day] = { 'caffeine-late': next.readiness.value < median };
    });
    journal[last.day] = { 'caffeine-late': true };
    await open('en', { userData: { ...defaultUserData(), onboardingDone: true, journal } });
    await fireEvent.press(screen.getByTestId('line-habit'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/journal', params: { tab: 'impacts' } });
  });

  it('opens the HRV page when the plan only knows HRV', async () => {
    at(8);
    const hidden = { ...last, readiness: { ...last.readiness, value: null, reason: 'no-data' as const } };
    await open('en', { days: [...days.slice(0, -1), hidden] });
    await fireEvent.press(screen.getByTestId('line-hrv'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/health/vital/[vital]', params: { vital: 'hrv', day: last.day } });
  });

  it('opens the same day from the evening rows and the journal from a logged habit', async () => {
    at(20);
    await open('en', { userData: { ...defaultUserData(), onboardingDone: true, journal: { [last.day]: { alcohol: true } } } });
    await fireEvent.press(screen.getByTestId('behaviour-load'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/training', params: { day: last.day, range: 'day' } });
    await fireEvent.press(screen.getByTestId('behaviour-steps'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/training/steps', params: { day: last.day } });
    await fireEvent.press(screen.getByTestId('behaviour-alcohol'));
    expect(mockPush).toHaveBeenLastCalledWith('/journal');
    expect(within(screen.getByTestId('behaviour-alcohol')).getByText('From your journal')).toBeTruthy();
  });
});

describe('the brief slot on Today', () => {
  it('opens the brief in the morning', async () => {
    at(8);
    await render(withAppData(<HomeScreen />));
    await fireEvent.press(screen.getByTestId('card-brief'));
    expect(mockPush).toHaveBeenLastCalledWith('/brief');
  });

  it('shows the evening review after 18:00 and keeps the morning brief one tap away', async () => {
    at(19);
    await render(withAppData(<HomeScreen />));
    expect(screen.getByTestId('card-brief-evening')).toHaveTextContent('Evening review');
    await fireEvent.press(screen.getByTestId('card-brief'));
    expect(mockPush).toHaveBeenLastCalledWith('/brief');
    await fireEvent.press(screen.getByTestId('card-brief-morning'));
    expect(mockPush).toHaveBeenLastCalledWith('/brief?slot=morning');
  });
});

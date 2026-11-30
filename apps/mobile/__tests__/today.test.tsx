import type { DayRecord } from '@openhoop/core';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { formatHm } from '@/data/dailyDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import { aimAt } from '@/data/loadDerived';
import { isCustomLayout } from '@/data/layoutRestore';
import type { Language } from '@/data/types';
import { DASHBOARD_TILES, HOME_SECTIONS, defaultUserData, parseUserData, serializeUserData, type DashboardTile } from '@/data/userData';
import { translate } from '@/i18n';
import { displayLoadRange, formatLoad, toDisplayLoad } from '@/lib/loadDisplay';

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

const days = createFixtureDays(FIXTURE_NOW);
const index = days.length - 1;

function at(i: number): DayRecord {
  const day = days[i];
  if (day === undefined) throw new Error('the fixture is too short');
  return day;
}

const last = at(index);
const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);

async function show(overrides: AppDataOverrides = {}, language: Language = 'en'): Promise<void> {
  await render(withAppData(<HomeScreen />, language, overrides, NOW_S));
}

function withTiles(...tiles: DashboardTile[]): AppDataOverrides {
  const worn = { value: 10 * 3600, reason: null, coverage: 1, algo: 'wear.time@1' };
  return {
    days: [...days.slice(0, -1), { ...last, worn }],
    profile: { birthYear: 1990, maxHeartRate: null },
    userData: { ...defaultUserData(), onboardingDone: true, heightCm: 180, weightKg: 80, sex: 'male', dashboardTiles: tiles },
  };
}

beforeEach(() => {
  mockParams = {};
  mockPush.mockClear();
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the Load ring on Today', () => {
  function withLoad(value: number, soFar = false): DayRecord[] {
    const load = soFar ? { ...last.load, value: null, reason: 'low-coverage' as const } : { ...last.load, value, reason: null };
    return [...days.slice(0, -1), { ...last, load, loadSoFar: soFar ? value : null }];
  }

  const aim = aimAt(days, index);
  if (aim === null) throw new Error('the fixture has no load target');
  const target = displayLoadRange(aim.low, aim.high);

  it('marks the target on the ring and reads it out', async () => {
    await show({ days: withLoad(8) });
    expect(screen.getByTestId('ring-load-target', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('ring-load').props.accessibilityLabel).toBe(`Load ${formatLoad(8, 'en')} of 100, target ${target.low} to ${target.high}`);
  });

  it('says it counts to 100, or that the day is still open', async () => {
    await show({ days: withLoad(8) });
    expect(within(screen.getByTestId('ring-load')).getByText('of 100')).toBeTruthy();
    await screen.rerender(withAppData(<HomeScreen />, 'nl', { days: withLoad(8) }, NOW_S));
    expect(within(screen.getByTestId('ring-load')).getByText('van 100')).toBeTruthy();
    await screen.rerender(withAppData(<HomeScreen />, 'en', { days: withLoad(5, true) }, NOW_S));
    expect(within(screen.getByTestId('ring-load')).getByText('So far')).toBeTruthy();
    expect(screen.getByTestId('ring-load').props.accessibilityLabel).toBe(`Load so far today: ${toDisplayLoad(5)} of 100, target ${target.low} to ${target.high}`);
  });

  it('shows no target while it is still being learned', async () => {
    await show({ days: days.slice(0, 1) });
    expect(screen.queryByTestId('ring-load-target', { includeHiddenElements: true })).toBeNull();
  });
});

describe('dashboard tiles open their page', () => {
  const cases: [DashboardTile, string][] = [
    ['hrv', '/health/vital/hrv'],
    ['restingHr', '/health/vital/resting-heart-rate'],
    ['respiratoryRate', '/health/vital/respiratory-rate'],
    ['spo2', '/health/vital/blood-oxygen'],
    ['skinTemp', '/health/vital/skin-temperature'],
    ['steps', '/training/steps'],
    ['calories', '/training/calories'],
    ['sleepDebt', '/sleep/need'],
    ['wearTime', '/band'],
  ];

  it('covers every tile that can be chosen', () => {
    expect(cases.map(([tile]) => tile).sort()).toEqual([...DASHBOARD_TILES].sort());
  });

  it.each(cases)('%s ends on %s', async (tile, href) => {
    await show(withTiles(tile));
    await fireEvent.press(screen.getByTestId(`tile-${tile}`));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenLastCalledWith(href);
  });
});

describe('live heart rate', () => {
  it('opens the heart rate page from its title', async () => {
    await show();
    await fireEvent.press(screen.getByTestId('live-open'));
    expect(mockPush).toHaveBeenLastCalledWith('/health/heart-rate');
  });
});

describe('the order of Today', () => {
  it('starts with the brief, as on the approved board', () => {
    expect(HOME_SECTIONS).toEqual(['brief', 'summary', 'coach', 'live', 'myDay', 'week', 'tonight', 'dashboard']);
    expect(isCustomLayout(defaultUserData())).toBe(false);
  });

  it('moves a saved untouched layout along and leaves a chosen one alone', () => {
    const old = { ...defaultUserData(), homeSections: ['summary' as const, 'brief' as const, 'coach' as const, 'live' as const, 'myDay' as const, 'week' as const, 'tonight' as const, 'dashboard' as const] };
    expect(parseUserData(serializeUserData(old)).homeSections).toEqual([...HOME_SECTIONS]);
    const chosen = { ...defaultUserData(), homeSections: ['week' as const, 'summary' as const, 'brief' as const] };
    expect(parseUserData(serializeUserData(chosen)).homeSections).toEqual(['week', 'summary', 'brief']);
  });
});

describe('My day and Tonight', () => {
  it.each([
    ['en', 'need'],
    ['nl', 'nodig'],
  ] as const)('puts the need behind the sleep span (%s)', async (language, word) => {
    const need = last.sleep.need.value;
    if (need === null) throw new Error('the fixture has no sleep need');
    await show({}, language);
    const row = screen.getByTestId('row-last-sleep-span');
    expect(row).toHaveTextContent(new RegExp(`· ${word} ${formatHm(need)}$`));
    expect(row.props.numberOfLines).toBeUndefined();
  });

  it('puts the length behind an activity and marks a detected one', async () => {
    const base = at(days.findIndex((d) => d.workouts.length > 0)).workouts[0];
    if (base === undefined) throw new Error('the fixture has no workout');
    const workout = { ...base, start: last.start + 8 * 3600, end: last.start + 8 * 3600 + 40 * 60, possible: false };
    await show({ days: [...days.slice(0, -1), { ...last, workouts: [workout] }], activities: [] });
    const rows = screen.getAllByTestId(/^row-entry-.*-span$/);
    expect(rows[0]).toHaveTextContent(/ · \d+ (min|h.*)$/);
    expect(screen.getAllByTestId(/^row-entry-.*-title$/)[0]).toHaveTextContent(/ · detected$/);
  });

  it('names the page the Tonight card opens', async () => {
    await show();
    await fireEvent.press(within(screen.getByTestId('card-tonight')).getByText(`${translate('en', 'tonight.title')} ›`));
    expect(mockPush).toHaveBeenLastCalledWith('/sleep/tonight');
  });

  it('keeps My day titles readable without an ellipsis in Dutch', async () => {
    await show({}, 'nl');
    const title = screen.getByTestId('row-last-sleep-title');
    expect(title.props.numberOfLines).toBeUndefined();
    expect(StyleSheet.flatten(title.props.style).overflow).toBeUndefined();
  });
});

import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { DayRecord, LabResult } from '@openhoop/core';
import type { ReactNode } from 'react';

import { addDays } from '@/data/derived';
import { formatLongDay } from '@/data/dailyDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import { bodyAgeTrail } from '@/data/trailDerived';
import type { Profile } from '@/data/types';
import { defaultUserData, type UserData } from '@/data/userData';
import { todayIso } from '@/lib/format';
import { dayMonth } from '@/ui/load/trendText';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import BodyAgeScreen from '@/app/health/body-age';

const today = todayIso(FIXTURE_NOW);
function newest(days: readonly DayRecord[]): DayRecord {
  const last = days[days.length - 1];
  if (last === undefined) throw new Error('fixture has no days');
  return last;
}

const base = newest(createFixtureDays(FIXTURE_NOW));
const PROFILE: Profile = { birthYear: 1983, maxHeartRate: null, birthDate: '1983-04-09' };
const NO_AGE: Profile = { birthYear: null, maxHeartRate: null };
const USER: UserData = { ...defaultUserData(), onboardingDone: true, sex: 'female' };
const FULL = { totalMinutes: 1440, measuredMinutes: 900, thresholdBpm: 100, activeHr: [] };

function history(count: number, stepsAt: (ago: number) => number, endAgo = 1): DayRecord[] {
  return Array.from({ length: count }, (_, i) => {
    const ago = endAgo + count - 1 - i;
    return { ...base, day: addDays(today, -ago), flags: [], activeMinutes: FULL, steps: stepsAt(ago), zoneSeconds: [0, 0, 0, 0, 0, 0], sleep: { ...base.sleep, asleepS: 7.4 * 3600 } };
  });
}

const PANEL: ReadonlyArray<Pick<LabResult, 'biomarker' | 'unit' | 'value'>> = [
  { biomarker: 'albumin', unit: 'g/dL', value: 4.4 },
  { biomarker: 'creatinine', unit: 'mg/dL', value: 0.85 },
  { biomarker: 'glucose', unit: 'mg/dL', value: 86 },
  { biomarker: 'crp', unit: 'mg/L', value: 1.1 },
  { biomarker: 'lymphocytePct', unit: '%', value: 32 },
  { biomarker: 'mcv', unit: 'fL', value: 88 },
  { biomarker: 'rdw', unit: '%', value: 12.8 },
  { biomarker: 'alp', unit: 'U/L', value: 64 },
  { biomarker: 'wbc', unit: '10^3/µL', value: 5.6 },
];

function panel(day: string, offset = 0): LabResult[] {
  return PANEL.map((entry, i) => ({ id: offset + i + 1, day, refLow: null, refHigh: null, note: null, createdAt: offset + i + 1, ...entry }));
}

async function show(days: readonly DayRecord[], profile: Profile = PROFILE, labResults: readonly LabResult[] = [], language: 'en' | 'nl' = 'en'): Promise<void> {
  await render(withAppData(<BodyAgeScreen />, language, { days: [...days], profile, userData: USER, labResults: [...labResults] }));
}

const YOUNGER = history(130, (ago) => (ago > 60 ? 5000 : 9500));
const STEADY = history(130, () => 7000);
const OLDER = history(130, (ago) => (ago > 40 ? 9500 : 4500));

function spanOf(days: readonly DayRecord[]): number {
  const view = bodyAgeTrail({ days, profile: PROFILE, sessions: [], activities: [], today });
  if (view.state !== 'ready') throw new Error(`expected a trail, got ${view.state}`);
  return view.spanWeeks;
}

describe('Trail card', () => {
  beforeEach(() => {
    mockPush.mockClear();
    jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
  });
  afterEach(() => jest.restoreAllMocks());

  it('heads younger with the change, both ends, what moved it and the newest point', async () => {
    const view = bodyAgeTrail({ days: YOUNGER, profile: PROFILE, sessions: [], activities: [], today });
    if (view.state !== 'ready') throw new Error(`expected a trail, got ${view.state}`);
    await show(YOUNGER);
    expect(screen.getByTestId('body-age-trail-word')).toHaveTextContent('Heading younger');
    expect(screen.getByTestId('body-age-trail-number')).toHaveTextContent(`${Math.abs(view.moved).toFixed(1)} years`);
    expect(screen.getByTestId('body-age-trail-sub')).toHaveTextContent(`younger, set against your own age, than ${view.spanWeeks} weeks ago.`, { exact: false });
    expect(screen.getByTestId('body-age-trail-span')).toHaveTextContent(`${view.spanWeeks} weeks`);
    expect(screen.getByTestId('body-age-trail-pill-text')).toHaveTextContent(`Heading younger · ${view.spanWeeks} weeks`);
    expect(screen.getByTestId('body-age-trail-mover-activity')).toHaveTextContent(/Activity.*Counted .*, now .*younger/);
    expect(screen.getByText(`What moved it · ${view.spanWeeks} weeks`)).toBeTruthy();
    expect(screen.getByTestId('body-age-trail-note')).toHaveTextContent(/One point a week/);
    expect(screen.getByTestId('body-age-trail-chart-plot').props.accessibilityLabel).toMatch(/^Weekly body age set against your own age, from /);
    expect(screen.queryByTestId('body-age-trail-when')).toBeNull();
    expect(screen.queryByText(/×/)).toBeNull();
  });

  it('draws the newest week as a larger point with its value', async () => {
    await show(YOUNGER);
    const plot = screen.getByTestId('body-age-trail-chart-plot');
    await fireEvent(plot, 'layout', { nativeEvent: { layout: { width: 288, height: 210, x: 0, y: 0 } } });
    const view = bodyAgeTrail({ days: YOUNGER, profile: PROFILE, sessions: [], activities: [], today });
    if (view.state !== 'ready') throw new Error('expected a trail');
    expect(screen.getByTestId('body-age-trail-chart-now')).toBeTruthy();
    expect(screen.getByTestId('body-age-trail-chart-value', { includeHiddenElements: true })).toHaveTextContent(view.now.younger.toFixed(1));
    expect(screen.queryByTestId('body-age-trail-chart-ghost')).toBeNull();
  });

  it('holds steady and says what counts as steady', async () => {
    await show(STEADY);
    expect(screen.getByTestId('body-age-trail-word')).toHaveTextContent('Holding steady');
    expect(screen.getByTestId('body-age-trail-sub')).toHaveTextContent(/Less than 2 years either way counts as steady/);
    expect(screen.getByTestId('body-age-trail-pill-text')).toHaveTextContent(`Holding steady · ${spanOf(STEADY)} weeks`);
  });

  it('heads older in the same colour as younger', async () => {
    await show(OLDER);
    expect(screen.getByTestId('body-age-trail-word')).toHaveTextContent('Heading older');
    expect(screen.getByTestId('body-age-trail-pill-text')).toHaveTextContent(`Heading older · ${spanOf(OLDER)} weeks`);
    expect(screen.getByTestId('body-age-trail-sub')).toHaveTextContent(/older, set against your own age/);
  });

  it('builds up and says from which day the trail shows', async () => {
    const days = history(40, () => 8000);
    await show(days);
    expect(screen.getByTestId('body-age-trail-word')).toHaveTextContent('Building your trail');
    expect(screen.getByTestId('body-age-trail-span')).toHaveTextContent('4 of 6 weeks');
    expect(screen.getByTestId('body-age-trail-number')).toHaveTextContent('4 of 6 weeks');
    expect(screen.getByTestId('body-age-trail-sub')).toHaveTextContent('The trail shows a direction once it has 6 weeks of body age. You have 4.');
    expect(screen.getByTestId('body-age-trail-when')).toHaveTextContent(`From ${formatLongDay(addDays(today, 14), 'en')}`, { exact: false });
    expect(screen.getByTestId('body-age-trail-pill-text')).toHaveTextContent('Trail · 4 of 6 weeks');
    expect(screen.queryByTestId('body-age-trail-moved')).toBeNull();
  });

  it('builds up from two counted weeks with This week and the end date apart, and no first date crowding them', async () => {
    await show(history(26, () => 8000));
    expect(screen.getByTestId('body-age-trail-span')).toHaveTextContent('2 of 6 weeks');
    await fireEvent(screen.getByTestId('body-age-trail-chart-plot'), 'layout', { nativeEvent: { layout: { width: 288, height: 210, x: 0, y: 0 } } });
    expect(screen.getByText('This week', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText(dayMonth(addDays(today, 28), 'en'), { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText(dayMonth(addDays(today, -7), 'en'), { includeHiddenElements: true })).toBeNull();
  });

  it('builds up without a date until two weeks of wear', async () => {
    await show(history(10, () => 8000));
    expect(screen.getByTestId('body-age-trail-span')).toHaveTextContent('0 of 6 weeks');
    expect(screen.getByTestId('body-age-trail-when')).toHaveTextContent(/After two weeks of wear.*at least 14 of the 28 days/);
    expect(screen.getByTestId('body-age-trail-note')).toHaveTextContent('No week has a body age yet.', { exact: false });
  });

  it('pauses when the last two weeks have no body age and draws the gap dashed', async () => {
    await show(history(100, () => 8000, 20));
    expect(screen.getByTestId('body-age-trail-word')).toHaveTextContent('Paused');
    expect(screen.getByTestId('body-age-trail-sub')).toHaveTextContent(`since ${formatLongDay(addDays(today, -14), 'en')}, so the last 2 weeks have no body age`, { exact: false });
    expect(screen.getByTestId('body-age-trail-pill-text')).toHaveTextContent('Trail paused');
    await fireEvent(screen.getByTestId('body-age-trail-chart-plot'), 'layout', { nativeEvent: { layout: { width: 288, height: 210, x: 0, y: 0 } } });
    expect(screen.getByTestId('body-age-trail-chart-ghost')).toBeTruthy();
    expect(screen.getByTestId('body-age-trail-note')).toHaveTextContent(/worn on at least 14 of the 28 days/);
  });

  it('asks for a birth date and shows an example line without numbers', async () => {
    await show(STEADY, NO_AGE);
    expect(screen.getByTestId('body-age-trail-word')).toHaveTextContent('Needs your birth date');
    expect(screen.getByTestId('body-age-trail-span')).toHaveTextContent('Not yet');
    expect(screen.getByTestId('body-age-trail-pill-text')).toHaveTextContent('Trail needs your birth date');
    await fireEvent(screen.getByTestId('body-age-trail-chart-plot'), 'layout', { nativeEvent: { layout: { width: 288, height: 210, x: 0, y: 0 } } });
    expect(screen.queryByTestId('body-age-trail-chart-value', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId('body-age-trail-chart-now')).toBeNull();
    await fireEvent.press(screen.getByTestId('body-age-trail-profile'));
    expect(mockPush).toHaveBeenCalledWith('/you/edit');
  });

  it('reads naturally in Dutch', async () => {
    await show(YOUNGER, PROFILE, [], 'nl');
    expect(screen.getByTestId('body-age-trail-word')).toHaveTextContent('Richting jonger');
    expect(screen.getByTestId('body-age-trail-pill-text')).toHaveTextContent(`Richting jonger · ${spanOf(YOUNGER)} weken`);
    expect(screen.getByText('Spoor')).toBeTruthy();
  });
});

describe('Trail explanation', () => {
  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime()));
  afterEach(() => jest.restoreAllMocks());

  it('opens from the title, the pill and All habits, and lists every habit then and now', async () => {
    const view = bodyAgeTrail({ days: YOUNGER, profile: PROFILE, sessions: [], activities: [], today });
    if (view.state !== 'ready') throw new Error('expected a trail');
    await show(YOUNGER);
    for (const opener of ['body-age-trail-info', 'body-age-trail-pill', 'body-age-trail-habits']) {
      await fireEvent.press(screen.getByTestId(opener));
      const sheet = screen.getByTestId('trail-sheet');
      expect(within(sheet).getByText(/Once a week, counted back from today/)).toBeTruthy();
      await fireEvent.press(screen.getByTestId('trail-sheet-close'));
    }
    await fireEvent.press(screen.getByTestId('body-age-trail-info'));
    const sheet = screen.getByTestId('trail-sheet');
    for (const word of ['Heading younger', 'Holding steady', 'Heading older']) expect(within(sheet).getByText(word)).toBeTruthy();
    expect(within(sheet).getByText('From the first counted week to now it moved 2 years or more to the younger side.')).toBeTruthy();
    expect(within(sheet).getByTestId('trail-sheet-habit-activity')).toBeTruthy();
    expect(within(sheet).getByTestId('trail-sheet-together')).toHaveTextContent(/a birthday never moves the trail/);
    expect(within(sheet).getByText(/at least 14 of the 28 days before it and a body age could be worked out\. The direction needs 6 counted weeks out of the last 12\./)).toBeTruthy();
  });

  it('leaves out the habits before there is a trail', async () => {
    await show(history(40, () => 8000));
    await fireEvent.press(screen.getByTestId('body-age-trail-info'));
    expect(screen.getByTestId('trail-sheet')).toBeTruthy();
    expect(screen.queryByTestId('trail-sheet-habits')).toBeNull();
  });
});

describe('Between blood tests', () => {
  beforeEach(() => mockPush.mockClear());

  it('needs a full birth date first and sends you to the profile or to add results', async () => {
    await show([], { birthYear: 1983, maxHeartRate: null }, panel('2026-10-01'));
    expect(screen.getByTestId('body-age-trail-blood')).toHaveTextContent('Needs your full birth date and 2 complete blood panels at least 180 days apart.', { exact: false });
    await fireEvent.press(screen.getByTestId('body-age-trail-blood'));
    expect(screen.getByTestId('blood-sheet-birth-missing')).toBeTruthy();
    expect(screen.getByTestId('blood-sheet-first')).toHaveTextContent(/Counted once your full birth date is in your profile/);
    expect(screen.getByTestId('blood-sheet-second')).toHaveTextContent('At least 180 days after the first. None yet.', { exact: false });
    await fireEvent.press(screen.getByTestId('blood-sheet-add'));
    expect(mockPush).toHaveBeenCalledWith('/health/labs-upload');
  });

  it('needs a second complete panel and says from which day it counts', async () => {
    await show([], PROFILE, panel('2026-10-01'));
    expect(screen.getByTestId('body-age-trail-blood')).toHaveTextContent('Needs 2 complete blood panels at least 180 days apart. You have 1.', { exact: false });
    await fireEvent.press(screen.getByTestId('body-age-trail-blood'));
    expect(screen.getByTestId('blood-sheet-birth-done')).toBeTruthy();
    expect(screen.getByTestId('blood-sheet-first-done')).toBeTruthy();
    expect(screen.getByTestId('blood-sheet-first')).toHaveTextContent('Yours: 2026-10-01.', { exact: false });
    expect(screen.getByTestId('blood-sheet-second-missing')).toBeTruthy();
    expect(screen.getByTestId('blood-sheet-second')).toHaveTextContent(`so from ${addDays('2026-10-01', 180)}. None yet.`, { exact: false });
    expect(screen.queryByTestId('blood-sheet-profile')).toBeNull();
  });

  it('says when two panels are too close together', async () => {
    await show([], PROFILE, [...panel('2026-06-01'), ...panel('2026-09-01', 100)]);
    expect(screen.getByTestId('body-age-trail-blood')).toHaveTextContent('Your complete blood panels are less than 180 days apart. A later panel gives the result.', { exact: false });
    await fireEvent.press(screen.getByTestId('body-age-trail-blood'));
    expect(screen.getByTestId('blood-sheet-second')).toHaveTextContent(`so from ${addDays('2026-06-01', 180)}. Your newest, of 2026-09-01, is too early.`, { exact: false });
  });

  it('says in words how the blood-test age moved against the calendar between both draws', async () => {
    await show([], PROFILE, [...panel('2025-09-15'), ...panel('2026-09-15', 100)]);
    expect(screen.getByTestId('body-age-trail-blood')).toHaveTextContent(/^Between blood tests.*Blood-test age rose \d\.\d years while 1\.0 years passed, 2025-09-15 to 2026-09-15\./);
    await fireEvent.press(screen.getByTestId('body-age-trail-blood'));
    expect(screen.getByTestId('blood-sheet-result')).toHaveTextContent(/^Between your complete panels of 2025-09-15 and 2026-09-15, your blood-test age rose \d\.\d years while 1\.0 years passed\. The gap with the calendar is less than 5 years\. Two tests can differ that much without a real change\.$/);
    expect(screen.getByTestId('blood-sheet-calendar')).toHaveTextContent(/\+1\.0/);
    await fireEvent.press(screen.getByTestId('blood-sheet-panels'));
    expect(mockPush).toHaveBeenCalledWith('/health/labs');
  });
});

import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { addDays } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';
import { CATALOGUE } from '@/data/healthDerived';
import { ageOnDay, fitnessLevel, healthspanPillars, isPillarId, latestVo2, vo2Trend } from '@/data/healthspanDerived';
import type { Profile } from '@/data/types';
import { defaultUserData, type UserData } from '@/data/userData';
import type { DayRecord } from '@openhoop/core';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockPush = jest.fn();
const mockParams: { id?: string; contributor?: string; sheet?: string } = {};

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import BodyAgeScreen from '@/app/health/body-age';
import Vo2maxScreen from '@/app/health/vo2max';

const days = createFixtureDays(FIXTURE_NOW);
const PROFILE: Profile = { birthYear: 1990, maxHeartRate: null };
const MAN: UserData = { ...defaultUserData(), onboardingDone: true, sex: 'male' };

function lastAwakeRestingHrs(count: number): number[] {
  return days
    .slice(-count)
    .flatMap(({ stress }) => (stress === undefined || stress === null || stress.windows.length < 12 ? [] : [Math.min(...stress.windows.map((w) => w.hr))]))
    .sort((a, b) => a - b);
}

function medianOf(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function withoutAwakeRest(source: readonly DayRecord[]): DayRecord[] {
  return source.map((d) => ({ ...d, stress: null }));
}

function withoutRestingHr(source: readonly DayRecord[]): DayRecord[] {
  return source.map((d) => ({ ...d, restingHr: { ...d.restingHr, value: null, reason: 'no-sleep' } }));
}

describe('healthspan data', () => {
  it('estimates VO2 max from the median awake resting heart rate of the last 14 days and Tanaka', () => {
    const view = latestVo2(days, PROFILE, 'male');
    expect(view.result.ok).toBe(true);
    if (!view.result.ok) return;
    const rest = medianOf(lastAwakeRestingHrs(14));
    expect(view.result.value.inputs).toMatchObject({ restingHr: rest, maxHrSource: 'age', ageYears: 36 });
    expect(view.result.value.inputs.maxHr).toBeCloseTo(208 - 0.7 * 36, 9);
    expect(view.result.value.vo2max).toBeCloseTo((15.3 * (208 - 0.7 * 36)) / rest, 9);
    expect(view.norm?.norm).toMatchObject({ sex: 'male', ageFrom: 30, mean: 49.1 });
  });

  it('leaves the day that is still running out of the resting heart rate', () => {
    const last = days[days.length - 1];
    if (last === undefined || last.stress === null || last.stress === undefined) throw new Error('fixture has no stress day');
    const morningOnly = Array.from({ length: 12 }, (_, i) => ({ t: last.end + i * 300, hr: 90, rmssd: null, score: null }));
    const running: DayRecord = { ...last, day: addDays(last.day, 1), flags: ['partial-day'], stress: { ...last.stress, windows: morningOnly } };
    const counted = (...extra: DayRecord[]): { restingHr: number; days: number } => {
      const view = latestVo2([...days, ...extra], PROFILE, 'male');
      if (!view.result.ok) throw new Error('no estimate');
      return { restingHr: view.result.value.inputs.restingHr, days: view.result.value.inputs.days };
    };
    const unfinished = counted(running);
    const absent = counted({ ...running, stress: null });
    const finished = counted({ ...running, flags: [] });
    expect(unfinished).toEqual(absent);
    expect(finished.days).toBe(absent.days + 1);

    const dayAfter: DayRecord = { ...running, day: addDays(running.day, 1), flags: [], stress: null };
    expect(counted(running, dayAfter).days).toBe(counted({ ...running, stress: null }, dayAfter).days + 1);
    expect(vo2Trend([...days, running], PROFILE, 1).points).toEqual(vo2Trend([...days, { ...running, stress: null }], PROFILE, 1).points);
  });

  it('gives reasons for a missing age, sex or resting heart rate', () => {
    expect(latestVo2(days, { birthYear: null, maxHeartRate: null }, 'male').result).toMatchObject({ ok: false, reason: 'no-max-hr' });
    expect(latestVo2(days, { birthYear: null, maxHeartRate: 190 }, 'male')).toMatchObject({ result: { ok: true }, normReason: 'no-age' });
    expect(latestVo2(days, PROFILE, null).normReason).toBe('no-sex');
    expect(latestVo2(days, PROFILE, 'other').normReason).toBe('other-sex');
    expect(latestVo2(withoutAwakeRest(days), PROFILE, 'male').result).toMatchObject({ ok: false, reason: 'no-resting-hr', days: 0 });
    expect(latestVo2([], PROFILE, 'male').day).toBeNull();
  });

  it('only accepts adult ages', () => {
    expect(ageOnDay(PROFILE, '2026-11-25')).toBe(36);
    expect(ageOnDay({ birthYear: 2015, maxHeartRate: null }, '2026-11-25')).toBeNull();
  });

  it('builds a 90-day trend with gaps before there are enough nights', () => {
    const trend = vo2Trend(days, PROFILE);
    expect(trend.points).toHaveLength(90);
    expect(trend.points[0]).toBeNull();
    expect(trend.points[89]).not.toBeNull();
    expect(trend.lastDay).toBe(days[days.length - 1]?.day);
    expect(trend.measured).toBeGreaterThan(0);
    expect(trend.measured).toBeLessThanOrEqual(days.length);
  });

  it('computes all four pillars from the fixture and none from no data', () => {
    const pillars = healthspanPillars(days, PROFILE, 'male');
    expect(pillars.sleep?.nights).toBeGreaterThanOrEqual(4);
    expect(pillars.hrv?.recentCount).toBeGreaterThanOrEqual(3);
    expect(pillars.rhr?.baselineCount).toBeGreaterThanOrEqual(4);
    expect(pillars.activity?.measuredDays).toBe(7);
    expect(pillars.fitness.result.ok).toBe(true);
    const empty = healthspanPillars([], PROFILE, 'male');
    expect(empty).toMatchObject({ endDay: null, sleep: null, hrv: null, rhr: null, activity: null });
  });

  it('leaves days without active minutes out of the activity count', () => {
    const stripped = days.map((d) => ({ ...d, activeMinutes: null }));
    expect(healthspanPillars(stripped, PROFILE, 'male').activity).toBeNull();
  });

  it('accepts only known pillar ids', () => {
    expect(isPillarId('sleep')).toBe(true);
    expect(isPillarId('age')).toBe(false);
    expect(isPillarId(undefined)).toBe(false);
  });

  it('shows the VO2 max estimate in the metric catalogue at level C', () => {
    const item = CATALOGUE.find((entry) => entry.id === 'vo2max');
    expect(item?.level).toBe('C');
    expect(item?.read(days, null, PROFILE).kind).toBe('number');
    expect(item?.read(days, null, { birthYear: null, maxHeartRate: null }).kind).toBe('none');
  });
});

describe('VO2 max screen', () => {
  beforeEach(() => mockPush.mockClear());

  it('shows the reason and a profile link without an age or maximum', async () => {
    await render(withAppData(<Vo2maxScreen />, 'en'));
    expect(screen.getByTestId('vo2-reason')).toBeTruthy();
    expect(screen.queryByTestId('vo2-value')).toBeNull();
    await fireEvent.press(screen.getByTestId('vo2-edit-profile'));
    expect(mockPush).toHaveBeenCalledWith('/you/edit');
  });

  it('explains how many days are missing', async () => {
    await render(withAppData(<Vo2maxScreen />, 'en', { profile: PROFILE, days: withoutAwakeRest(days) }));
    expect(screen.getByText('Needs a heart rate while you are awake and still on at least 5 of the last 14 days. Now: 0.')).toBeTruthy();
    expect(screen.queryByTestId('vo2-edit-profile')).toBeNull();
  });

  it('shows the estimate, its error, the norm, the inputs and the method', async () => {
    const view = latestVo2(days, PROFILE, 'male');
    if (!view.result.ok) throw new Error('fixture should give an estimate');
    await render(withAppData(<Vo2maxScreen />, 'en', { profile: PROFILE, userData: MAN }));
    expect(screen.getByText(`${Math.round(view.result.value.vo2max)} mL/kg/min`)).toBeTruthy();
    expect(screen.getByText('About 3 in 4 people tested in a lab would be within ±10 mL/kg/min of this.')).toBeTruthy();
    expect(screen.getByText('Men 30 to 39: 49.1 ± 7.5 mL/kg/min (324 people)')).toBeTruthy();
    expect(screen.getByTestId('vo2-norm-position')).toBeTruthy();
    expect(screen.getByText('Predicted from age 36: 208 − 0.7 × age')).toBeTruthy();
    expect(screen.getByText(/came from 10 of 46 well-trained men/)).toBeTruthy();
    expect(screen.getByTestId('vo2-method-level')).toBeTruthy();
    expect(screen.getByTestId('vo2-method-basis')).toHaveTextContent('Based on: Uth 2004; Tanaka 2001; Loe 2016; Castagna 2022; Molina-Garcia 2022');
    expect(screen.getByTestId('vo2-chart')).toBeTruthy();
  });

  it('uses the maximum from the profile and says why there is no comparison', async () => {
    await render(withAppData(<Vo2maxScreen />, 'nl', { profile: { birthYear: null, maxHeartRate: 190 }, userData: MAN }));
    expect(screen.getByText('Uit je profiel')).toBeTruthy();
    expect(screen.getByText('Bij ongeveer 3 op de 4 mensen ligt een labotest binnen ±10 ml/kg/min hiervan.')).toBeTruthy();
    expect(screen.getByTestId('vo2-norm-reason')).toBeTruthy();
  });

  it('the VO2 max screen shows the derivation note', async () => {
    await render(withAppData(<Vo2maxScreen />, 'en', { profile: PROFILE, userData: MAN }));
    expect(screen.getByText('The ratio comes from a study of well-trained men (Uth 2004). For most people, estimates from resting heart rate read about 2 points high (Molina-Garcia 2022).')).toBeTruthy();
    await render(withAppData(<Vo2maxScreen />, 'nl', { profile: PROFILE, userData: MAN }));
    expect(screen.getByText("De verhouding komt uit een studie bij goed getrainde mannen (Uth 2004). Bij de meeste mensen liggen schattingen uit de rusthartslag zo'n 2 punten te hoog (Molina-Garcia 2022).")).toBeTruthy();
  });

  it('uses the observed maximum above the age formula', async () => {
    const observed = { bpm: 190, activityId: 3, at: 1_000 };
    const view = latestVo2(days, PROFILE, 'male', observed.bpm);
    expect(view.result.ok && view.result.value.inputs).toMatchObject({ maxHr: 190, maxHrSource: 'observed' });
    await render(withAppData(<Vo2maxScreen />, 'en', { profile: PROFILE, userData: MAN, observedMaxHr: observed }));
    expect(screen.getByText('Your highest steady minute in a recorded activity')).toBeTruthy();
    expect(within(screen.getByTestId('vo2-input-max')).getByText('190.0 bpm')).toBeTruthy();
  });
});

describe('Healthspan pillars on Body age', () => {
  afterEach(() => {
    delete mockParams.id;
    delete mockParams.sheet;
    mockPush.mockClear();
  });

  it('lists the four pillars as a section and opens one as a sheet', async () => {
    await render(withAppData(<BodyAgeScreen />, 'en', { profile: PROFILE, userData: MAN }));
    for (const id of ['sleep', 'recovery', 'activity', 'fitness']) expect(screen.getByTestId(`body-age-pillar-${id}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('body-age-pillar-activity'));
    expect(screen.getByTestId('health-pillar-activity')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('opens the overview sheet without a combined score and moves to one pillar', async () => {
    mockParams.sheet = 'pillars';
    await render(withAppData(<BodyAgeScreen />, 'en', { profile: PROFILE, userData: MAN }));
    expect(screen.getByTestId('health-pillar')).toBeTruthy();
    expect(screen.getByText(/There is no combined score/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pillar-row-activity'));
    expect(screen.getByTestId('health-pillar-activity')).toBeTruthy();
    expect(screen.queryByTestId('health-pillar')).toBeNull();
  });

  it('says there is not enough data with no days', async () => {
    await render(withAppData(<BodyAgeScreen />, 'en', { days: [] }));
    expect(screen.getAllByText('Not enough data yet')).toHaveLength(4);
  });

  it('closes the sheet', async () => {
    mockParams.sheet = 'pillar';
    mockParams.id = 'sleep';
    await render(withAppData(<BodyAgeScreen />, 'en', { profile: PROFILE }));
    await fireEvent.press(screen.getByTestId('health-pillar-sleep-close'));
    expect(screen.queryByTestId('health-pillar-sleep')).toBeNull();
  });

  it('shows the sleep pillar with its reference, inputs and method', async () => {
    mockParams.sheet = 'pillar';
    mockParams.id = 'sleep';
    await render(withAppData(<BodyAgeScreen />, 'en', { profile: PROFILE }));
    expect(screen.getByTestId('health-pillar-sleep')).toBeTruthy();
    expect(screen.getByTestId('pillar-sleep-reference')).toBeTruthy();
    expect(screen.getByText(/Watson et al., Sleep 2015/)).toBeTruthy();
    expect(screen.getByTestId('pillar-method-level')).toBeTruthy();
  });

  it('compares recovery with the own baseline', async () => {
    mockParams.sheet = 'pillar';
    mockParams.id = 'recovery';
    await render(withAppData(<BodyAgeScreen />, 'en', { profile: PROFILE }));
    expect(screen.getByTestId('pillar-hrv-position')).toBeTruthy();
    expect(screen.getByTestId('pillar-rhr-position')).toBeTruthy();
  });

  it('explains missing recovery nights', async () => {
    mockParams.sheet = 'pillar';
    mockParams.id = 'recovery';
    await render(withAppData(<BodyAgeScreen />, 'en', { days: withoutRestingHr(days) }));
    expect(screen.getByTestId('pillar-rhr-missing')).toBeTruthy();
  });

  it('shows weekly activity against the WHO range', async () => {
    mockParams.sheet = 'pillar';
    mockParams.id = 'activity';
    await render(withAppData(<BodyAgeScreen />, 'nl', { profile: PROFILE }));
    expect(screen.getByTestId('pillar-activity-minutes')).toBeTruthy();
    expect(screen.getByText('WHO: 150 tot 300 minuten per week matig intensief bewegen')).toBeTruthy();
  });

  it('links the fitness pillar to the VO2 max screen', async () => {
    mockParams.sheet = 'pillar';
    mockParams.id = 'fitness';
    await render(withAppData(<BodyAgeScreen />, 'en', { profile: PROFILE, userData: MAN }));
    expect(screen.getByTestId('pillar-fitness-position')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pillar-fitness-open'));
    expect(mockPush).toHaveBeenCalledWith('/health/vo2max');
    expect(screen.queryByTestId('health-pillar-fitness')).toBeNull();
  });

  it('falls back to the overview for an unknown id', async () => {
    mockParams.sheet = 'pillar';
    mockParams.id = 'age';
    await render(withAppData(<BodyAgeScreen />, 'en'));
    expect(screen.getByTestId('health-pillar')).toBeTruthy();
  });
});

describe('Contributor detail sheet', () => {
  beforeEach(() => {
    delete mockParams.id;
    mockParams.sheet = 'contributor';
    mockPush.mockClear();
  });

  afterEach(() => {
    delete mockParams.sheet;
  });

  it('shows one contributor against the WHO target with advice, labs and the way back to the pillars', async () => {
    mockParams.contributor = 'moderateVigorous';
    await render(withAppData(<BodyAgeScreen />, 'en', { profile: PROFILE, userData: MAN }));
    expect(screen.getByTestId('health-contributor-moderateVigorous')).toBeTruthy();
    expect(screen.getByTestId('contributor-gauge')).toBeTruthy();
    expect(screen.getByTestId('contributor-target')).toHaveTextContent('150–300 min/wk');
    expect(screen.getByTestId('contributor-basis')).toHaveTextContent('Target for adults');
    expect(screen.getByTestId('contributor-advice')).toHaveTextContent(/How to move it/);
    expect(screen.getByTestId('contributor-labs')).toHaveTextContent(/None uploaded/);
    expect(screen.getByTestId('contributor-source')).toHaveTextContent(/WHO 2020/);
    await fireEvent.press(screen.getByTestId('contributor-pillars'));
    expect(screen.getByTestId('health-pillar')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('says plainly when no target is published and draws no gauge', async () => {
    mockParams.contributor = 'zones45';
    await render(withAppData(<BodyAgeScreen />, 'en', { profile: PROFILE, userData: MAN }));
    expect(screen.queryByTestId('contributor-gauge')).toBeNull();
    expect(screen.getByTestId('contributor-target-reason')).toHaveTextContent('No published target: follow your own trend');
  });

  it('explains a missing value', async () => {
    mockParams.contributor = 'leanMass';
    await render(withAppData(<BodyAgeScreen />, 'en', { profile: PROFILE, userData: MAN }));
    expect(screen.getByTestId('contributor-reason')).toHaveTextContent('No body measurement entered yet');
  });

  it('falls back to the pillar overview for an unknown contributor', async () => {
    mockParams.contributor = 'nonsense';
    await render(withAppData(<BodyAgeScreen />, 'en', { profile: PROFILE, userData: MAN }));
    expect(screen.getByTestId('health-pillar')).toBeTruthy();
    delete mockParams.contributor;
  });
});

describe('VO2 max fitness level', () => {
  it('classifies the estimate for your age and sex on the five-band scale', async () => {
    const view = latestVo2(days, PROFILE, 'male');
    if (!view.result.ok || view.norm === null) throw new Error('fixture should give a norm');
    const level = fitnessLevel(view.result.value.vo2max, view.norm.norm).level;
    const name = level.charAt(0).toUpperCase() + level.slice(1);
    await render(withAppData(<Vo2maxScreen />, 'en', { profile: PROFILE, userData: MAN }));
    expect(screen.getByTestId('vo2-class')).toHaveTextContent(new RegExp(`^${name} for men aged 30–39 · estimate ±10$`));
    expect(screen.getByTestId(`vo2-scale-${level}-current`)).toBeTruthy();
    expect(screen.getByText(/split that group into fifths/)).toBeTruthy();
  });

  it('shows no level without a sex and says why', async () => {
    await render(withAppData(<Vo2maxScreen />, 'en', { profile: PROFILE, userData: { ...MAN, sex: null } }));
    expect(screen.queryByTestId('vo2-scale')).toBeNull();
    expect(screen.getByTestId('vo2-class-reason')).toHaveTextContent(/Set your sex/);
  });
});

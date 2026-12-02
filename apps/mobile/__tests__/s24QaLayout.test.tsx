import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { formatLongDay } from '@/data/dailyDerived';
import { createFixtureDays, createFixtureDevice } from '@/data/fixtureSource';
import { BUILDING_TERMS } from '@/data/progress';
import { TERMS } from '@/data/terms';
import type { Language } from '@/data/types';
import { translate } from '@/i18n';
import { tabBarFootprint } from '@/ui/TabBar';
import { spacing } from '@/ui/theme';

import { FIXTURE_NOW, withAppData } from './support/appData';
import { FIRST_NIGHT_NOW_S, FIRST_NIGHT_SYNC_S, firstNightDay } from './support/firstNight';

const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };
const mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };
let mockParams: Record<string, string | string[] | undefined> = {};

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockInsets,
}));

import HomeScreen from '@/app/(tabs)/index';
import HealthScreen from '@/app/(tabs)/health';
import SleepScreen from '@/app/(tabs)/sleep';
import TrainingScreen from '@/app/(tabs)/training';
import BriefScreen from '@/app/brief';

const LANGUAGES: readonly Language[] = ['en', 'nl'];

function s24(): void {
  Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
}

beforeEach(() => {
  mockParams = {};
});

afterEach(() => {
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
  Object.assign(mockInsets, { top: 0, bottom: 0 });
  jest.useRealTimers();
});

describe('first-week card at 360 dp, font 1.3', () => {
  const device = { ...createFixtureDevice(FIXTURE_NOW), lastSyncAt: FIRST_NIGHT_SYNC_S };

  it.each(LANGUAGES)('never cuts a row label short in %s', async (language) => {
    jest.useFakeTimers({ now: FIRST_NIGHT_NOW_S * 1000, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'] });
    s24();
    await render(withAppData(<HomeScreen />, language, { days: [firstNightDay()], device }, FIRST_NIGHT_NOW_S));
    const card = within(screen.getByTestId('card-first-week'));
    const shown = BUILDING_TERMS.filter((term) => screen.queryByTestId(`first-week-${term}-row`) !== null);
    expect(shown).toContain('skinTempChange');
    for (const term of shown) {
      const label = screen.getByTestId(`first-week-${term}-name`);
      expect(label).toHaveTextContent(translate(language, TERMS[term].shortName));
      expect(label.props.numberOfLines).toBeUndefined();
      expect(screen.getByTestId(`first-week-${term}-row`).props.accessibilityLabel).toContain(translate(language, TERMS[term].name));
    }
    for (const text of card.getAllByText(/\S/)) {
      expect(text.props.numberOfLines).not.toBe(1);
    }
  });

  it('keeps the long names on a roomy screen', async () => {
    jest.useFakeTimers({ now: FIRST_NIGHT_NOW_S * 1000, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'] });
    await render(withAppData(<HomeScreen />, 'en', { days: [firstNightDay()], device }, FIRST_NIGHT_NOW_S));
    expect(screen.getByTestId('first-week-skinTempChange-name')).toHaveTextContent(translate('en', TERMS.skinTempChange.name));
  });
});

describe('past-day banner at 360 dp, font 1.3', () => {
  const days = createFixtureDays(FIXTURE_NOW);
  const past = days[days.length - 3]?.day ?? '';

  it.each(LANGUAGES)('shows the whole date and a compact way back in %s', async (language) => {
    s24();
    mockParams = { day: past };
    await render(withAppData(<HomeScreen />, language, { days }));
    const viewing = screen.getByTestId('past-day-viewing');
    expect(viewing).toHaveTextContent(translate(language, 'home.viewing', { day: formatLongDay(past, language) }));
    expect(viewing.props.numberOfLines).toBeUndefined();
    expect(viewing).toHaveStyle({ flex: 1 });
    const back = screen.getByTestId('back-today');
    expect(back.props.accessibilityLabel).toBe(translate(language, 'daily.backToToday'));
    expect(within(back).getByText(`${translate(language, 'common.today')} →`)).toBeTruthy();
    expect(back).toHaveStyle({ flexShrink: 0 });
  });

  it('pads the banner pill so a wrapped Dutch date keeps clear of its rounded ends', async () => {
    s24();
    const wednesday = days.find((d) => new Date(`${d.day}T12:00:00Z`).getUTCDay() === 3)?.day ?? past;
    mockParams = { day: wednesday };
    await render(withAppData(<HomeScreen />, 'nl', { days }));
    const viewing = screen.getByTestId('past-day-viewing');
    expect(viewing).toHaveTextContent(translate('nl', 'home.viewing', { day: formatLongDay(wednesday, 'nl') }));
    expect(viewing.props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('past-day-banner')).toHaveStyle({ paddingVertical: spacing.sm });
    expect(within(screen.getByTestId('past-day-banner')).getByTestId('past-day-viewing')).toBeTruthy();
  });

  it('keeps the full Back to today label on a roomy screen', async () => {
    mockParams = { day: past };
    await render(withAppData(<HomeScreen />, 'en', { days }));
    expect(within(screen.getByTestId('back-today')).getByText('Back to today →')).toBeTruthy();
  });
});

function neverCut(text: { props: { numberOfLines?: number; adjustsFontSizeToFit?: boolean } }): boolean {
  return text.props.numberOfLines === undefined || text.props.adjustsFontSizeToFit === true;
}

describe('Today and the brief at 360 dp, font 1.3 in Dutch', () => {
  const days = createFixtureDays(FIXTURE_NOW);
  const latest = days[days.length - 1];
  if (latest === undefined) throw new Error('the fixture has no days');

  it('keeps both halves of the brief readable on the switch', async () => {
    s24();
    await render(withAppData(<BriefScreen />, 'nl', { days }));
    for (const [id, label] of [
      ['brief-slot-morning', 'Ochtendoverzicht'],
      ['brief-slot-evening', 'Avondoverzicht'],
    ] as const) {
      const text = () => within(screen.getByTestId(id)).getByText(label);
      const size = (): number => Number(StyleSheet.flatten(text().props.style).fontSize);
      const full = size();
      const split = { nativeEvent: { lines: [{ text: label.slice(0, -3) }, { text: label.slice(-3) }] } };
      await fireEvent(text(), 'textLayout', split);
      expect(size()).toBeLessThan(full);
      for (let i = 0; i < 12 && text().props.numberOfLines !== undefined; i++) await fireEvent(text(), 'textLayout', split);
      expect(text().props.numberOfLines).toBeUndefined();
      expect(size()).toBeGreaterThanOrEqual(10);
    }
  });

  it('wraps the My day title and span instead of cutting them', async () => {
    s24();
    const workout = { ...(days.flatMap((d) => d.workouts)[0] ?? { zoneSeconds: [0, 300, 600, 600, 300, 0], avgHr: 130, maxHr: 160, source: 'auto' as const, label: null }), start: latest.start + 8 * 3600, end: latest.start + 9 * 3600, possible: false };
    await render(withAppData(<HomeScreen />, 'nl', { days: [...days.slice(0, -1), { ...latest, workouts: [workout] }], activities: [] }));
    const texts = [...screen.getAllByTestId(/^row-.*-title$/), ...screen.getAllByTestId(/^row-.*-span$/)];
    expect(texts.length).toBeGreaterThanOrEqual(4);
    for (const text of texts) expect(text.props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('row-last-sleep-span')).toHaveTextContent(/nodig/);
    expect(screen.getByTestId('row-last-sleep-body')).toHaveStyle({ flex: 1, minWidth: 0 });
  });

  it('fits the Load ring caption inside the ring', async () => {
    s24();
    const load = { ...latest.load, value: 8, reason: null };
    await render(withAppData(<HomeScreen />, 'nl', { days: [...days.slice(0, -1), { ...latest, load, loadSoFar: null }] }));
    const caption = within(screen.getByTestId('ring-load')).getByText('van 100');
    expect(neverCut(caption)).toBe(true);
    expect(caption.props.adjustsFontSizeToFit).toBe(true);
  });

  it('keeps the past-day banner whole under the Today header', async () => {
    s24();
    const past = days[days.length - 3]?.day ?? '';
    mockParams = { day: past };
    await render(withAppData(<HomeScreen />, 'nl', { days }));
    expect(screen.getByTestId('past-day-viewing').props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('past-day-viewing')).toHaveTextContent(translate('nl', 'home.viewing', { day: formatLongDay(past, 'nl') }));
    const label = screen.getByTestId('day-label-text');
    expect(label).toHaveTextContent(formatLongDay(past, 'nl'));
    expect(neverCut(label)).toBe(true);
    expect(screen.getByTestId('battery-chip')).toBeTruthy();
    expect(screen.getByTestId('bell')).toBeTruthy();
  });
});

describe('phone check of 30 November', () => {
  const days = createFixtureDays(FIXTURE_NOW);
  const past = days[days.length - 3]?.day ?? '';

  it.each(LANGUAGES)('keeps the Today stepper off the streak chip, bell and battery row on a past day in %s', async (language) => {
    mockParams = { day: past };
    await render(withAppData(<HomeScreen />, language, { days }));
    const top = screen.getByTestId('header-top');
    expect(within(top).getByTestId('streak-chip')).toBeTruthy();
    expect(within(top).getByTestId('bell')).toBeTruthy();
    expect(within(top).queryByTestId('day-label')).toBeNull();
    const stepper = screen.getByTestId('header-stepper');
    expect(within(stepper).getByTestId('day-label')).toBeTruthy();
    expect(within(stepper).queryByTestId('streak-chip')).toBeNull();
  });

  it.each(LANGUAGES.flatMap((language) => [1, 1.3].map((fontScale) => [language, fontScale] as const)))('gives the stepper its own row on a narrow phone, also on today, so TODAY keeps its size in %s at font %s', async (language, fontScale) => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale });
    jest.useFakeTimers({ now: FIXTURE_NOW });
    await render(withAppData(<HomeScreen />, language, { days }));
    expect(within(screen.getByTestId('header-stepper')).getByTestId('day-label')).toBeTruthy();
    expect(within(screen.getByTestId('header-top')).queryByTestId('day-label')).toBeNull();
  });

  it.each(LANGUAGES)('keeps the Load ring caption inside the ring in %s', async (language) => {
    mockParams = { day: past };
    await render(withAppData(<TrainingScreen />, language, { days }));
    const caption = screen.getByTestId('ring-load-detail-caption');
    expect(caption.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
    expect(Number(StyleSheet.flatten(caption.props.style).maxWidth)).toBeLessThanOrEqual(124);
  });

  it('gives the day stepper its own row under the header, as drawn', async () => {
    jest.useFakeTimers({ now: FIXTURE_NOW });
    await render(withAppData(<HomeScreen />, 'en', { days }));
    expect(within(screen.getByTestId('header-stepper')).getByTestId('day-label')).toBeTruthy();
    expect(within(screen.getByTestId('header-top')).queryByTestId('day-label')).toBeNull();
  });

  it('keeps every night vital value next to its name: the chip and the badge sit under the name', async () => {
    s24();
    await render(withAppData(<SleepScreen />, 'en', { days }));
    for (const id of ['vital-hrv', 'vital-rhr', 'vital-spo2', 'vital-skin-temp']) {
      expect(screen.getByTestId(`${id}-value`)).toBeTruthy();
      const below = screen.getByTestId(`${id}-below`);
      expect(within(below).getByTestId(`${id}-level`)).toBeTruthy();
      expect(within(screen.getByTestId(`${id}-name-column`)).getByTestId(`${id}-below`)).toBeTruthy();
      expect(Number(StyleSheet.flatten(below.props.style).marginBottom)).toBeGreaterThanOrEqual(spacing.sm);
    }
  });

  it.each(LANGUAGES)('names the viewed day in the zones heading, not today, in %s', async (language) => {
    mockParams = { day: past };
    await render(withAppData(<TrainingScreen />, language, { days }));
    expect(screen.getByTestId('load-zones-title')).toHaveTextContent(translate(language, 'loadScreen.zones.titleDay'));
    expect(screen.queryByText(translate(language, 'loadScreen.zones.title'))).toBeNull();
  });

  it.each(LANGUAGES)('says "so far" in the evening review opened before 18:00, and drops it after, in %s', async (language) => {
    jest.useFakeTimers({ now: new Date(FIXTURE_NOW.getTime()).setHours(7, 30) });
    mockParams = { slot: 'evening' };
    const { unmount } = await render(withAppData(<BriefScreen />, language, { days }));
    expect(screen.getByTestId('evening-summary')).toHaveTextContent(new RegExp(`^${translate(language, 'evening.lead.hardSoFar')}`));
    await unmount();
    jest.setSystemTime(new Date(FIXTURE_NOW.getTime()).setHours(19, 0));
    await render(withAppData(<BriefScreen />, language, { days }));
    expect(screen.getByTestId('evening-summary')).toHaveTextContent(new RegExp(`^${translate(language, 'evening.lead.hard')}`));
  });

  it.each(LANGUAGES)('keeps "so far" off a finished quiet day, also when the latest day is yesterday, in %s', async (language) => {
    const last = days[days.length - 1];
    if (last === undefined) throw new Error('no fixture day');
    const quiet = [...days.slice(0, -1), { ...last, load: { ...last.load, value: null, reason: 'no-data' } }];
    const morningAfter = new Date(FIXTURE_NOW.getTime() + 86_400_000).setHours(7, 30);
    jest.useFakeTimers({ now: morningAfter });
    mockParams = { slot: 'evening' };
    await render(withAppData(<BriefScreen />, language, { days: quiet }));
    expect(screen.getByTestId('evening-summary')).not.toHaveTextContent(translate(language, 'evening.lead.hardSoFar'), { exact: false });
    expect(screen.getByTestId('evening-summary')).not.toHaveTextContent(/so far|Tot nu toe/);
  });

  it('counts one night in the Week note', () => {
    expect(translate('en', 'sleepDay.fewEarlierOne')).toContain('1 night ');
    expect(translate('nl', 'sleepDay.fewEarlierOne')).toContain('1 nacht ');
  });
});

describe('floating bottom bar', () => {
  const tabs: ReadonlyArray<[string, () => ReactNode]> = [
    ['Today', () => <HomeScreen />],
    ['Sleep', () => <SleepScreen />],
    ['Training', () => <TrainingScreen />],
    ['Health', () => <HealthScreen />],
  ];

  it.each(tabs)('leaves room under the last card of %s for the bar, the Coach button and the nav inset', async (_name, tab) => {
    s24();
    Object.assign(mockInsets, { bottom: 48 });
    await render(withAppData(<>{tab()}</>));
    const bodies = screen.getAllByTestId('screen-body');
    for (const body of bodies) {
      const style = StyleSheet.flatten(body.props.style);
      expect(typeof style.paddingBottom).toBe('number');
      expect(Number(style.paddingBottom)).toBeGreaterThanOrEqual(48 + tabBarFootprint(true) + spacing.lg);
    }
  });

  it('measures the bar from its own sizes', () => {
    expect(tabBarFootprint(true)).toBe(12 + 60);
    expect(tabBarFootprint(false)).toBe(16 + 64);
  });
});

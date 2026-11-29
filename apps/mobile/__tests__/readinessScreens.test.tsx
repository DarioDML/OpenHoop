import { ALGO } from '@openhoop/analytics';
import type { DayRecord, Derived, HrvTrendRecord, OffNightRecord } from '@openhoop/core';

import { formatLongDay } from '@/data/dailyDerived';
import { formatShortDay } from '@/lib/format';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';

import { addDays, visibleReadiness } from '@/data/derived';
import { createFixtureDays, createFixtureSettings } from '@/data/fixtureSource';
import type { JournalAnswer } from '@/data/userData';
import { defaultUserData } from '@/data/userData';

import { FIXTURE_NOW, withAppData } from './support/appData';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), back: jest.fn(), replace: (href: unknown) => mockReplace(href), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import ReadinessScreen from '@/app/readiness/index';
import RecoveryTrendsScreen from '@/app/recovery/trends';
import ImpactsScreen from '@/app/recovery/impacts';
import VitalScreen from '@/app/health/vital/[vital]';

const days = createFixtureDays(FIXTURE_NOW);

beforeEach(() => {
  mockPush.mockClear();
  mockReplace.mockClear();
  mockParams = {};
});

function scoredDays(value: number) {
  return days.map((d, i) => (i === days.length - 1 ? { ...d, readiness: { ...d.readiness, value, reason: null }, readinessCalibrating: false } : d));
}

describe('Readiness screen', () => {
  it('shows the band inside the ring and a verdict built from the contributors', async () => {
    await render(withAppData(<ReadinessScreen />, 'en', { days: scoredDays(52) }));
    const ring = within(screen.getByTestId('ring-readiness-detail'));
    expect(ring.getByText('Medium')).toBeTruthy();
    expect(screen.getByTestId('readiness-verdict')).toHaveTextContent(/Train, but keep it moderate\.$/);
  });

  it('shows the day passed in the link instead of today', async () => {
    const past = days.map((d, i) => (i === days.length - 2 ? { ...d, readiness: { ...d.readiness, value: 84, reason: null }, readinessCalibrating: false } : i === days.length - 1 ? { ...d, readiness: { ...d.readiness, value: 52, reason: null }, readinessCalibrating: false } : d));
    const day = past[past.length - 2]?.day;
    mockParams = { day };
    await render(withAppData(<ReadinessScreen />, 'en', { days: past }));
    expect(screen.getByTestId('readiness-verdict')).toHaveTextContent('Your body has recovered well. A good day to push.');
    await fireEvent.press(screen.getByTestId('row-hrv'));
    expect(mockPush).toHaveBeenCalledWith(`/health/vital/hrv?day=${day}`);
    expect(screen.getByTestId('past-day-label')).toHaveTextContent(formatLongDay(day ?? '', 'en'));
  });

  it('shows no date line for today', async () => {
    await render(withAppData(<ReadinessScreen />));
    expect(screen.queryByTestId('past-day-label')).toBeNull();
  });

  it('praises a high score', async () => {
    await render(withAppData(<ReadinessScreen />, 'en', { days: scoredDays(84) }));
    expect(screen.getByTestId('readiness-verdict')).toHaveTextContent('Your body has recovered well. A good day to push.');
  });

  it('links the load target card to the target screen', async () => {
    await render(withAppData(<ReadinessScreen />));
    expect(screen.getByTestId('card-load-target-range')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('card-load-target'));
    expect(mockPush).toHaveBeenCalledWith('/training/target');
  });

  it('says the load target is still calibrating without load history', async () => {
    await render(withAppData(<ReadinessScreen />, 'en', { days: days.slice(-2) }));
    expect(screen.getByTestId('card-load-target-calibrating')).toBeTruthy();
  });

  it('lists every contributor against its baseline and links to its detail', async () => {
    await render(withAppData(<ReadinessScreen />));
    for (const id of ['hrv', 'rhr', 'sleep', 'resp', 'spo2', 'temp']) expect(screen.getByTestId(`row-${id}`)).toBeTruthy();
    expect(screen.getByTestId('row-hrv-caption')).toHaveTextContent(/^Baseline \d+ ms$/);
    expect(screen.getByTestId('row-hrv-chip')).toHaveTextContent(/^(= normal|↑ \d+% higher|↓ \d+% lower)$/);
    await fireEvent.press(screen.getByTestId('row-hrv'));
    expect(mockPush).toHaveBeenCalledWith('/health/vital/hrv');
    await fireEvent.press(screen.getByTestId('row-sleep'));
    expect(mockPush).toHaveBeenCalledWith('/sleep');
  });

  it('explains a contributor in place without navigating', async () => {
    await render(withAppData(<ReadinessScreen />));
    await fireEvent.press(screen.getByTestId('row-rhr-name'));
    expect(screen.getByTestId('about-sheet')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('scrolls the selected metric tab into view', async () => {
    const scrollTo = jest.fn();
    const proto = ScrollView.prototype as { scrollTo: (options: { x: number; animated: boolean }) => void };
    const original = proto.scrollTo;
    proto.scrollTo = scrollTo;
    try {
      mockParams = { vital: 'skin-temperature' };
      await render(withAppData(<VitalScreen />));
      await fireEvent(screen.getByTestId('pill-wrap-hrv'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 60, height: 40 } } });
      expect(scrollTo).not.toHaveBeenCalled();
      await fireEvent(screen.getByTestId('pill-wrap-skin-temperature'), 'layout', { nativeEvent: { layout: { x: 380, y: 0, width: 110, height: 40 } } });
      expect(scrollTo).toHaveBeenCalledWith({ x: 364, animated: false });
    } finally {
      proto.scrollTo = original;
    }
  });

  it('shows skin temperature as a deviation in the chosen units', async () => {
    const last = days[days.length - 1];
    if (last === undefined) throw new Error('no fixture day');
    const tempDays = [...days.slice(0, -1), { ...last, skinTempDeviationC: { ...last.skinTempDeviationC, value: -0.4, reason: null } }];
    await render(withAppData(<ReadinessScreen />, 'en', { days: tempDays, settings: { ...createFixtureSettings('en', FIXTURE_NOW), units: 'imperial' } }));
    expect(screen.getByTestId('row-temp-value')).toHaveTextContent('−0.7 °F');
    expect(screen.getByTestId('row-temp-caption')).toHaveTextContent('Change from your baseline');
  });

  it('links impacts and trends and draws the last seven days', async () => {
    await render(withAppData(<ReadinessScreen />));
    expect(screen.getAllByTestId(/^chart-readiness-week-/)).toHaveLength(7);
    await fireEvent.press(screen.getByTestId('link-impacts'));
    expect(mockPush).toHaveBeenCalledWith('/recovery/impacts');
    await fireEvent.press(screen.getByTestId('link-trends'));
    expect(mockPush).toHaveBeenCalledWith('/recovery/trends');
  });

  it('keeps the signed contributions, the explanation and the level note', async () => {
    await render(withAppData(<ReadinessScreen />));
    expect(screen.getByTestId('card-contributions')).toBeTruthy();
    expect(screen.getByText('How it is computed')).toBeTruthy();
    expect(screen.getByTestId('readiness-level')).toHaveTextContent(/not measured yet/);
    await fireEvent.press(screen.getByTestId('readiness-about'));
    expect(screen.getByTestId('about-sheet')).toBeTruthy();
  });
});

describe('Readiness trends', () => {
  function trendDays(values: ReadonlyArray<number | null>) {
    const tail = days.slice(-values.length);
    return tail.map((d, i) => ({ ...d, readiness: { ...d.readiness, value: values[i] ?? null, reason: values[i] === null ? 'no-data' : null }, readinessCalibrating: false }));
  }

  it('draws a bar per day with an average and a band split', async () => {
    await render(withAppData(<RecoveryTrendsScreen />, 'en', { days: trendDays([71, 48, 29, 80, 66, 54, 62]) }));
    expect(screen.getAllByTestId(/^chart-readiness-\d{4}/)).toHaveLength(7);
    expect(screen.getByTestId('avg-readiness')).toHaveTextContent('avg 59%');
    expect(screen.getByTestId('count-high')).toHaveTextContent('2 high days');
    expect(screen.getByTestId('count-medium')).toHaveTextContent('4 medium');
    expect(screen.getByTestId('count-low')).toHaveTextContent('1 low');
    expect(screen.getByTestId('card-hrv')).toBeTruthy();
    expect(screen.getByTestId('card-rhr')).toBeTruthy();
  });

  it('asks the coach about the lowest day', async () => {
    const data = trendDays([71, 48, 29, 80, 66, 54, 62]);
    const lowDay = data[2]?.day ?? '';
    await render(withAppData(<RecoveryTrendsScreen />, 'en', { days: data }));
    const weekday = new Date(`${lowDay}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
    const question = `What dragged ${weekday} down?`;
    expect(screen.getByTestId('trends-coach')).toHaveTextContent(question);
    await fireEvent.press(screen.getByTestId('trends-coach'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/coach', params: { ask: question } });
  });

  it('averages per week on the month view', async () => {
    await render(withAppData(<RecoveryTrendsScreen />));
    await fireEvent.press(screen.getByRole('tab', { name: '1M' }));
    expect(screen.getByText('Weekly average')).toBeTruthy();
    expect(screen.getAllByTestId(/^chart-readiness-\d{4}/).length).toBeLessThanOrEqual(6);
  });
});

describe('Readiness impacts', () => {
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

  it('ranks journal behaviours by their effect on next-day readiness', async () => {
    await render(withAppData(<ImpactsScreen />, 'en', { userData: { ...defaultUserData(), onboardingDone: true, journal: taggedJournal() } }));
    expect(screen.getByTestId('behaviour-sauna-value')).toHaveTextContent(/^\+\d+%$/);
    expect(screen.getByTestId('behaviour-alcohol-value')).toHaveTextContent(/^−\d+%$/);
    expect(screen.getByTestId('behaviour-sauna-caption')).toHaveTextContent(/^\d+ logged days · (High|Medium|Low) confidence$/);
    expect(screen.getByTestId('behaviour-sauna-bar')).toBeTruthy();
    expect(screen.getByTestId('needs-late-meal')).toHaveTextContent('Late meal: 2 of 5 days logged.');
    expect(screen.queryByTestId('needs-melatonin')).toBeNull();
  });

  it('explains how impacts work from the header', async () => {
    await render(withAppData(<ImpactsScreen />));
    await fireEvent.press(screen.getByTestId('impacts-info'));
    expect(within(screen.getByTestId('impacts-info-sheet')).getByText('Correlation, not proof')).toBeTruthy();
  });

  it('sends an empty journal to the journal and keeps the computed impacts', async () => {
    await render(withAppData(<ImpactsScreen />));
    expect(screen.getByTestId('behaviours-empty')).toBeTruthy();
    expect(screen.queryByTestId('needs-more')).toBeNull();
    expect(screen.getAllByTestId(/^impact-(sleep|load)$/).length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByText('Open journal'));
    expect(mockPush).toHaveBeenCalledWith('/journal');
  });
});

describe('Vital page', () => {
  function withShare(share: Derived): DayRecord[] {
    const last = days[days.length - 1];
    if (last === undefined) throw new Error('no fixture day');
    return [...days.slice(0, -1), { ...last, hrvBeatsRejected: share }];
  }

  it('the HRV page shows the share of beats set aside', async () => {
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'en', { days: withShare({ value: 0.034, reason: null, coverage: 0.9, algo: ALGO.hrv }) }));
    const row = within(screen.getByTestId('row-beats-set-aside'));
    expect(row.getByText('Beats set aside')).toBeTruthy();
    expect(row.getByText('3%')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('row-beats-set-aside-name'));
    expect(screen.getByText('Share of heartbeats set aside as artefacts')).toBeTruthy();
  });

  it('the row explains a missing share', async () => {
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'nl', { days: withShare({ value: null, reason: 'low-coverage', coverage: null, algo: ALGO.hrv }) }));
    expect(within(screen.getByTestId('row-beats-set-aside')).getByText('Weggelaten slagen')).toBeTruthy();
    expect(screen.getByTestId('row-beats-set-aside-why')).toHaveTextContent('Te weinig signaal ›');
    expect(screen.queryByText(/%$/)).toBeNull();
  });

  it('shows the share only on the HRV page', async () => {
    mockParams = { vital: 'resting-heart-rate' };
    await render(withAppData(<VitalScreen />, 'en', { days: withShare({ value: 0.034, reason: null, coverage: 0.9, algo: ALGO.hrv }) }));
    expect(screen.queryByTestId('row-beats-set-aside')).toBeNull();
  });

  it('shows one status chip under the value and the level note as footer', async () => {
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />));
    expect(screen.getAllByTestId('chip-status')).toHaveLength(1);
    expect(screen.getByTestId('chip-status')).toHaveTextContent(/^(✓ within \d+–\d+|! \d+% (over|under) baseline)$/);
    expect(screen.getByTestId('baseline-pct')).toBeTruthy();
    expect(screen.getByTestId('metric-level')).toHaveTextContent(/beat-to-beat timing/);
    expect(screen.getByTestId('night-curve')).toBeTruthy();
  });

  it('labels the metric tabs with short names and switches between them', async () => {
    mockParams = { vital: 'resting-heart-rate' };
    await render(withAppData(<VitalScreen />));
    expect(within(screen.getByTestId('pill-resting-heart-rate')).getByText('Resting HR')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pill-blood-oxygen'));
    expect(mockReplace).toHaveBeenCalledWith('/health/vital/blood-oxygen');
  });

  it('keeps the past day when switching metrics', async () => {
    const day = days[days.length - 2]?.day;
    mockParams = { vital: 'resting-heart-rate', day };
    await render(withAppData(<VitalScreen />));
    expect(screen.getByTestId('metric-hero-name')).toHaveTextContent(`Night of ${formatShortDay(day ?? '', 'en')}`);
    await fireEvent.press(screen.getByTestId('pill-blood-oxygen'));
    expect(mockReplace).toHaveBeenCalledWith(`/health/vital/blood-oxygen?day=${day}`);
  });

  it('shows skin temperature as a deviation and keeps the measured value, in the chosen units', async () => {
    const last = days[days.length - 1];
    if (last === undefined) throw new Error('no fixture day');
    const tempDays = [...days.slice(0, -1), { ...last, skinTempC: { ...last.skinTempC, value: 34, reason: null }, skinTempDeviationC: { ...last.skinTempDeviationC, value: -0.4, reason: null } }];
    mockParams = { vital: 'skin-temperature' };
    await render(withAppData(<VitalScreen />, 'en', { days: tempDays, settings: { ...createFixtureSettings('en', FIXTURE_NOW), units: 'imperial' } }));
    expect(screen.getByTestId('metric-value')).toHaveTextContent('−0.7 °F');
    expect(screen.getByTestId('metric-absolute')).toHaveTextContent('Measured skin temperature: 93.2 °F');
    expect(screen.getByTestId('baseline-range')).toHaveTextContent(/°F$/);
  });
});

describe('Readiness 7-day HRV and unusual night', () => {
  const lastIndex = days.length - 1;
  const lastDay = days[lastIndex]?.day ?? '';
  const trendRecord = (o: Partial<HrvTrendRecord>): HrvTrendRecord => ({
    algo: ALGO.hrvTrend,
    reason: null,
    meanLn: Math.log(54),
    low: Math.log(56),
    high: Math.log(64),
    status: 'below',
    nights: 7,
    referenceNights: 28,
    ...o,
  });
  const flagRecord = (level: OffNightRecord['level'], run = level === 'repeat' ? 2 : 1): OffNightRecord => ({
    algo: ALGO.offNight,
    reason: null,
    flagged: true,
    level,
    run,
    signals: [
      { signal: 'restingHr', z: 3 },
      { signal: 'respiratory', z: 2.5 },
    ],
    checks: [
      { signal: 'restingHr', value: 58, centre: 54, spread: 1.3333, z: 3 },
      { signal: 'respiratory', value: 16, centre: 15, spread: 0.4, z: 2.5 },
      { signal: 'skinTemp', value: null, centre: 33.4, spread: 0.15, z: null },
      { signal: 'lnRmssd', value: Math.log(52), centre: Math.log(60), spread: 0.08, z: (Math.log(52) - Math.log(60)) / 0.08 },
    ],
  });
  const withRecords = (trend: Readonly<Record<number, HrvTrendRecord>>, flag: OffNightRecord | null = null): DayRecord[] =>
    days.map((d, i) => ({
      ...d,
      ...(trend[i] === undefined ? {} : { hrvTrend: trend[i] }),
      ...(flag !== null && i === lastIndex ? { offNight: flag, skinTempC: { ...d.skinTempC, value: null, reason: 'low-coverage' } } : {}),
    }));

  type Rendered = ReturnType<typeof screen.toJSON>;
  const textOf = (node: Rendered): string => {
    if (node === null) return '';
    if (Array.isArray(node)) return node.map(textOf).join(' ');
    return (node.children ?? []).map((child) => (typeof child === 'string' ? child : textOf(child))).join(' ');
  };
  const findNode = (node: Rendered, id: string): Rendered => {
    if (node === null) return null;
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = findNode(child, id);
        if (found !== null) return found;
      }
      return null;
    }
    if (node.props.testID === id) return node;
    for (const child of node.children ?? []) {
      if (typeof child === 'string') continue;
      const found = findNode(child, id);
      if (found !== null) return found;
    }
    return null;
  };
  const textIn = (id: string): string => textOf(findNode(screen.toJSON(), id));
  const idsOf = (node: Rendered): string[] => {
    if (node === null) return [];
    if (Array.isArray(node)) return node.flatMap(idsOf);
    const own = typeof node.props.testID === 'string' ? [node.props.testID] : [];
    return [...own, ...(node.children ?? []).flatMap((child) => (typeof child === 'string' ? [] : idsOf(child)))];
  };

  it('the trend card shows the status and the band', async () => {
    await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords({ [lastIndex - 1]: trendRecord({}), [lastIndex]: trendRecord({}) }) }));
    expect(screen.getByTestId('card-hrv-trend-status')).toHaveTextContent('Below your normal');
    expect(screen.getByTestId('card-hrv-trend-value')).toHaveTextContent('54 ms');
    expect(screen.getByTestId('card-hrv-trend-sub')).toHaveTextContent('Your normal is 56–64 ms. The 7-day average has been under it for 2 days.');
    expect(screen.getByTestId('card-hrv-trend-chart')).toBeTruthy();
    expect(screen.getByTestId('card-hrv-trend-legend')).toHaveTextContent(/7-day average.*Your normal/);
    expect(screen.getByTestId('card-hrv-trend-end')).toHaveTextContent('Today');
  });

  it('says in weeks how long the average stayed inside the normal', async () => {
    const all = Object.fromEntries(days.map((_, i) => [i, trendRecord({ status: 'within', meanLn: Math.log(59) })]));
    await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords(all) }));
    expect(screen.getByTestId('card-hrv-trend-status')).toHaveTextContent('Within your normal');
    expect(screen.getByTestId('card-hrv-trend-sub')).toHaveTextContent('Your normal is 56–64 ms. The 7-day average has stayed inside it for the past 5 weeks.');
  });

  it('the trend card shows the reason while building', async () => {
    const building = trendRecord({ reason: 'needs-history', low: null, high: null, status: null, meanLn: Math.log(58), referenceNights: 16 });
    await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords({ [lastIndex]: building }) }));
    expect(screen.getByTestId('card-hrv-trend-status')).toHaveTextContent('Still learning your normal');
    expect(screen.getByTestId('card-hrv-trend-value')).toHaveTextContent('58 ms');
    expect(screen.getByTestId('card-hrv-trend-sub')).toHaveTextContent('This is your 7-day average. Your normal comes from the 28 nights before this week. You have 16 of them so far.');
    await render(withAppData(<ReadinessScreen />, 'nl', { days: withRecords({ [lastIndex]: building }) }));
    expect(screen.getByTestId('card-hrv-trend-sub')).toHaveTextContent('Dit is je gemiddelde over 7 dagen. Je normaal komt uit de 28 nachten voor deze week. Daarvan heb je er nu 16.');
    await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords({ [lastIndex]: { ...building, referenceNights: 0 } }) }));
    expect(screen.getByTestId('card-hrv-trend-sub')).toHaveTextContent('This is your 7-day average. Your normal comes from the 28 nights before this week. You have 0 of them so far.');
    expect(screen.getByTestId('card-hrv-trend-progress')).toHaveProp('accessibilityLabel', '0 of 28 nights');
    await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords({ [lastIndex]: building }) }));
    expect(screen.getByTestId('card-hrv-trend-progress')).toHaveProp('accessibilityLabel', '16 of 28 nights');
    expect(screen.getByTestId('card-hrv-trend-next')).toHaveTextContent(`Comparison from ${formatLongDay(addDays(lastDay, 12), 'en')}If you keep wearing the band at night.`);
    expect(screen.queryByTestId('card-hrv-trend-legend-normal')).toBeNull();
  });

  it('the trend card says how many more nights the week needs', async () => {
    const needs = trendRecord({ reason: 'low-coverage', low: null, high: null, status: null, meanLn: null, nights: 2 });
    const sparse = withRecords({ [lastIndex]: needs }).map((d, i) =>
      i >= lastIndex - 6 && i !== lastIndex - 5 && i !== lastIndex - 2 ? { ...d, hrv: { ...d.hrv, value: null, reason: 'no-sleep' } } : d,
    );
    await render(withAppData(<ReadinessScreen />, 'en', { days: sparse }));
    expect(screen.getByTestId('card-hrv-trend-status')).toHaveTextContent('Needs one more night');
    expect(screen.getByTestId('card-hrv-trend-sub')).toHaveTextContent('The 7-day average uses at least 3 of the last 7 nights. The band recorded 2. It was off your wrist on the other 5.');
    expect(screen.getByTestId('card-hrv-trend-week')).toHaveProp('accessibilityLabel', '2 of the last 7 nights recorded');
    expect(screen.getAllByTestId(/^card-hrv-trend-night-/)).toHaveLength(7);
    expect(screen.getByTestId('card-hrv-trend-next')).toHaveTextContent('Expected tomorrow morningIf you wear the band tonight.');
    expect(screen.queryByTestId('card-hrv-trend-chart')).toBeNull();
  });

  it('hides the trend card when the day has no trend', async () => {
    await render(withAppData(<ReadinessScreen />));
    expect(screen.queryByTestId('card-hrv-trend')).toBeNull();
  });

  it('the trend card explains itself in place', async () => {
    await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords({ [lastIndex]: trendRecord({}) }) }));
    await fireEvent.press(screen.getByTestId('card-hrv-trend-name'));
    const sheet = within(screen.getByTestId('about-sheet'));
    expect(sheet.getByText('HRV, 7-day average')).toBeTruthy();
    expect(sheet.getByText('Your week against your normal')).toBeTruthy();
    expect(screen.getByTestId('about-fact-0')).toHaveTextContent(/Your 7-day average.*54 ms.*Average of the last 7 nights, 19 to 25 Nov/);
    expect(screen.getByTestId('about-fact-1')).toHaveTextContent(/Your normal.*56–64 ms.*From the 28 nights before this week/);
    expect(sheet.getByText('At least 3 of 7 nights')).toBeTruthy();
    expect(screen.getByTestId('about-basis')).toHaveTextContent('Based on: Plews 2014; Nuuttila 2022');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('the flag shows only for first and repeat levels', async () => {
    const { rerender } = await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords({}, flagRecord('first')) }));
    expect(screen.getByTestId('card-unusual-night-headline')).toHaveTextContent('2 of 3 signals outside your usual range');
    expect(screen.getByTestId('card-unusual-night-sub')).toHaveTextContent('Skin temperature wasn’t recorded, so 3 signals were compared.');
    expect(screen.getByTestId('card-unusual-night-restingHr-delta')).toHaveTextContent('+4 bpm');
    expect(screen.getByTestId('card-unusual-night-restingHr-detail')).toHaveTextContent('58 bpm. Usual 51–57');
    expect(screen.getByTestId('card-unusual-night-respiratory-detail')).toHaveTextContent('16.0 /min. Usual 14.2–15.8');
    expect(screen.getByTestId('card-unusual-night-lnRmssd-status')).toHaveTextContent('Within usual');
    expect(screen.getByTestId('card-unusual-night-skinTemp-status')).toHaveTextContent('Not recorded');
    expect(screen.queryByTestId('card-unusual-night-skinTemp-track')).toBeNull();
    expect(screen.getByTestId('card-unusual-night-foot')).toHaveTextContent('This sits beside Readiness and doesn’t change it. One night on its own often means little.');
    await rerender(withAppData(<ReadinessScreen />, 'en', { days: withRecords({}, flagRecord('repeat')) }));
    expect(screen.getByTestId('card-unusual-night-headline')).toHaveTextContent('Second unusual night in a row');
    expect(screen.getByTestId('card-unusual-night-sub')).toHaveTextContent('Resting heart rate and respiratory rate were above your usual again.');
    expect(screen.getByTestId('card-unusual-night-foot')).toHaveTextContent('Two nights in a row is worth keeping in mind. Readiness is worked out as usual and doesn’t include this.');
    await rerender(withAppData(<ReadinessScreen />, 'en', { days: withRecords({}, flagRecord('repeat', 3)) }));
    expect(screen.getByTestId('card-unusual-night-headline')).toHaveTextContent('3 unusual nights in a row');
    expect(screen.getByTestId('card-unusual-night-foot')).toHaveTextContent('3 nights in a row is worth keeping in mind. Readiness is worked out as usual and doesn’t include this.');
    await rerender(withAppData(<ReadinessScreen />, 'en', { days: withRecords({}, flagRecord('quiet')) }));
    expect(screen.queryByTestId('card-unusual-night')).toBeNull();
    await rerender(withAppData(<ReadinessScreen />, 'en', { days: withRecords({}, { ...flagRecord('none'), flagged: false }) }));
    expect(screen.queryByTestId('card-unusual-night')).toBeNull();
  });

  it('the flag never changes the Readiness score', async () => {
    const plain = withRecords({});
    const { rerender } = await render(withAppData(<ReadinessScreen />, 'en', { days: plain }));
    const without = textIn('ring-readiness-detail');
    const flagged = withRecords({}, flagRecord('first')).map((d, i) => (i === lastIndex ? { ...d, skinTempC: plain[i]?.skinTempC ?? d.skinTempC } : d));
    await rerender(withAppData(<ReadinessScreen />, 'en', { days: flagged }));
    expect(screen.getByTestId('card-unusual-night')).toBeTruthy();
    expect(without).not.toBe('');
    expect(textIn('ring-readiness-detail')).toBe(without);
  });

  it('the flag never says illness', async () => {
    for (const language of ['en', 'nl'] as const) {
      await render(withAppData(<ReadinessScreen />, language, { days: withRecords({}, flagRecord('repeat')) }));
      const card = textIn('card-unusual-night');
      await fireEvent.press(screen.getByTestId('card-unusual-night-name'));
      const text = `${card} ${textIn('about-sheet')}`.toLowerCase();
      expect(text.length).toBeGreaterThan(200);
      expect(text).not.toMatch(/\bill|ziek|infect|covid|fever|koorts/);
    }
  });

  it('puts the unusual night above the load target and the 7-day HRV below it', async () => {
    await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords({ [lastIndex]: trendRecord({}) }, flagRecord('first')) }));
    const ids = idsOf(screen.toJSON());
    const at = (id: string): number => ids.indexOf(id);
    expect(at('card-unusual-night')).toBeGreaterThan(-1);
    expect(at('card-unusual-night')).toBeLessThan(at('card-load-target'));
    expect(at('card-load-target')).toBeLessThan(at('card-hrv-trend'));
    expect(at('card-hrv-trend')).toBeLessThan(at('card-vs-baseline'));
  });

  it('the flag explains itself in place', async () => {
    await render(withAppData(<ReadinessScreen />, 'en', { days: withRecords({}, flagRecord('first')) }));
    await fireEvent.press(screen.getByTestId('card-unusual-night-name'));
    const sheet = within(screen.getByTestId('about-sheet'));
    expect(sheet.getByText('Several signals off at the same time')).toBeTruthy();
    expect(sheet.getByText('Last night')).toBeTruthy();
    expect(screen.getByTestId('about-fact-0')).toHaveTextContent(/Resting heart rate.*Usual 51–57 bpm.*58 bpm/);
    expect(screen.getByTestId('about-fact-1')).toHaveTextContent(/Respiratory rate.*Usual 14.2–15.8 \/min.*16.0/);
    expect(screen.getByTestId('about-fact-2')).toHaveTextContent(/Skin temperature.*Not recorded, too little signal/);
    expect(sheet.getByText('Never changes Readiness')).toBeTruthy();
    expect(sheet.getByText('Starts after 28 nights')).toBeTruthy();
    expect(sheet.getByText('Late nights, alcohol, travel and hard sessions can all move these signals together. False alarms are common, and it is not a diagnosis.')).toBeTruthy();
    expect(screen.getByTestId('about-basis')).toHaveTextContent('Based on: Mishra 2020; Natarajan 2020; Smarr 2020');
  });
});

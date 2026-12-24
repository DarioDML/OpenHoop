import type { DayRecord, StageEpochRow, WorkoutRecord } from '@openhoop/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, type ViewStyle } from 'react-native';
import { itemAt } from '@openhoop/protocol/guards';

import { mainNightSpan } from '@/data/dailyDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import { sleepStress } from '@/data/sleepDerived';
import { TERM_IDS } from '@/data/terms';
import type { Language } from '@/data/types';
import { translate } from '@/i18n';
import { useExplain, type ExplainTarget } from '@/ui/explain/ExplainProvider';
import { MetricName } from '@/ui/explain/MetricName';
import { MetricTile } from '@/ui/MetricTile';
import { formatNumber } from '@/lib/format';
import { StatRow } from '@/ui/daily/bits';
import { ContributorRow } from '@/ui/readiness/ContributorRow';
import { TimeInStage } from '@/ui/sleep/TimeInStage';
import { ZoneRows } from '@/ui/load/ZoneRows';
import { StepsTile } from '@/ui/load/StepsTile';

import { FIXTURE_NOW, withAppData, type AppDataOverrides } from './support/appData';

const mockPush = jest.fn();
const mockWindow = { width: 412, height: 900, scale: 3, fontScale: 1 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const days = createFixtureDays(FIXTURE_NOW);
const last = days.length - 1;
const lastDay = itemAt(days, last);

function nightEpochs(day: DayRecord): StageEpochRow[] {
  const night = mainNightSpan(day);
  if (night === null) return [];
  const pattern: StageEpochRow['stage'][] = ['light', 'deep', 'deep', 'light', 'wake', 'rem', 'light', 'deep', 'light', 'rem'];
  const step = Math.floor((night.offset - night.onset) / pattern.length / 30) * 30;
  const epochs: StageEpochRow[] = [];
  pattern.forEach((stage, i) => {
    for (let t = night.onset + i * step; t < night.onset + (i + 1) * step; t += 30) epochs.push({ t, stage });
  });
  return epochs;
}

const stagesBetween = async (from: number, to: number): Promise<StageEpochRow[]> => days.flatMap(nightEpochs).filter((e) => e.t >= from && e.t < to);

function wrap(node: ReactNode, language: Language = 'en', overrides: AppDataOverrides = {}) {
  return withAppData(node, language, { sleepStagesBetween: stagesBetween, ...overrides });
}

function Open({ target, mode = 'detail' }: { target: ExplainTarget; mode?: 'detail' | 'about' }) {
  const explain = useExplain();
  return <Pressable testID="open" onPress={() => (mode === 'detail' ? explain.detail(target) : explain.about(target))} />;
}

const hrvValue = formatNumber(lastDay.hrv.value ?? 0, 0, 'en');
const hrv: ExplainTarget = { term: 'hrv', index: last, shown: { value: hrvValue, unit: 'ms', reason: null } };

beforeEach(() => {
  mockPush.mockClear();
  Object.assign(mockWindow, { width: 412, height: 900, fontScale: 1 });
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('detail sheet', () => {
  it('tapping Deep in Time in stage opens the stage timing section', async () => {
    const totals = lastDay.sleep.stages?.totals;
    if (totals === null || totals === undefined) throw new Error('fixture night has no stages');
    await render(wrap(<TimeInStage totals={totals} index={last} />));
    await fireEvent.press(screen.getByTestId('time-in-stage-deep-row'));
    const sheet = within(screen.getByTestId('about-sheet'));
    expect(sheet.getByText('Deep (SWS)')).toBeTruthy();
    expect(await sheet.findByTestId('detail-stage-timing')).toBeTruthy();
    expect(sheet.getByText('When it happened')).toBeTruthy();
    expect(sheet.getByTestId('detail-stage-blocks')).toHaveTextContent(/2 blocks/);
    expect(sheet.getByTestId('detail-typical')).toHaveTextContent(/typical/);
    expect(sheet.getByTestId('detail-last7')).toBeTruthy();
  });

  it('tapping a name opens at the plain line of what it is', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockClear();
    await render(wrap(<MetricName target={hrv} testID="name-hrv" />));
    await fireEvent.press(screen.getByTestId('name-hrv'));
    const what = screen.getByTestId('detail-what');
    expect(within(what).getByTestId('detail-what-card')).toHaveTextContent(translate('en', 'metricDetail.meaning.hrv'));
    await act(async () => {
      fireEvent(what, 'layout', { nativeEvent: { layout: { x: 0, y: 420, width: 320, height: 90 } } });
    });
    expect(scrollTo).toHaveBeenCalledWith({ y: 420, animated: false });
  });

  it('opens at the top when the value is tapped', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockClear();
    await render(wrap(<Open target={hrv} />));
    await fireEvent.press(screen.getByTestId('open'));
    await act(async () => {
      fireEvent(screen.getByTestId('detail-what'), 'layout', { nativeEvent: { layout: { x: 0, y: 420, width: 320, height: 90 } } });
    });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('a missing value still opens the why sheet', async () => {
    await render(wrap(<MetricTile label="HRV" value={null} reason="needs-history" level="B" explain={{ term: 'hrv', index: last }} testID="tile-hrv" />));
    await fireEvent.press(screen.getByTestId('tile-hrv'));
    expect(screen.getByTestId('why-sheet')).toBeTruthy();
    expect(screen.queryByTestId('about-sheet')).toBeNull();
  });

  it('a tile with no value keeps its page link, from the why sheet', async () => {
    await render(wrap(<MetricTile label="Steps" value={null} reason="no-data" level="A" explain={{ term: 'steps', index: last }} href="/training/steps" testID="tile-steps" />));
    await fireEvent.press(screen.getByTestId('tile-steps'));
    await fireEvent.press(screen.getByTestId('why-open'));
    expect(mockPush).toHaveBeenCalledWith('/training/steps');
    expect(screen.queryByTestId('why-sheet')).toBeNull();
  });

  it('a tile opens the sheet with value, typical range, last 7, level and its page link', async () => {
    await render(wrap(<MetricTile label="HRV" value={lastDay.hrv.value} unit="ms" level="B" explain={{ term: 'hrv', index: last }} href="/health/vital/hrv" testID="tile-hrv" />));
    await fireEvent.press(screen.getByTestId('tile-hrv'));
    expect(mockPush).not.toHaveBeenCalled();
    const sheet = within(screen.getByTestId('about-sheet'));
    expect(within(sheet.getByTestId('about-shown')).getByText(hrvValue)).toBeTruthy();
    expect(sheet.getByTestId('detail-typical')).toHaveTextContent(/(Inside|Above|Below) your usual \d+–\d+$/);
    expect(sheet.getByTestId('detail-usual')).toBeTruthy();
    expect(sheet.getByText('Last 7 nights')).toBeTruthy();
    expect(sheet.getByTestId('detail-last7-caption')).toHaveTextContent(/Shaded = your normal range · \d of \d nights inside it/);
    expect(within(sheet.getByTestId('detail-level-active')).getByText('B')).toBeTruthy();
    await fireEvent.press(sheet.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenCalledWith('/health/vital/hrv');
    expect(screen.queryByTestId('about-sheet')).toBeNull();
  });

  it('a row that linked to a page keeps the link, from the sheet', async () => {
    await render(
      wrap(
        <StatRow
          label="Resting heart rate"
          value="52 bpm"
          href="/health/vital/resting-heart-rate?day=2026-11-20"
          explain={{ term: 'restingHr', index: last, shown: { value: '52 bpm', unit: '', reason: null } }}
          testID="vital-rhr"
        />,
      ),
    );
    await fireEvent.press(screen.getByTestId('vital-rhr'));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenCalledWith('/health/vital/resting-heart-rate?day=2026-11-20');
  });

  it('a readiness contributor row opens the sheet and links on to the vital page', async () => {
    await render(
      wrap(
        <ContributorRow
          name="HRV"
          caption="Above your usual"
          value={hrvValue}
          unit=" ms"
          chip={null}
          href="/health/vital/hrv"
          explain={hrv}
          divider={false}
          testID="contrib-hrv"
        />,
      ),
    );
    await fireEvent.press(screen.getByTestId('contrib-hrv'));
    expect(screen.getByTestId('about-sheet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenCalledWith('/health/vital/hrv');
  });

  it('a zone row says where the minutes came from', async () => {
    const workout: WorkoutRecord = { start: lastDay.start + 8 * 3600, end: lastDay.start + 9 * 3600, zoneSeconds: [0, 1260, 300, 0, 0], avgHr: 130, maxHr: 150, source: 'auto', label: 'Run' };
    const day: DayRecord = { ...lastDay, zoneSeconds: [0, 1500, 300, 0, 0], workouts: [workout] };
    const set = [...days.slice(0, last), day];
    await render(wrap(<ZoneRows zoneSeconds={day.zoneSeconds} index={last} testID="load-zone" />, 'en', { days: set }));
    await fireEvent.press(screen.getByTestId('load-zone-2'));
    const sources = within(screen.getByTestId('detail-zone-sources'));
    expect(sources.getByText('Where the minutes came from')).toBeTruthy();
    expect(sources.getByText(/^Run /)).toBeTruthy();
    expect(sources.getByText('0:21')).toBeTruthy();
    expect(sources.getByText('Outside workouts')).toBeTruthy();
    expect(sources.getByText('0:04')).toBeTruthy();
    await fireEvent.press(sources.getByTestId('detail-zone-source-0'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/activity/details', params: { day: day.day, index: '0' } });
  });

  it('the Training steps tile opens the sheet and keeps its page link', async () => {
    await render(wrap(<StepsTile steps={{ day: lastDay.day, steps: 8000, source: 'band', origins: [] }} goal={10000} href="/training/steps" index={last} />));
    await fireEvent.press(screen.getByTestId('steps-card'));
    expect(screen.getByTestId('about-sheet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenCalledWith('/training/steps');
  });

  it('disturbances list when you woke', async () => {
    await render(wrap(<Open target={{ term: 'disturbances', index: last, shown: { value: '1', unit: null, reason: null } }} />));
    await fireEvent.press(screen.getByTestId('open'));
    const when = await screen.findByTestId('detail-wake-times');
    expect(within(screen.getByTestId('detail-wake-section')).getByText('When')).toBeTruthy();
    expect(screen.getByTestId('detail-caption')).toHaveTextContent('1 wake-up of 5 min or more');
    expect(within(when).getAllByTestId(/^detail-wake-\d+$/)).toHaveLength(1);
  });

  it('gives reasons with no days and with one day only', async () => {
    await render(wrap(<Open target={{ term: 'hrv', index: -1, shown: null }} />, 'en', { days: [] }));
    await fireEvent.press(screen.getByTestId('open'));
    expect(screen.getByTestId('detail-last7-empty')).toHaveTextContent('No nights recorded yet');
    expect(screen.getByTestId('detail-what')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('about-sheet-close'));

    const one = [lastDay];
    await render(wrap(<Open target={{ term: 'hrv', index: 0, shown: { value: hrvValue, unit: 'ms', reason: null } }} />, 'en', { days: one }));
    await fireEvent.press(screen.getByTestId('open'));
    const sheet = within(screen.getByTestId('about-sheet'));
    expect(sheet.queryByTestId('detail-typical')).toBeNull();
    expect(sheet.getByTestId('detail-last7-caption')).toHaveTextContent('1 of 7 nights recorded');
  });

  it('a term without day-by-day history leaves out the last 7 and says so', async () => {
    await render(wrap(<Open target={{ term: 'loadTarget', index: last, shown: null }} />));
    await fireEvent.press(screen.getByTestId('open'));
    expect(screen.queryByTestId('detail-last7')).toBeNull();
    expect(screen.getByTestId('detail-no-history')).toBeTruthy();
  });

  it('reads the sleep stress of each night', async () => {
    const heartRateBetween = async (from: number): Promise<{ t: number; hr: number }[]> => Array.from({ length: 24 }, (_, i) => ({ t: from + i * 300, hr: i % 6 === 0 ? 90 : 55 }));
    const pct = sleepStress(await heartRateBetween(0))?.pct;
    await render(wrap(<Open target={{ term: 'sleepStress', index: last, shown: { value: String(pct), unit: '%', reason: null } }} />, 'en', { heartRateBetween }));
    await fireEvent.press(screen.getByTestId('open'));
    const chart = await screen.findByTestId('detail-last7-chart');
    expect(chart.props.accessibilityLabel).toContain(` ${pct}`);
    expect(screen.getByTestId('detail-last7-caption')).toHaveTextContent('7 of 7 nights recorded');
  });

  it('opens the sheet of the asked day', async () => {
    const OpenDay = () => {
      const explain = useExplain();
      return <Pressable testID="open" onPress={() => explain.detail({ term: 'hrv', index: last, shown: null }, { day: days[last - 3]?.day })} />;
    };
    await render(wrap(<OpenDay />));
    await fireEvent.press(screen.getByTestId('open'));
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenCalledWith(`/health/vital/hrv?day=${days[last - 3]?.day}`);
  });

  it('drops the shown value when the asked day is another day', async () => {
    const other = itemAt(days, last - 3);
    const OpenDay = () => {
      const explain = useExplain();
      return <Pressable testID="open" onPress={() => explain.detail({ ...hrv, shown: { value: '999', unit: 'ms', reason: null } }, { day: other.day })} />;
    };
    await render(wrap(<OpenDay />));
    await fireEvent.press(screen.getByTestId('open'));
    expect(screen.getByTestId('detail-value')).toHaveTextContent(formatNumber(other.hrv.value ?? 0, 0, 'en'));
  });

  it('loads the night mean for the sleeping heart rate', async () => {
    const bare = days.map((d) => ({ ...d, sleep: { ...d.sleep, hrDip: undefined } }));
    const heartRateBetween = async (from: number): Promise<{ t: number; hr: number }[]> => [
      { t: from, hr: 50 },
      { t: from + 300, hr: 70 },
    ];
    await render(wrap(<Open target={{ term: 'sleepingHr', index: last, shown: { value: '60', unit: 'bpm', reason: null } }} />, 'en', { days: bare, heartRateBetween }));
    await fireEvent.press(screen.getByTestId('open'));
    expect(await screen.findByTestId('detail-last7-caption')).toHaveTextContent('7 of 7 nights recorded');
  });

  it('says so when activities overlap past the zone total', async () => {
    const day: DayRecord = {
      ...lastDay,
      zoneSeconds: [0, 600, 0, 0, 0],
      workouts: [{ start: lastDay.start + 8 * 3600, end: lastDay.start + 9 * 3600, zoneSeconds: [0, 1200, 0, 0, 0], avgHr: 130, maxHr: 150, source: 'auto', label: 'Run' }],
    };
    await render(wrap(<ZoneRows zoneSeconds={day.zoneSeconds} index={last} testID="load-zone" />, 'en', { days: [...days.slice(0, last), day] }));
    await fireEvent.press(screen.getByTestId('load-zone-2'));
    expect(screen.getByTestId('detail-zone-source-0')).toHaveTextContent(/0:20/);
    expect(screen.getByTestId('detail-zone-overlap')).toBeTruthy();
    expect(screen.queryByTestId('detail-zone-outside')).toBeNull();
  });

  it('names the range, not the night, for an average over a range', async () => {
    await render(wrap(<MetricTile label="Consistency" value={70} level="B" explain={{ term: 'consistency', index: last, label: 'Average over the range' }} testID="tile-avg" />));
    await fireEvent.press(screen.getByTestId('tile-avg'));
    expect(screen.getByTestId('detail-label')).toHaveTextContent('Average over the range');
    expect(screen.queryByTestId('detail-typical')).toBeNull();
  });

  it('a heart-rate tile opens its own sheet and links to the heart rate page', async () => {
    await render(wrap(<Open target={{ term: 'heartRate', index: last, part: { kind: 'heartRate', stat: 'max' }, shown: { value: '150', unit: 'bpm', reason: null } }} />));
    await fireEvent.press(screen.getByTestId('open'));
    expect(within(screen.getByTestId('about-sheet')).getByText('Heart rate · Highest')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('detail-open'));
    expect(mockPush).toHaveBeenCalledWith('/health/heart-rate');
  });

  it('every term opens in both languages with no days, one day and all days', async () => {
    for (const language of ['en', 'nl'] as const) {
      for (const set of [[], [lastDay], days]) {
        for (const term of TERM_IDS) {
          const view = await render(wrap(<Open target={{ term, index: set.length - 1, shown: null }} />, language, { days: set }));
          await fireEvent.press(screen.getByTestId('open'));
          expect(screen.getByTestId('about-sheet')).toBeTruthy();
          await view.unmount();
        }
      }
    }
  }, 60_000);

  it('speaks Dutch', async () => {
    await render(wrap(<Open target={hrv} />, 'nl'));
    await fireEvent.press(screen.getByTestId('open'));
    const sheet = within(screen.getByTestId('about-sheet'));
    expect(sheet.getByText('Afgelopen 7 nachten')).toBeTruthy();
    expect(sheet.getByText('Hoe het is gemaakt')).toBeTruthy();
    expect(sheet.getByText('Hoe zeker')).toBeTruthy();
    expect(sheet.getByTestId('detail-typical')).toHaveTextContent(/je gewone/);
  });

  it('holds at 360 dp with 1.3x text: the value row wraps and the links stack', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(wrap(<Open target={hrv} />, 'nl'));
    await fireEvent.press(screen.getByTestId('open'));
    expect(screen.getByTestId('detail-value').props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.6 });
    const sheet = within(screen.getByTestId('about-sheet'));
    for (const text of ['Afgelopen 7 nachten', 'Hoe het is gemaakt', 'Hoe zeker']) expect(sheet.getByText(text).props.numberOfLines).toBeUndefined();
    for (const header of sheet.getAllByRole('header')) expect(header.props.numberOfLines).toBeUndefined();
    expect(sheet.getByTestId('detail-last7-caption')).toHaveTextContent(/^Gearceerd = je normale bereik/);
    expect(sheet.getByTestId('detail-last7-caption').props.numberOfLines).toBeUndefined();
    expect(sheet.getByTestId('detail-typical').props.numberOfLines).toBeUndefined();
    const row = StyleSheet.flatten<ViewStyle>(screen.getByTestId('detail-value-row').props.style);
    expect(row?.flexWrap).toBe('wrap');
    const links = StyleSheet.flatten<ViewStyle>(screen.getByTestId('detail-links').props.style);
    expect(links?.flexDirection).toBe('column');
    expect(screen.getByTestId('detail-open')).toBeTruthy();
  });
});

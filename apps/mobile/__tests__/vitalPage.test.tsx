import { ALGO, CANDIDATE_ALGO } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { itemAt } from '@openhoop/protocol/guards';

import { mainPeriod } from '@/data/dailyDerived';
import { createFixtureDays, createFixtureSettings } from '@/data/fixtureSource';
import { SPO2_WEEK_CHART_DAYS, spo2Week } from '@/data/spo2Week';
import { translate } from '@/i18n';
import { VITAL_SLUGS, type VitalSlug } from '@/ui/daily/metrics';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockWindow = { width: 360, height: 780, scale: 3, fontScale: 1.3 };
let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockShare = jest.fn(async (_folder: string, _name: string, _csv: string) => undefined);

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: {
    push: (href: unknown) => mockPush(href),
    back: jest.fn(),
    replace: (href: unknown) => mockReplace(href),
    setParams: jest.fn(),
    canGoBack: () => true,
  },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/data/csvShare', () => ({
  shareCsvFile: (folder: string, name: string, csv: string) => mockShare(folder, name, csv),
  removeCsvFolder: jest.fn(),
}));

interface ChartProps {
  testID?: string;
  data: ReadonlyArray<number | null>;
}
const mockChart = jest.fn<null, [ChartProps]>();

jest.mock('@/ui/LineChart', () => ({
  LineChart: (props: ChartProps) => mockChart(props),
}));

import VitalScreen from '@/app/health/vital/[vital]';

const days = createFixtureDays(FIXTURE_NOW);
const latest = itemAt(days, days.length - 1);
const night = mainPeriod(latest);

function curve(value: number): { t: number; value: number }[] {
  const from = night?.onset ?? 0;
  return Array.from({ length: 12 }, (_, i) => ({ t: from + i * 300, value: value + (i % 3) }));
}

async function openMade(): Promise<void> {
  await act(async () => fireEvent.press(screen.getByTestId('metric-level')));
}

const series = {
  hrvSeries: jest.fn(async () => curve(50).map((p) => ({ t: p.t, ms: p.value }))),
  heartRateBetween: jest.fn(async () => curve(52).map((p) => ({ t: p.t, hr: p.value }))),
  respiratorySeries: jest.fn(async () => curve(14).map((p) => ({ t: p.t, perMin: p.value }))),
  spo2Between: jest.fn(async () => curve(95).map((p) => ({ t: p.t, pct: p.value }))),
  skinTempSeries: jest.fn(async () => curve(33).map((p) => ({ t: p.t, c: p.value }))),
  sleepStagesBetween: jest.fn(async () => []),
};

function chart(testID: string): ChartProps | undefined {
  return [...mockChart.mock.calls].reverse().find(([props]) => props.testID === testID)?.[0];
}

function measured(props: ChartProps | undefined): number {
  return props?.data.filter((v) => v !== null).length ?? 0;
}

beforeEach(() => {
  mockParams = {};
  mockPush.mockClear();
  mockReplace.mockClear();
  mockShare.mockClear();
  mockChart.mockClear();
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe.each(VITAL_SLUGS)('the %s page', (slug: VitalSlug) => {
  it('shows the night curve on Day and a line on Month', async () => {
    mockParams = { vital: slug };
    await render(withAppData(<VitalScreen />, 'en', series));
    expect(screen.getByTestId(`vital-${slug}`)).toBeTruthy();
    await waitFor(() => expect(measured(chart('night-curve-chart'))).toBeGreaterThan(5));
    expect(screen.getByTestId('night-curve-start')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('range-month')));
    expect(measured(chart('vital-range-chart'))).toBeGreaterThan(1);
    expect(screen.getByTestId('vital-measured')).toBeTruthy();
    expect(screen.queryByTestId('night-curve')).toBeNull();
  });

  it('shows the calculation in use', async () => {
    mockParams = { vital: slug };
    await render(withAppData(<VitalScreen />, 'en', series));
    await openMade();
    expect(screen.getByTestId('method-calculation')).toBeTruthy();
    expect(screen.getByTestId('made-measured')).toBeTruthy();
  });
});

describe('night curve with nothing inside the sleep periods', () => {
  it('gives the no-values reason instead of waiting forever', async () => {
    const outside = (night?.onset ?? 0) - 7200;
    const hrvSeries = jest.fn(async () => Array.from({ length: 6 }, (_, i) => ({ t: outside + i * 300, ms: 50 })));
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, hrvSeries }));
    expect(await screen.findByText(translate('en', 'vital.curve.none'))).toBeTruthy();
  });
});

describe('Method and raw data', () => {
  it('HRV names the standard calculation and links to change it', async () => {
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'en', series));
    await openMade();
    expect(screen.getByTestId('method-calculation')).toHaveTextContent(translate('en', 'calc.hrv.rmssd5m@2.line'), { exact: false });
    expect(screen.getByTestId('made-left')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('about-calculation-change')));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/settings/calculation', params: { metric: 'hrv' } });
  });

  it('blood oxygen has no other calculation, so no change link', async () => {
    mockParams = { vital: 'blood-oxygen' };
    await render(withAppData(<VitalScreen />, 'en', series));
    await openMade();
    expect(screen.getByTestId('method-calculation')).toHaveTextContent(translate('en', 'metricDetail.method.spo2'), { exact: false });
    expect(screen.queryByTestId('about-calculation-change')).toBeNull();
  });

  it('the HRV export shares the night beat intervals as CSV rows', async () => {
    const beatIntervalsCsv = jest.fn(async () => 'local_time,unix_s,rr_ms\r\n2026-11-25 01:00:00,1,1001\r\n2026-11-25 01:00:01,2,990\r\n');
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, beatIntervalsCsv }));
    await openMade();
    await act(async () => fireEvent.press(screen.getByTestId('method-export')));
    expect(beatIntervalsCsv).toHaveBeenCalledWith(night?.onset, (night?.offset ?? 0) + 1);
    const [, name, csv] = mockShare.mock.calls[0] ?? [];
    expect(name).toBe(`openhoop-beat-intervals-${latest.day}.csv`);
    expect(csv?.trimEnd().split('\r\n').length).toBe(3);
  });

  it('the skin temperature export shares the night curve in the chosen unit', async () => {
    mockParams = { vital: 'skin-temperature' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, settings: { ...createFixtureSettings('en', FIXTURE_NOW), units: 'imperial' } }));
    await waitFor(() => expect(measured(chart('night-curve-chart'))).toBeGreaterThan(5));
    await openMade();
    await act(async () => fireEvent.press(screen.getByTestId('method-export')));
    const [, name, csv] = mockShare.mock.calls[0] ?? [];
    expect(name).toBe(`openhoop-skin-temperature-${latest.day}.csv`);
    const lines = csv?.trimEnd().split('\r\n') ?? [];
    expect(lines[0]).toBe('local_time,unix_s,skin_temp_f');
    expect(lines.length).toBe(13);
    expect(lines[1]).toMatch(/,91\.4$/);
  });

  it('a range exports its nightly values', async () => {
    mockParams = { vital: 'resting-heart-rate' };
    await render(withAppData(<VitalScreen />, 'en', series));
    await act(async () => fireEvent.press(screen.getByTestId('range-month')));
    await openMade();
    await act(async () => fireEvent.press(screen.getByTestId('method-export')));
    const [, name, csv] = mockShare.mock.calls[0] ?? [];
    expect(name).toMatch(/^openhoop-resting-heart-rate-2026-11-01-2026-11-25\.csv$/);
    expect(csv?.split('\r\n')[0]).toBe('day,resting_hr_bpm,coverage');
    expect(csv?.trimEnd().split('\r\n').length).toBe(26);
  });
});

describe('HRV 7-day average', () => {
  const trend = { algo: ALGO.hrvTrend, reason: null, meanLn: Math.log(54), low: Math.log(56), high: Math.log(64), status: 'below' as const, nights: 7, referenceNights: 28 };
  const withTrend = days.map((d) => ({ ...d, hrvTrend: trend }));

  it('sits on the HRV page with its fixed window, and only there', async () => {
    mockParams = { vital: 'hrv' };
    const view = await render(withAppData(<VitalScreen />, 'en', { ...series, days: withTrend }));
    expect(screen.getByTestId('card-hrv-trend-value')).toHaveTextContent('54 ms');
    expect(screen.getByTestId('card-hrv-trend')).toBeTruthy();
    await view.unmount();
    mockParams = { vital: 'resting-heart-rate' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, days: withTrend }));
    expect(screen.queryByTestId('card-hrv-trend')).toBeNull();
  });
});

describe('blood oxygen 7-night average', () => {
  it('shows the average of the last seven nights and says that one night says little', async () => {
    mockParams = { vital: 'blood-oxygen' };
    await render(withAppData(<VitalScreen />, 'en', series));
    expect(screen.getByTestId('card-spo2-week')).toHaveTextContent(/7-night average/);
    expect(screen.getByTestId('card-spo2-week-value')).toBeTruthy();
    expect(screen.getByTestId('card-spo2-week-note')).toHaveTextContent(/One night says little/);
  });

  it('counts calendar nights and needs four of the seven', () => {
    const base = createFixtureDays(FIXTURE_NOW)[0];
    if (base === undefined) throw new Error('fixture has no days');
    const night = (day: string, value: number | null): DayRecord => ({ ...base, day, spo2: { ...base.spo2, value } });
    const three = [night('2026-11-01', 95), night('2026-11-02', 96), night('2026-11-04', 97)];
    expect(spo2Week(three, 2)).toMatchObject({ mean: null, nights: 3 });
    const four = [night('2026-10-20', 80), ...three, night('2026-11-05', 96)];
    const week = spo2Week(four, 4);
    expect(week).toMatchObject({ mean: 96, nights: 4 });
    expect(week?.chart).toHaveLength(SPO2_WEEK_CHART_DAYS);
    expect(week?.chart.at(-1)).toBe(96);
    expect(week?.chart.at(-2)).toBeNull();
    expect(spo2Week(four, 9)).toBeNull();
  });
});

describe('skin temperature in imperial units', () => {
  it('shows °F on the page', async () => {
    mockParams = { vital: 'skin-temperature' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, settings: { ...createFixtureSettings('en', FIXTURE_NOW), units: 'imperial' } }));
    expect(screen.getByTestId('metric-absolute')).toHaveTextContent('°F', { exact: false });
    expect(screen.getByTestId('metric-value')).toHaveTextContent('°F', { exact: false });
  });
});

describe('no data yet', () => {
  it('no days at all shows a reason, never a blank page', async () => {
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, days: [] }));
    expect(screen.getByTestId('metric-reason')).toBeTruthy();
    expect(screen.getByTestId('night-curve-reason')).toHaveTextContent(translate('en', 'vital.curve.noNight'));
    expect(screen.getByTestId('baseline-none')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('range-month')));
    expect(screen.getByTestId('vital-range-empty')).toBeTruthy();
  });

  it('a single day renders with the baseline still building', async () => {
    mockParams = { vital: 'resting-heart-rate' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, days: [latest] }));
    expect(screen.getByTestId('metric-value')).toBeTruthy();
    expect(screen.getByTestId('baseline-none')).toBeTruthy();
    await waitFor(() => expect(measured(chart('night-curve-chart'))).toBeGreaterThan(5));
  });

  it('a day without a night says so on the curve', async () => {
    mockParams = { vital: 'hrv' };
    const noNight: DayRecord = { ...latest, sleep: { ...latest.sleep, periods: [] } };
    await render(withAppData(<VitalScreen />, 'en', { ...series, days: [...days.slice(0, -1), noNight] }));
    expect(screen.getByTestId('night-curve-reason')).toHaveTextContent(translate('en', 'vital.curve.noNight'));
  });

  it('a night without curve values says so', async () => {
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, hrvSeries: async () => [] }));
    await waitFor(() => expect(screen.getByTestId('night-curve-reason')).toHaveTextContent(translate('en', 'vital.curve.none')));
  });

  it('an unknown vital says it does not exist', async () => {
    mockParams = { vital: 'mood' };
    await render(withAppData(<VitalScreen />, 'en', series));
    expect(screen.getByText(translate('en', 'metricDetail.unknown'))).toBeTruthy();
  });
});

describe('past days and switching', () => {
  it('keeps ?day= and switches vitals for the same day', async () => {
    mockParams = { vital: 'hrv', day: '2026-11-20' };
    await render(withAppData(<VitalScreen />, 'en', series));
    expect(screen.getByTestId('range-label')).toHaveTextContent('20', { exact: false });
    await act(async () => fireEvent.press(screen.getByTestId('pill-blood-oxygen')));
    expect(mockReplace).toHaveBeenCalledWith('/health/vital/blood-oxygen?day=2026-11-20');
  });

  it('links its summaries to Today, Readiness and Sleep for the day', async () => {
    mockParams = { vital: 'hrv', day: '2026-11-20' };
    await render(withAppData(<VitalScreen />, 'en', series));
    await act(async () => fireEvent.press(screen.getByTestId('vital-also-readiness')));
    expect(mockPush).toHaveBeenCalledWith('/readiness?day=2026-11-20');
    await act(async () => fireEvent.press(screen.getByTestId('vital-also-sleep')));
    expect(mockPush).toHaveBeenCalledWith('/sleep?day=2026-11-20');
  });
});

describe('Dutch at 360 dp', () => {
  it('renders every section in Dutch with the title kept whole', async () => {
    mockParams = { vital: 'respiratory-rate' };
    await render(withAppData(<VitalScreen />, 'nl', series));
    expect(screen.getByTestId('range-label').props.accessibilityLabel).toBeTruthy();
    for (const key of ['range-day', 'range-week', 'range-month', 'range-6m', 'range-year'] as const) expect(screen.getByTestId(key)).toBeTruthy();
    expect(screen.getByText(translate('nl', 'made.row.one'))).toBeTruthy();
    expect(screen.getByText(translate('nl', 'vital.also.title'))).toBeTruthy();
  });
});

describe('review fixes', () => {
  it('draws the HRV curve again when another HRV calculation is chosen, without a note', async () => {
    mockParams = { vital: 'hrv' };
    const hrvSeries = jest.fn(async () => curve(50).map((p) => ({ t: p.t, ms: p.value })));
    const view = await render(withAppData(<VitalScreen />, 'en', { ...series, hrvSeries }));
    await waitFor(() => expect(measured(chart('night-curve-chart'))).toBeGreaterThan(0));
    const before = hrvSeries.mock.calls.length;
    await view.rerender(withAppData(<VitalScreen />, 'en', { ...series, hrvSeries, algoChoices: { hrv: CANDIDATE_ALGO.hrvV1 } }));
    await waitFor(() => expect(hrvSeries.mock.calls.length).toBe(before + 1));
    await openMade();
    expect(within(screen.getByTestId('about-made')).queryByText(translate('en', 'vital.curve.otherCalc'))).toBeNull();
  });

  it('labels the respiratory curve when the nightly value uses another calculation, and says nothing with the standard calculation', async () => {
    mockParams = { vital: 'respiratory-rate' };
    const view = await render(withAppData(<VitalScreen />, 'nl', { ...series, algoChoices: { respiratory: CANDIDATE_ALGO.respiratory } }));
    await waitFor(() => expect(screen.getByTestId('night-curve-note')).toHaveTextContent(translate('nl', 'vital.curve.otherCalc')));
    await view.unmount();
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'en', series));
    expect(screen.queryByTestId('night-curve-note')).toBeNull();
    await openMade();
    expect(within(screen.getByTestId('about-made')).queryByText(translate('en', 'vital.curve.otherCalc'))).toBeNull();
  });

  it('defines the range in place and says it is not a medical reference range, on Day and on Month', async () => {
    mockParams = { vital: 'resting-heart-rate' };
    await render(withAppData(<VitalScreen />, 'en', series));
    expect(screen.getByText(/not a medical range/)).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('baseline-name')));
    expect(screen.getByTestId('about-sheet')).toHaveTextContent(translate('en', 'term.normalRange.name'), { exact: false });
    await act(async () => fireEvent.press(screen.getByTestId('about-sheet-close')));
    await act(async () => fireEvent.press(screen.getByTestId('range-month')));
    expect(screen.getByTestId('vital-range-note')).toHaveTextContent(translate('en', 'metricDetail.bandNote'), { exact: false });
    expect(screen.getByText(/not a medical range/)).toBeTruthy();
  });

  it('shows the hint line under the hero label', async () => {
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'en', series));
    expect(screen.getByTestId('vital-hint')).toHaveTextContent(translate('en', 'term.hrv.short'));
  });

  it('says there is nothing to export for a night without beats, and only a real failure fails', async () => {
    mockParams = { vital: 'hrv' };
    const view = await render(withAppData(<VitalScreen />, 'en', { ...series, beatIntervalsCsv: async () => 'local_time,unix_s,rr_ms\r\n' }));
    await openMade();
    await act(async () => fireEvent.press(screen.getByTestId('method-export')));
    expect(mockShare).not.toHaveBeenCalled();
    expect(screen.getByTestId('method-export-row')).toHaveTextContent(translate('en', 'vital.export.empty'), { exact: false });
    await view.unmount();
    await render(withAppData(<VitalScreen />, 'en', { ...series, beatIntervalsCsv: async () => Promise.reject(new Error('store')) }));
    await openMade();
    await act(async () => fireEvent.press(screen.getByTestId('method-export')));
    expect(screen.getByTestId('method-export-row')).toHaveTextContent(translate('en', 'vital.export.failed'), { exact: false });
  });

  it('a day without a night has nothing to export', async () => {
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, days: [] }));
    await openMade();
    await act(async () => fireEvent.press(screen.getByTestId('method-export')));
    expect(screen.getByTestId('method-export-row')).toHaveTextContent(translate('en', 'vital.export.empty'), { exact: false });
  });

  it('a store error on the curve says the night could not be read', async () => {
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, hrvSeries: async () => Promise.reject(new Error('store')) }));
    await waitFor(() => expect(screen.getByTestId('night-curve-reason')).toHaveTextContent(translate('en', 'vital.curve.failed')));
  });

  it('a split night draws and exports only the sleep, never the awake gap between periods', async () => {
    const main = latest.sleep.periods.find((p) => !p.nap);
    if (main === undefined) throw new Error('no main period');
    const first = { ...main, offset: main.onset + 3599 };
    const second = { ...main, onset: main.onset + 5400, offset: main.onset + 8999 };
    const split: DayRecord = { ...latest, sleep: { ...latest.sleep, periods: [first, second, ...latest.sleep.periods.filter((p) => p.nap)] } };
    const from = first.onset;
    const gapAt = from + 4200;
    const hrvSeries = jest.fn(async () => [
      ...Array.from({ length: 12 }, (_, i) => ({ t: from + i * 300, ms: 50 })),
      { t: gapAt, ms: 99 },
      ...Array.from({ length: 12 }, (_, i) => ({ t: second.onset + i * 300, ms: 55 })),
    ]);
    const beatIntervalsCsv = jest.fn(async (a: number) => `local_time,unix_s,rr_ms\r\nx,${a},1000\r\n`);
    const sleepStagesBetween = jest.fn(async () => [
      { t: from, stage: 'light' as const },
      { t: from + 30, stage: 'deep' as const },
      { t: second.onset, stage: 'rem' as const },
    ]);
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, hrvSeries, beatIntervalsCsv, sleepStagesBetween, days: [...days.slice(0, -1), split] }));
    await waitFor(() => expect(hrvSeries).toHaveBeenCalledWith(from, second.offset + 1));
    await waitFor(() => expect(measured(chart('night-curve-chart'))).toBe(24));
    const data = chart('night-curve-chart')?.data ?? [];
    expect(data[Math.floor((gapAt - from) / 300)]).toBeNull();
    expect(data).not.toContain(99);

    const total = second.offset + 1 - from;
    const flexOf = (id: string): number => Number(StyleSheet.flatten(screen.getByTestId(id, { includeHiddenElements: true }).props.style).flex ?? 0);
    const runs = screen.getAllByTestId(/^night-curve-stage-(run|gap)-\d+$/, { includeHiddenElements: true }).map((node) => String(node.props.testID));
    const before = runs.slice(0, runs.indexOf('night-curve-stage-run-2')).reduce((sum, id) => sum + flexOf(id), 0);
    expect(before).toBeCloseTo((second.onset - from) / total, 6);

    await openMade();
    await act(async () => fireEvent.press(screen.getByTestId('method-export')));
    expect(beatIntervalsCsv.mock.calls).toEqual([
      [first.onset, first.offset + 1],
      [second.onset, second.offset + 1],
    ]);
    const [, , csv] = mockShare.mock.calls[0] ?? [];
    expect(csv?.trimEnd().split('\r\n')).toEqual(['local_time,unix_s,rr_ms', `x,${first.onset},1000`, `x,${second.onset},1000`]);
  });

  it('the curve export of a split night leaves the awake gap out', async () => {
    const main = latest.sleep.periods.find((p) => !p.nap);
    if (main === undefined) throw new Error('no main period');
    const first = { ...main, offset: main.onset + 3599 };
    const second = { ...main, onset: main.onset + 5400, offset: main.onset + 8999 };
    const split: DayRecord = { ...latest, sleep: { ...latest.sleep, periods: [first, second] } };
    const skinTempSeries = jest.fn(async () => [
      { t: first.onset, c: 33 },
      { t: first.onset + 4200, c: 30 },
      { t: second.onset, c: 34 },
    ]);
    mockParams = { vital: 'skin-temperature' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, skinTempSeries, days: [...days.slice(0, -1), split] }));
    await waitFor(() => expect(measured(chart('night-curve-chart'))).toBe(2));
    await openMade();
    await act(async () => fireEvent.press(screen.getByTestId('method-export')));
    const [, , csv] = mockShare.mock.calls[0] ?? [];
    expect(csv?.trimEnd().split('\r\n')).toHaveLength(3);
    expect(csv).not.toContain(',30\r\n');
  });

  it('shows a skin temperature change of 0.3 °C as +0.5 °F', async () => {
    const warm: DayRecord = { ...latest, skinTempDeviationC: { ...latest.skinTempDeviationC, value: 0.3, reason: null } };
    mockParams = { vital: 'skin-temperature' };
    await render(withAppData(<VitalScreen />, 'en', { ...series, days: [...days.slice(0, -1), warm], settings: { ...createFixtureSettings('en', FIXTURE_NOW), units: 'imperial' } }));
    expect(screen.getByTestId('metric-value')).toHaveTextContent(/^\+0[.,]5 °F$/);
  });
});

describe('round 2 polish', () => {
  it('shows the calculation note only on Day with a curve drawn', async () => {
    mockParams = { vital: 'respiratory-rate' };
    const view = await render(withAppData(<VitalScreen />, 'en', { ...series, algoChoices: { respiratory: CANDIDATE_ALGO.respiratory } }));
    await waitFor(() => expect(screen.getByTestId('night-curve-note')).toBeTruthy());
    await openMade();
    expect(within(screen.getByTestId('about-made')).getByText(translate('en', 'vital.curve.otherCalc'))).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('about-sheet-close')));
    await act(async () => fireEvent.press(screen.getByTestId('range-month')));
    await openMade();
    expect(within(screen.getByTestId('about-made')).queryByText(translate('en', 'vital.curve.otherCalc'))).toBeNull();
    await view.unmount();
    await render(withAppData(<VitalScreen />, 'en', { ...series, days: [], algoChoices: { respiratory: CANDIDATE_ALGO.respiratory } }));
    expect(screen.queryByTestId('night-curve-note')).toBeNull();
    await openMade();
    expect(within(screen.getByTestId('about-made')).queryByText(translate('en', 'vital.curve.otherCalc'))).toBeNull();
  });

  it('names the shaded band only when a band is drawn', async () => {
    mockParams = { vital: 'hrv' };
    const view = await render(withAppData(<VitalScreen />, 'en', series));
    await act(async () => fireEvent.press(screen.getByTestId('range-month')));
    expect(screen.getByTestId('vital-range-note')).toHaveTextContent(translate('en', 'metricDetail.bandNote'), { exact: false });
    await view.unmount();
    await render(withAppData(<VitalScreen />, 'en', { ...series, days: [latest] }));
    await act(async () => fireEvent.press(screen.getByTestId('range-month')));
    expect(screen.getByTestId('vital-range-note')).not.toHaveTextContent(translate('en', 'metricDetail.bandNote'), { exact: false });
    expect(screen.getByTestId('vital-range-note')).toHaveTextContent(/not a medical range/);
  });
});

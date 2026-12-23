import { CANDIDATE_ALGO } from '@openhoop/analytics';
import type { EcgSummary } from '@openhoop/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { createFixtureDays, createFixtureDevice, createFixtureSettings } from '@/data/fixtureSource';
import { stressForDay } from '@/data/stressDerived';
import { translate } from '@/i18n';
import { formatNumber } from '@/lib/format';
import { lightColors } from '@/ui/theme';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockWindow = { width: 360, height: 780, scale: 3, fontScale: 1.3 };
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

import HealthScreen from '@/app/(tabs)/health';

const days = createFixtureDays(FIXTURE_NOW);
const RECORDING: EcgSummary = { id: 4, deviceId: 1, t: 1_795_700_000, durationMs: 30_000, sampleCount: 3840, rateHz: 128, wrist: 'left', symptoms: [], movementG: null };
const mg = { ...createFixtureDevice(FIXTURE_NOW), model: 'MG' as const };
const v50 = createFixtureDevice(FIXTURE_NOW);

beforeEach(() => {
  mockParams = {};
  mockPush.mockClear();
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Health on an MG band and a 5.0 band (Review Focus 5)', () => {
  it('MG: ECG shows its recordings with the MG chip; blood pressure and rhythm keep their chips', async () => {
    await render(withAppData(<HealthScreen />, 'en', { device: mg, ecgRecordings: [RECORDING] }));
    expect(screen.getByTestId('health-row-ecg')).toHaveTextContent('1', { exact: false });
    expect(screen.getByTestId('health-row-ecg-chip')).toHaveTextContent(translate('en', 'health.mg.short'));
    expect(screen.getByTestId('health-row-blood-pressure-chip')).toHaveTextContent(translate('en', 'healthTab.cuffLog'));
    expect(screen.getByTestId('health-row-rhythm-chip')).toHaveTextContent(translate('en', 'health.hub.notAvailable'));
  });

  it('5.0: ECG stays visible with the MG only chip and says why; blood pressure and rhythm stay too', async () => {
    await render(withAppData(<HealthScreen />, 'en', { device: v50 }));
    expect(screen.getByTestId('health-row-ecg')).toHaveTextContent(translate('en', 'health.hub.tile.ecgNeedsMg'), { exact: false });
    expect(screen.getByTestId('health-row-ecg-chip')).toHaveTextContent(translate('en', 'healthTab.mgOnly'));
    expect(screen.getByTestId('health-row-blood-pressure')).toHaveTextContent(translate('en', 'healthTab.bloodPressureSub'), { exact: false });
    expect(screen.getByTestId('health-row-blood-pressure-chip')).toHaveTextContent(translate('en', 'healthTab.cuffLog'));
    expect(screen.getByTestId('health-row-rhythm-chip')).toHaveTextContent(translate('en', 'health.hub.notAvailable'));
    await act(async () => fireEvent.press(screen.getByTestId('health-row-ecg')));
    expect(mockPush).toHaveBeenCalledWith('/health/ecg');
  });
});

describe('Health opens on Month', () => {
  it('shows the month and the vitals against your range', async () => {
    await render(withAppData(<HealthScreen />, 'en'));
    expect(screen.getByTestId('range-label')).toHaveTextContent('November 2026');
    expect(screen.getByTestId('health-vitals-title')).toHaveTextContent(/^Vitals$/);
    expect(screen.getByTestId('health-vitals-statement')).toHaveTextContent(/^(All \d are|\d of \d are) inside your usual range$/);
    for (const vital of ['hrv', 'resting-heart-rate', 'respiratory-rate', 'blood-oxygen', 'skin-temperature']) expect(screen.getByTestId(`health-vital-${vital}`)).toBeTruthy();
    expect(screen.getByTestId('health-vital-hrv')).toHaveTextContent(/Average (inside|above|below) your usual \d+–\d+/);
  });

  it('a chosen Day shows that night and carries the day into the vital page', async () => {
    mockParams = { day: '2026-11-20' };
    await render(withAppData(<HealthScreen />, 'en'));
    await act(async () => fireEvent.press(screen.getByTestId('range-day')));
    expect(screen.getByTestId('range-label')).toHaveTextContent('20 Nov', { exact: false });
    expect(screen.getByTestId('health-vital-hrv')).not.toHaveTextContent('Average', { exact: false });
    await act(async () => fireEvent.press(screen.getByTestId('health-vital-hrv')));
    expect(mockPush).toHaveBeenCalledWith('/health/vital/hrv?day=2026-11-20');
  });

  it('the search field opens Find', async () => {
    await render(withAppData(<HealthScreen />, 'en'));
    await act(async () => fireEvent.press(screen.getByTestId('health-find')));
    expect(mockPush).toHaveBeenCalledWith('/find');
  });

  it('lists every section with a link', async () => {
    await render(withAppData(<HealthScreen />, 'en'));
    const rows: [string, string][] = [
      ['health-row-heart-rate', '/health/heart-rate'],
      ['health-row-blood-pressure', '/health/blood-pressure'],
      ['health-row-rhythm', '/health/irregular-rhythm'],
      ['health-row-stress', '/health/stress'],
      ['health-row-breathing', '/health/breathing'],
      ['health-row-vo2max', '/health/vo2max'],
      ['health-row-body-age', '/health/body-age'],
      ['health-row-body', '/health/body-composition'],
      ['health-row-labs', '/health/labs'],
      ['health-row-cycle', '/health/cycle'],
      ['health-row-report', '/health/report'],
    ];
    for (const [id, href] of rows) {
      await act(async () => fireEvent.press(screen.getByTestId(id)));
      expect(mockPush).toHaveBeenLastCalledWith(href);
    }
  });

  it('the Stress row shows the score of the day it opens', async () => {
    const scores = days.map((d) => stressForDay(d).latest?.score ?? null);
    const newest = scores.findLast((score) => score !== null) ?? null;
    const at = scores.findLastIndex((score, i) => score !== null && i < days.length - 1 && formatNumber(score, 1, 'en') !== formatNumber(newest ?? 0, 1, 'en'));
    const score = scores[at] ?? null;
    if (score === null) throw new Error('fixture has no second stress score');
    mockParams = { day: days[at]?.day ?? '' };
    await render(withAppData(<HealthScreen />, 'en'));
    expect(screen.getByTestId('health-row-stress')).toHaveTextContent(formatNumber(score, 1, 'en'), { exact: false });
    await act(async () => fireEvent.press(screen.getByTestId('health-row-stress')));
    expect(mockPush).toHaveBeenCalledWith(`/health/stress?day=${days[at]?.day ?? ''}`);
  });

  it('a vital row is one button with its value, its usual and its level in words', async () => {
    await render(withAppData(<HealthScreen />, 'en'));
    const row = screen.getByTestId('health-vital-hrv');
    expect(row.props.accessibilityRole).toBe('button');
    expect(row.props.accessibilityLabel).toMatch(/^HRV \d+ ms\. .*Average (inside|above|below) your usual \d+–\d+\. Worked out$/);
    expect(screen.getByTestId('health-vital-hrv-bar')).toBeTruthy();
    await act(async () => fireEvent.press(row));
    expect(mockPush).toHaveBeenCalledWith('/health/vital/hrv');
  });

  it('a vital row without a value says why, with the reason as its own button', async () => {
    await render(withAppData(<HealthScreen />, 'en', { days: [] }));
    const row = screen.getByTestId('health-vital-hrv');
    const reason = String(within(row).getByTestId('health-vital-hrv-why').props.children);
    expect(row.props.accessibilityLabel).toContain(reason);
  });

  it('shows skin temperature in °F with imperial units', async () => {
    await render(withAppData(<HealthScreen />, 'en', { settings: { ...createFixtureSettings('en', FIXTURE_NOW), units: 'imperial' } }));
    expect(screen.getByTestId('health-vital-skin-temperature')).toHaveTextContent('°F', { exact: false });
    expect(screen.getByTestId('health-vital-skin-temperature')).not.toHaveTextContent('°C', { exact: false });
  });

  it('shows live heart rate on the heart rate row while the stream runs', async () => {
    await render(withAppData(<HealthScreen />, 'en', { live: { active: true, heartRate: 64, lastRrMs: 930, updatedAt: 1 } }));
    expect(screen.getByTestId('health-row-heart-rate')).toHaveTextContent('Live 64 bpm', { exact: false });
  });
});

describe('no data yet', () => {
  it('no days: every vital row gives a reason and nothing crashes', async () => {
    await render(withAppData(<HealthScreen />, 'en', { days: [] }));
    expect(screen.getByTestId('health-vitals-title')).toHaveTextContent(translate('en', 'health.vitals.title'));
    for (const vital of ['hrv', 'resting-heart-rate']) expect(screen.getByTestId(`health-vital-${vital}-why`)).toBeTruthy();
    expect(screen.getByTestId('health-row-heart-rate')).toHaveTextContent(translate('en', 'health.hr.noData'), { exact: false });
  });

  it('one day: the ranges are still being learnt', async () => {
    await render(withAppData(<HealthScreen />, 'en', { days: days.slice(-1) }));
    expect(screen.getByTestId('health-vitals-calibrating')).toBeTruthy();
    expect(screen.getByTestId('health-vital-hrv')).toBeTruthy();
  });
});

describe('Dutch at 360 dp and 1.3x text', () => {
  it('keeps the title and row names whole', async () => {
    await render(withAppData(<HealthScreen />, 'nl', { device: v50 }));
    expect(screen.getByTestId('app-header-title').props.numberOfLines).toBe(1);
    expect(screen.getByTestId('app-header-title').props.adjustsFontSizeToFit).toBe(true);
    expect(screen.getByText(translate('nl', 'healthTab.mgOnly'))).toBeTruthy();
    expect(screen.getByTestId('health-vitals-title')).toHaveTextContent(/^Vitale waarden/);
  });
});

describe('review fixes', () => {
  it('names the range in place and says it is not a medical reference range', async () => {
    await render(withAppData(<HealthScreen />, 'en'));
    expect(screen.getByTestId('health-vitals-footnote')).toHaveTextContent(/not a medical range/);
    await act(async () => fireEvent.press(screen.getByTestId('health-vitals-title')));
    expect(screen.getByTestId('about-sheet')).toHaveTextContent(translate('en', 'term.normalRange.name'), { exact: false });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('says in one statement how many vitals are inside the usual, without a colour for outside', async () => {
    const base = createFixtureDays(FIXTURE_NOW);
    const last = base[base.length - 1];
    if (last === undefined) throw new Error('no day');
    const high = [...base.slice(0, -1), { ...last, restingHr: { ...last.restingHr, value: 90, reason: null } }];
    await render(withAppData(<HealthScreen />, 'en', { days: high }));
    await act(async () => fireEvent.press(screen.getByTestId('range-day')));
    const statement = screen.getByTestId('health-vitals-statement');
    expect(statement).toHaveTextContent(/^[0-4] of [1-5] are inside your usual range$/);
    expect(StyleSheet.flatten(statement.props.style).color).toBe(lightColors.textMuted);
  });

  it('shows each vital hint line under its row', async () => {
    await render(withAppData(<HealthScreen />, 'en'));
    expect(screen.getByTestId('health-vital-hrv-hint')).toHaveTextContent(translate('en', 'term.hrv.short'));
    expect(screen.getByTestId('health-vital-blood-oxygen-hint')).toHaveTextContent(translate('en', 'term.spo2.short'));
  });

  it('syncs when pulled down, as the old Vitals page did', async () => {
    const sync = jest.fn(async () => undefined);
    await render(withAppData(<HealthScreen />, 'en', { sync }));
    await act(async () => screen.getByTestId('screen-scroll').props.refreshControl.props.onRefresh());
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('shows a skin temperature change of 0.3 °C as +0.5 °F', async () => {
    const base = createFixtureDays(FIXTURE_NOW);
    const last = base[base.length - 1];
    if (last === undefined) throw new Error('no day');
    const warm = [...base.slice(0, -1), { ...last, skinTempDeviationC: { ...last.skinTempDeviationC, value: 0.3, reason: null } }];
    await render(withAppData(<HealthScreen />, 'en', { days: warm, settings: { ...createFixtureSettings('en', FIXTURE_NOW), units: 'imperial' } }));
    await act(async () => fireEvent.press(screen.getByTestId('range-day')));
    expect(screen.getByTestId('health-vital-skin-temperature-line')).toHaveTextContent(/^\+0[.,]5 °F from your usual\./);
  });

  it('marks a corrected skin temperature change as corrected', async () => {
    const base = createFixtureDays(FIXTURE_NOW);
    const last = base[base.length - 1];
    if (last === undefined) throw new Error('no day');
    const corrected = [...base.slice(0, -1), { ...last, skinTempDeviationC: { value: 0.3, reason: null, coverage: 1, algo: CANDIDATE_ALGO.skinTempCorrected } }];
    await render(withAppData(<HealthScreen />, 'en', { days: corrected }));
    await act(async () => fireEvent.press(screen.getByTestId('range-day')));
    expect(screen.getByTestId('health-vital-skin-temperature-line')).toHaveTextContent(/^\+0[.,]3 °C from your usual, corrected/);
  });

  it('opens on Day when a link asks for it', async () => {
    mockParams = { day: '2026-11-20', range: 'day' };
    await render(withAppData(<HealthScreen />, 'en'));
    expect(screen.getByTestId('range-label')).toHaveTextContent('20 Nov', { exact: false });
  });
});

describe('round 2 polish', () => {
  it('reads the visible count in the header label', async () => {
    await render(withAppData(<HealthScreen />, 'en'));
    const label = String(screen.getByTestId('health-vitals-title').props.accessibilityLabel);
    expect(label).toMatch(/^Vitals\. (All \d are|\d of \d are) inside your usual range /);
    expect(label).toContain(translate('en', 'term.normalRange.name'));
  });
});

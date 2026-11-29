import { render, screen, within } from '@testing-library/react-native';
import type { ComponentProps, createElement, ReactNode } from 'react';

import { createFixtureDays } from '@/data/fixtureSource';
import { CATALOGUE } from '@/data/healthDerived';
import { termName, type TermId } from '@/data/terms';
import type { Language } from '@/data/types';
import { defaultUserData } from '@/data/userData';
import { translate, type TranslationKey } from '@/i18n';
import { buildWidgetFile, widgetView } from '@/lib/widgetSnapshot';
import { DashboardGrid } from '@/ui/daily/cards';
import type { MetricName as RealMetricName } from '@/ui/explain/MetricName';

import { FIXTURE_NOW, withAppData } from './support/appData';

interface ShownName {
  term: TermId;
  label: string | undefined;
}

let mockParams: Record<string, string | undefined> = {};
const mockShownNames: ShownName[] = [];

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/ui/explain/MetricName', () => {
  const actual = jest.requireActual<{ MetricName: typeof RealMetricName }>('@/ui/explain/MetricName');
  const react = jest.requireActual<{ createElement: typeof createElement }>('react');
  return {
    MetricName: (props: ComponentProps<typeof RealMetricName>) => {
      mockShownNames.push({ term: props.target.term, label: props.label });
      return react.createElement(actual.MetricName, props);
    },
  };
});

import HealthScreen from '@/app/(tabs)/health';
import SleepScreen from '@/app/(tabs)/sleep';
import CycleScreen from '@/app/health/cycle';
import MetricsScreen from '@/app/health/metrics';
import ReportScreen from '@/app/health/report';
import JournalScreen from '@/app/journal/index';
import ReadinessScreen from '@/app/readiness/index';
import VitalScreen from '@/app/health/vital/[vital]';
import { METRIC_SPECS, METRIC_SLUGS, VITAL_OF_METRIC } from '@/ui/daily/metrics';
import TrainingScreen from '@/app/(tabs)/training';
import CaloriesScreen from '@/app/training/calories';
import RecoveryScreen from '@/app/training/recovery';
import StepsScreen from '@/app/training/steps';
import LoadTargetScreen from '@/app/training/target';
import WeekReviewScreen from '@/app/week/index';

import { MonthReviewScreen } from './support/weekReview';

const days = createFixtureDays(FIXTURE_NOW);
const userData = { ...defaultUserData(), onboardingDone: true, dashboardTiles: ['hrv' as const, 'restingHr' as const, 'respiratoryRate' as const, 'spo2' as const, 'skinTemp' as const] };

const REPORT_ROW_TERM: Readonly<Record<string, TermId>> = {
  readiness: 'readiness',
  sleepScore: 'sleepScore',
  load: 'load',
  asleep: 'asleep',
  need: 'sleepNeed',
  hrv: 'hrv',
  rhr: 'restingHr',
  resp: 'respiratoryRate',
  spo2: 'spo2',
  tempDeviation: 'skinTempChange',
  steps: 'steps',
};

const READINESS_ROW_TERM: Readonly<Record<string, TermId>> = {
  hrv: 'hrv',
  rhr: 'restingHr',
  sleep: 'sleepScore',
  resp: 'respiratoryRate',
  spo2: 'spo2',
  temp: 'skinTempChange',
};

function tFor(language: Language): (key: TranslationKey) => string {
  return (key) => translate(language, key);
}

function names(term: TermId, language: Language): readonly [string, string] {
  const t = tFor(language);
  return [termName(term, t), termName(term, t, true)];
}

function shownNames(): ShownName[] {
  const seen = new Map<string, ShownName>();
  for (const shown of mockShownNames) seen.set(`${shown.term}|${shown.label ?? ''}`, shown);
  return [...seen.values()];
}

function expectOnlyTermNames(language: Language, some = true): ShownName[] {
  const shown = shownNames();
  if (some) expect(shown.length).toBeGreaterThan(0);
  const wrong = shown.filter(({ term, label }) => label !== undefined && !names(term, language).includes(label)).map(({ term, label }) => `${term}: ${label ?? ''}`);
  expect(wrong).toEqual([]);
  return shown;
}

function labelOf(term: TermId): string | undefined {
  return shownNames().find((shown) => shown.term === term)?.label;
}

beforeEach(() => {
  mockParams = {};
  mockShownNames.length = 0;
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe.each(['en', 'nl'] as const)('each metric label is exactly its term name or short name (%s)', (language) => {
  const long = (term: TermId): string => names(term, language)[0];
  const short = (term: TermId): string => names(term, language)[1];

  it('Health vitals, with the short change name on the temperature row', async () => {
    await render(withAppData(<HealthScreen />, language));
    expectOnlyTermNames(language);
    for (const term of ['hrv', 'restingHr', 'respiratoryRate', 'spo2', 'skinTemp'] as const) expect(labelOf(term)).toBe(long(term));
    expect(screen.getByTestId('health-vital-skin-temperature-sub')).toHaveTextContent(new RegExp(`${short('skinTempChange')} [+−-]?\\d`));
  });

  it('the metric list', async () => {
    await render(withAppData(<MetricsScreen />, language));
    for (const item of CATALOGUE) {
      if (item.term === null) continue;
      const row = screen.queryByTestId(`metric-${item.id}`);
      if (row !== null) expect(within(row).getByText(long(item.term))).toBeTruthy();
    }
  });

  it('Readiness', async () => {
    await render(withAppData(<ReadinessScreen />, language));
    expectOnlyTermNames(language, false);
    for (const [id, term] of Object.entries(READINESS_ROW_TERM)) expect(within(screen.getByTestId(`row-${id}`)).getByText(`${short(term)} ›`)).toBeTruthy();
  });

  it('Readiness, Week to Year', async () => {
    mockParams = { range: 'month' };
    await render(withAppData(<ReadinessScreen />, language));
    expectOnlyTermNames(language, false);
    expect(within(screen.getByTestId('card-readiness-bars')).getByText(long('readiness'))).toBeTruthy();
    expect(within(screen.getByTestId('card-rhr')).getByText(long('restingHr'))).toBeTruthy();
    expect(within(screen.getByTestId('card-load')).getByText(long('load'))).toBeTruthy();
    expect(within(screen.getByTestId('card-sleep')).getByText(long('sleepScore'))).toBeTruthy();
  });

  it('Journal & impacts, the outcome switch', async () => {
    mockParams = { tab: 'impacts' };
    await render(withAppData(<JournalScreen />, language));
    expect(screen.getByTestId('impacts-metric-readiness')).toHaveTextContent(short('readiness'));
    expect(screen.getByTestId('impacts-metric-sleepScore')).toHaveTextContent(short('sleepScore'));
    expect(screen.getByTestId('impacts-metric-hrv')).toHaveTextContent(short('hrv'));
  });

  it('the vital page, with the temperature hero named as the change', async () => {
    mockParams = { vital: 'skin-temperature' };
    await render(withAppData(<VitalScreen />, language));
    expect(screen.getByTestId('pill-respiratory-rate')).toHaveTextContent(short('respiratoryRate'));
    expect(screen.getByTestId('pill-skin-temperature')).toHaveTextContent(short('skinTemp'));
    expect(screen.getAllByText(long('skinTemp')).length).toBeGreaterThan(0);
    expect(screen.getByTestId('metric-hero-name')).toHaveTextContent(long('skinTempChange'), { exact: false });
  });

  it.each(METRIC_SLUGS)('each vital page is titled with its long name and its chip with the short one (%s)', async (metric) => {
    const term = METRIC_SPECS[metric].term;
    mockParams = { vital: VITAL_OF_METRIC[metric] };
    await render(withAppData(<VitalScreen />, language));
    expect(screen.getAllByText(long(term)).length).toBeGreaterThan(0);
    expect(screen.getByTestId(`pill-${VITAL_OF_METRIC[metric]}`)).toHaveTextContent(short(term));
    if (metric === 'hrv') expect(within(screen.getByTestId('method-beats')).getByText(long('beatQuality'))).toBeTruthy();
  });

  it('Home tiles', async () => {
    await render(withAppData(<DashboardGrid days={days} index={days.length - 1} />, language, { userData }));
    const shown = expectOnlyTermNames(language);
    for (const term of ['hrv', 'restingHr', 'respiratoryRate', 'spo2', 'skinTemp'] as const) expect(shown.find((s) => s.term === term)?.label).toBe(long(term));
  });

  it('Sleep, with the short name on the change tile', async () => {
    await render(withAppData(<SleepScreen />, language));
    expectOnlyTermNames(language);
    for (const term of ['asleep', 'inBed', 'sleepNeed', 'respiratoryRate', 'skinTemp'] as const) expect(labelOf(term)).toBe(long(term));
    expect(labelOf('skinTempChange')).toBe(short('skinTempChange'));
  });

  it('Cycle, with the short change name on the tile', async () => {
    await render(withAppData(<CycleScreen />, language));
    expectOnlyTermNames(language);
    expect(labelOf('skinTempChange')).toBe(short('skinTempChange'));
    expect(screen.getByTestId('cycle-tile-temp')).toHaveTextContent(short('skinTempChange'), { exact: false });
    expect(screen.getByTestId('cycle-tile-temp')).not.toHaveTextContent(long('skinTempChange'), { exact: false });
  });

  it('Health', async () => {
    await render(withAppData(<HealthScreen />, language));
    expect(within(screen.getByTestId('health-row-heart-rate')).getByText(long('heartRate'))).toBeTruthy();
    expect(within(screen.getByTestId('health-row-stress')).getByText(long('stress'))).toBeTruthy();
    expect(within(screen.getByTestId('health-row-vo2max')).getByText(long('vo2max'))).toBeTruthy();
  });

  it('Training, Day', async () => {
    await render(withAppData(<TrainingScreen />, language));
    expectOnlyTermNames(language);
    expect(within(screen.getByTestId('training-hr-link')).getByText(long('heartRate'))).toBeTruthy();
    expect(within(screen.getByTestId('steps-card')).getByText(long('steps'))).toBeTruthy();
    expect(within(screen.getByTestId('calories-tile')).getByText(long('calories'))).toBeTruthy();
  });

  it('Training › Load target, with each counted input named as its term', async () => {
    await render(withAppData(<LoadTargetScreen />, language));
    expectOnlyTermNames(language);
    expect(labelOf('loadTarget')).toBe(long('loadTarget'));
    for (const term of ['loadMaxHr', 'loadDose', 'validMinutes'] as const) expect(within(screen.getByTestId('target-counted')).getByText(long(term))).toBeTruthy();
  });

  it('Training › Steps, Calories and Heart-rate recovery titles', async () => {
    const view = await render(withAppData(<StepsScreen />, language));
    expect(screen.getAllByText(long('steps')).length).toBeGreaterThan(0);
    await view.rerender(withAppData(<CaloriesScreen />, language));
    expect(screen.getAllByText(long('calories')).length).toBeGreaterThan(0);
    await view.rerender(withAppData(<RecoveryScreen />, language));
    expect(screen.getAllByText(long('hrRecovery')).length).toBeGreaterThan(0);
    expectOnlyTermNames(language);
  });

  it('the health report', async () => {
    await render(withAppData(<ReportScreen />, language));
    for (const [id, term] of Object.entries(REPORT_ROW_TERM)) {
      const row = screen.queryByTestId(`report-row-${id}`);
      if (row !== null) expect(within(row).getByText(long(term))).toBeTruthy();
    }
  });

  it('the Week review, Week and Month', async () => {
    const avg = (term: TermId): string => translate(language, 'plan.report.avg', { name: short(term) });
    await render(withAppData(<WeekReviewScreen />, language));
    expect(screen.getByTestId('report-readiness')).toHaveTextContent(avg('readiness'), { exact: false });
    expect(screen.getByTestId('report-load')).toHaveTextContent(avg('load'), { exact: false });
    expect(screen.getByTestId('report-sleep')).toHaveTextContent(avg('asleep'), { exact: false });
    for (const [id, term] of [['readiness', 'readiness'], ['load', 'load'], ['sleep', 'asleep'], ['hrv', 'hrv'], ['restingHr', 'restingHr']] as const) {
      expect(within(screen.getByTestId(`report-row-${id}`)).getByText(long(term), { includeHiddenElements: true })).toBeTruthy();
    }
    await render(withAppData(<MonthReviewScreen />, language));
    for (const [id, term] of [['report-sleepscore', 'sleepScore'], ['report-readiness', 'readiness'], ['report-hrv', 'hrv']] as const) {
      expect(screen.getByTestId(id)).toHaveTextContent(avg(term), { exact: false });
    }
  });

  it('widgets', () => {
    const latest = days[days.length - 1];
    const file = buildWidgetFile({ enabled: true, day: latest, syncedAt: 1, language, readinessNightsLeft: null });
    const view = widgetView(file, { nowS: 1, today: latest?.day ?? '', fallbackLanguage: language });
    if (view.kind !== 'values') throw new Error('expected values');
    expect([...view.scores, ...view.vitals].map((line) => line.label)).toEqual((['readiness', 'sleepScore', 'load', 'restingHr', 'hrv'] as const).map((id) => short(id)));
  });
});

it('the health report summary uses the short names', async () => {
  await render(withAppData(<ReportScreen />, 'en'));
  for (const label of ['Resting HR (avg)', 'Resp. rate (avg)', 'SpO₂ (night avg)', 'Asleep (avg)']) expect(screen.getAllByText(label).length).toBeGreaterThan(0);
});

import { render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import type { ReactTestRendererJSON } from 'react-test-renderer';

import { createFixtureDays } from '@/data/fixtureSource';
import { TERM_IDS, termName } from '@/data/terms';
import type { Language } from '@/data/types';
import { defaultUserData } from '@/data/userData';
import { translate, type TranslationKey } from '@/i18n';
import { buildWidgetFile, widgetView } from '@/lib/widgetSnapshot';
import { DashboardGrid } from '@/ui/daily/cards';

import { FIXTURE_NOW, withAppData } from './support/appData';

let mockParams: Record<string, string | undefined> = {};

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import SleepScreen from '@/app/(tabs)/sleep';
import CycleScreen from '@/app/health/cycle';
import MetricsScreen from '@/app/health/metrics';
import ReportScreen from '@/app/health/report';
import VitalsScreen from '@/app/health/vitals';
import ReadinessScreen from '@/app/readiness/index';
import MetricDetailScreen from '@/app/recovery/metric/[metric]';

const days = createFixtureDays(FIXTURE_NOW);
const userData = { ...defaultUserData(), onboardingDone: true, dashboardTiles: ['hrv' as const, 'restingHr' as const, 'respiratoryRate' as const, 'spo2' as const, 'skinTemp' as const] };

const OLD_VARIANTS = [
  'Breathing',
  'Breathing rate',
  'Breathing rate (avg)',
  'Ademhaling',
  'Average heart rate (day)',
  '24-hour heart rate',
  'Sleep (avg)',
  'Slept',
  'Needed',
  'Slept last night',
  'Need for this night',
  'Tonight you need',
  'Load target today',
  'Your usual load',
];

function texts(node: ReactTestRendererJSON | ReactTestRendererJSON[] | null, out: string[] = []): string[] {
  if (node === null) return out;
  if (Array.isArray(node)) {
    for (const child of node) texts(child, out);
    return out;
  }
  const own = (node.children ?? []).filter((child): child is string => typeof child === 'string').join('');
  if (own !== '') out.push(own.replace(/ ›$/, ''));
  for (const child of node.children ?? []) if (typeof child !== 'string') texts(child, out);
  return out;
}

function namesIn(language: Language): { names: Set<string>; labels: (shown: readonly string[]) => string[] } {
  const t = (key: TranslationKey) => translate(language, key);
  const names = new Set(TERM_IDS.flatMap((id) => [termName(id, t), termName(id, t, true)]));
  return { names, labels: (shown) => [...new Set(shown.filter((text) => names.has(text)))].sort() };
}

function shownTexts(): string[] {
  return texts(screen.toJSON());
}

function expectNoOldVariant(shown: readonly string[]): void {
  for (const variant of OLD_VARIANTS) expect(shown).not.toContain(variant);
}

beforeEach(() => {
  mockParams = {};
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('each screen labels a metric only with its term name or short name', () => {
  const en = namesIn('en');

  it('Vitals uses the long names, and the temperature caption names the change', async () => {
    await render(withAppData(<VitalsScreen />, 'en'));
    const shown = shownTexts();
    expectNoOldVariant(shown);
    expect(en.labels(shown)).toEqual(['Blood oxygen', 'HRV', 'Resting heart rate', 'Respiratory rate', 'Skin temperature'].sort());
    expect(screen.getByTestId('vital-temp')).toHaveTextContent(/Skin temp change [+−-]?\d/);
  });

  it('the metric list uses the long names', async () => {
    await render(withAppData(<MetricsScreen />, 'en'));
    const shown = shownTexts();
    expectNoOldVariant(shown);
    expect(en.labels(shown)).toEqual(
      expect.arrayContaining(['Blood oxygen', 'Heart rate', 'Resting heart rate', 'Respiratory rate', 'Skin temperature', 'Skin temperature change', 'Sleep need', 'Time asleep']),
    );
  });

  it('Readiness contributor rows use the short names', async () => {
    await render(withAppData(<ReadinessScreen />, 'en'));
    const shown = shownTexts();
    expectNoOldVariant(shown);
    expect(en.labels(shown)).toEqual(expect.arrayContaining(['HRV', 'Resp. rate', 'Resting HR', 'Skin temp change', 'SpO₂']));
    expect(shown).not.toContain('Skin temp');
  });

  it('the metric page uses the long name as title and short names on the chips', async () => {
    mockParams = { metric: 'resp' };
    await render(withAppData(<MetricDetailScreen />, 'en'));
    expect(screen.getByTestId('pill-resp')).toHaveTextContent('Resp. rate');
    expect(screen.getByTestId('pill-temp')).toHaveTextContent('Skin temp');
    expect(shownTexts()).toContain('Respiratory rate');
  });

  it('Home tiles use the long names', async () => {
    await render(withAppData(<DashboardGrid days={days} index={days.length - 1} />, 'en', { userData }));
    expect(en.labels(shownTexts())).toEqual(['Blood oxygen', 'HRV', 'Resting heart rate', 'Respiratory rate', 'Skin temperature'].sort());
  });

  it('Sleep tiles use the long names and keep the measured and the change apart', async () => {
    await render(withAppData(<SleepScreen />, 'en'));
    const shown = shownTexts();
    expectNoOldVariant(shown);
    expect(en.labels(shown)).toEqual(expect.arrayContaining(['Skin temperature', 'Skin temperature change', 'Time asleep', 'Time in bed', 'Sleep need', 'Respiratory rate']));
  });

  it('the Cycle tile names the change, not the measured value', async () => {
    await render(withAppData(<CycleScreen />, 'en'));
    expect(shownTexts()).not.toContain('Skin temp');
    expect(shownTexts()).toContain('Skin temperature change');
  });

  it('the health report uses the long names and short names in its summary', async () => {
    await render(withAppData(<ReportScreen />, 'en'));
    const shown = shownTexts();
    expectNoOldVariant(shown);
    expect(shown).toEqual(expect.arrayContaining(['Resting HR (avg)', 'Resp. rate (avg)', 'SpO₂ (night avg)', 'Asleep (avg)', 'Resting heart rate', 'Respiratory rate', 'Skin temperature change']));
  });

  it('widgets use the short names in both languages', () => {
    const latest = days[days.length - 1];
    for (const language of ['en', 'nl'] as const) {
      const file = buildWidgetFile({ enabled: true, day: latest, syncedAt: 1, language, readinessNightsLeft: null });
      const view = widgetView(file, { nowS: 1, today: latest?.day ?? '', fallbackLanguage: language });
      if (view.kind !== 'values') throw new Error('expected values');
      const t = (key: TranslationKey) => translate(language, key);
      expect([...view.scores, ...view.vitals].map((line) => line.label)).toEqual(['readiness', 'sleepScore', 'load', 'restingHr', 'hrv'].map((id) => termName(id as (typeof TERM_IDS)[number], t, true)));
    }
  });

  it('Dutch screens use the Dutch names', async () => {
    const nl = namesIn('nl');
    await render(withAppData(<VitalsScreen />, 'nl'));
    const shown = shownTexts();
    expectNoOldVariant(shown);
    expect(nl.labels(shown)).toEqual(['Bloedzuurstof', 'HRV', 'Ademfrequentie', 'Huidtemperatuur', 'Rusthartslag'].sort());
  });
});

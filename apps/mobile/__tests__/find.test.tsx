import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };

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

import FindScreen from '@/app/find';
import { createFixtureDays } from '@/data/fixtureSource';
import { termName } from '@/data/terms';
import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';

const tEn: TFunction = (key, params) => translate('en', key, params);
const tNl: TFunction = (key, params) => translate('nl', key, params);

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
  mockPush.mockClear();
  mockParams = {};
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Find', () => {
  it('shows the metric groups and the way to settings and terms before you type', async () => {
    await render(withAppData(<FindScreen />));
    expect(screen.getByTestId('app-header-title')).toHaveTextContent(translate('en', 'find.title'));
    expect(screen.getByTestId('find-search').props.placeholder).toBe('Metric or setting…');
    expect(screen.getByTestId('find-search').props.accessibilityLabel).toBe('Find a metric or setting');
    expect(screen.getByText(translate('en', 'health.metrics.cat.readiness'))).toBeTruthy();
    expect(screen.getByTestId('metric-spo2')).toHaveTextContent(termName('spo2', tEn), { exact: false });
    await fireEvent.press(screen.getByTestId('find-all-settings'));
    expect(mockPush).toHaveBeenLastCalledWith('/you');
    await fireEvent.press(screen.getByTestId('find-all-terms'));
    expect(mockPush).toHaveBeenLastCalledWith('/settings/terms');
  });

  it('finds blood oxygen and opens its page', async () => {
    await render(withAppData(<FindScreen />));
    await fireEvent.changeText(screen.getByTestId('find-search'), 'blood oxygen');
    const group = screen.getByTestId('find-group-metrics');
    expect(within(group).getByTestId('metric-spo2')).toBeTruthy();
    expect(screen.queryByTestId('metric-hrv')).toBeNull();
    await fireEvent.press(screen.getByTestId('metric-spo2'));
    expect(mockPush).toHaveBeenLastCalledWith('/health/vital/blood-oxygen');
  });

  it('finds the units setting, says where it lives and opens that page', async () => {
    await render(withAppData(<FindScreen />));
    await fireEvent.changeText(screen.getByTestId('find-search'), 'units');
    const row = within(screen.getByTestId('find-group-settings')).getByTestId('find-setting-units');
    expect(row).toHaveTextContent(translate('en', 'set.section.display'), { exact: false });
    await fireEvent.press(row);
    expect(mockPush).toHaveBeenLastCalledWith('/you/display');
  });

  it('groups numbers, settings, help and words, the first three of each with a way to the rest', async () => {
    await render(withAppData(<FindScreen />));
    await fireEvent.changeText(screen.getByTestId('find-search'), 'sleep');
    const numbers = screen.getByTestId('find-group-metrics');
    expect(numbers).toHaveTextContent(translate('en', 'youHelp.find.numbers'), { exact: false });
    expect(within(numbers).getAllByTestId(/^(metric-\w+|find-(page|metric)-\w+)$/)).toHaveLength(3);
    await fireEvent.press(within(numbers).getByTestId('find-more-metrics'));
    expect(within(screen.getByTestId('find-group-metrics')).queryByTestId('find-more-metrics')).toBeNull();
    const help = screen.getByTestId('find-group-help');
    expect(help).toHaveTextContent(translate('en', 'youHelp.find.help'), { exact: false });
    await fireEvent.press(within(help).getByTestId('find-help-fixSleep'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/help/answers', params: { group: 'find', open: 'fixSleep' } });
    const words = screen.getByTestId('find-group-terms');
    expect(words).toHaveTextContent(translate('en', 'youHelp.find.words'), { exact: false });
    await fireEvent.press(within(words).getByTestId('find-search-terms'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/settings/terms', params: { q: 'sleep' } });
  });

  it('shows a value on the right of a number it found, next to its info button', async () => {
    const days = createFixtureDays(FIXTURE_NOW).map((d) => ({ ...d, spo2: { ...d.spo2, value: 96.4, reason: null } }));
    await render(withAppData(<FindScreen />, 'en', { days }));
    await fireEvent.changeText(screen.getByTestId('find-search'), 'blood oxygen');
    const row = screen.getByTestId('metric-spo2');
    expect(within(row).getByText(/96\.4/)).toBeTruthy();
    expect(within(row).getByTestId('metric-spo2-about')).toBeTruthy();
  });

  it('takes a query from the link that opened it', async () => {
    mockParams = { q: 'units' };
    await render(withAppData(<FindScreen />));
    expect(screen.getByTestId('find-search').props.value).toBe('units');
    expect(screen.getByTestId('find-setting-units')).toBeTruthy();
  });

  it('opens a glossary term that only matches by its description', async () => {
    await render(withAppData(<FindScreen />));
    await fireEvent.changeText(screen.getByTestId('find-search'), 'artefacts');
    await fireEvent.press(within(screen.getByTestId('find-group-terms')).getByTestId('find-term-beatQuality'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/settings/terms', params: { q: termName('beatQuality', tEn) } });
  });

  it('keeps the viewed day on pages that take one', async () => {
    const days = createFixtureDays(FIXTURE_NOW);
    const past = days[days.length - 3]?.day ?? '';
    mockParams = { day: past };
    await render(withAppData(<FindScreen />));
    await fireEvent.changeText(screen.getByTestId('find-search'), 'blood oxygen');
    await fireEvent.press(screen.getByTestId('metric-spo2'));
    expect(mockPush).toHaveBeenLastCalledWith(`/health/vital/blood-oxygen?day=${past}`);
    await fireEvent.changeText(screen.getByTestId('find-search'), 'packet log');
    await fireEvent.press(screen.getByTestId('find-page-bandRaw'));
    expect(mockPush).toHaveBeenLastCalledWith('/band/raw');
  });

  it('keeps the viewed day from the metric list too', async () => {
    const days = createFixtureDays(FIXTURE_NOW);
    const past = days[days.length - 2]?.day ?? '';
    mockParams = { day: past };
    await render(withAppData(<FindScreen />));
    await fireEvent.press(screen.getByTestId('metric-readiness'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/readiness', params: { day: past } });
  });

  it.each(['a', 'de', 'the', 'het'])('keeps the metric list while only "%s" is typed', async (query) => {
    await render(withAppData(<FindScreen />));
    await fireEvent.changeText(screen.getByTestId('find-search'), query);
    expect(screen.queryByTestId('find-no-match')).toBeNull();
    expect(screen.queryByTestId('find-search-terms')).toBeNull();
    expect(screen.getByTestId('metrics-chips')).toBeTruthy();
    expect(screen.getByTestId('metric-hrv')).toBeTruthy();
  });

  it('follows a new query in the link while it is open, and keeps what you typed otherwise', async () => {
    mockParams = { q: 'units' };
    const view = await render(withAppData(<FindScreen />));
    await fireEvent.changeText(screen.getByTestId('find-search'), 'hrv');
    await view.rerender(withAppData(<FindScreen />));
    expect(screen.getByTestId('find-search').props.value).toBe('hrv');
    mockParams = { q: 'steps' };
    await view.rerender(withAppData(<FindScreen />));
    expect(screen.getByTestId('find-search').props.value).toBe('steps');
    expect(screen.getByTestId('metric-steps')).toBeTruthy();
  });

  it('answers a question typed in words', async () => {
    await render(withAppData(<FindScreen />));
    await fireEvent.changeText(screen.getByTestId('find-search'), 'what is hrv');
    expect(screen.getByTestId('metric-hrv')).toBeTruthy();
    expect(screen.queryByTestId('find-no-match')).toBeNull();
  });

  it('says nothing matched and offers the glossary', async () => {
    await render(withAppData(<FindScreen />));
    await fireEvent.changeText(screen.getByTestId('find-search'), 'xqzvw');
    expect(screen.getByTestId('find-no-match')).toHaveTextContent(translate('en', 'find.noMatch', { query: 'xqzvw' }));
    expect(screen.queryByTestId('find-group-metrics')).toBeNull();
    await fireEvent.press(screen.getByTestId('find-search-terms'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/settings/terms', params: { q: 'xqzvw' } });
  });

  it('works with no recorded days', async () => {
    await render(withAppData(<FindScreen />, 'en', { days: [] }));
    expect(screen.getByTestId('metric-spo2')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('find-search'), 'blood oxygen');
    await fireEvent.press(screen.getByTestId('metric-spo2'));
    expect(mockPush).toHaveBeenLastCalledWith('/health/vital/blood-oxygen');
  });

  it('never shows a bare No data: a missing metric gives its reason and opens the why sheet', async () => {
    await render(withAppData(<FindScreen />, 'en', { days: [] }));
    expect(screen.queryByText('No data')).toBeNull();
    expect(screen.getByTestId('metric-spo2')).toHaveTextContent(translate('en', 'why.status.notRecorded'), { exact: false });
    await fireEvent.press(screen.getByTestId('metric-spo2-about'));
    expect(screen.getByTestId('why-sheet')).toBeTruthy();
  });

  it('names where a row without a value lives instead of No data', async () => {
    await render(withAppData(<FindScreen />));
    for (const id of ['ecg', 'bloodPressure', 'cycle', 'labs']) expect(screen.getByTestId(`metric-${id}`)).toHaveTextContent(translate('en', 'tabs.health'), { exact: false });
    expect(screen.queryByText('No data')).toBeNull();
  });

  it('labels the header search with the new copy', () => {
    expect(translate('en', 'home.find')).toBe('Find a metric or setting');
    expect(translate('nl', 'home.find')).toBe('Zoek een waarde of instelling');
  });

  it('works with a single recorded day', async () => {
    const days = createFixtureDays(FIXTURE_NOW).slice(-1);
    await render(withAppData(<FindScreen />, 'en', { days }));
    await fireEvent.changeText(screen.getByTestId('find-search'), 'readiness');
    await fireEvent.press(screen.getByTestId('metric-readiness'));
    expect(mockPush).toHaveBeenLastCalledWith('/readiness');
  });

  it('searches in Dutch and fits at 360 dp with 1.3x text', async () => {
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(withAppData(<FindScreen />, 'nl'));
    const title = screen.getByTestId('app-header-title');
    expect(title).toHaveTextContent(translate('nl', 'find.title'));
    expect(title.props.adjustsFontSizeToFit).toBe(true);
    for (const term of ['skinTempChange', 'respiratoryRate', 'consistency'] as const) {
      expect(screen.getByText(termName(term, tNl)).props.numberOfLines).toBeUndefined();
    }
    for (const id of ['hrRecovery', 'offNight', 'sleepRegularity'] as const) {
      await fireEvent.changeText(screen.getByTestId('find-search'), termName(id, tNl));
      expect(within(screen.getByTestId(`find-metric-${id}`)).getByText(termName(id, tNl)).props.numberOfLines).toBeUndefined();
    }
    expect(screen.getByTestId('find-search-terms')).toHaveTextContent(termName('sleepRegularity', tNl), { exact: false });
    await fireEvent.changeText(screen.getByTestId('find-search'), 'zuurstof');
    expect(within(screen.getByTestId('find-group-metrics')).getByTestId('metric-spo2')).toHaveTextContent(termName('spo2', tNl), { exact: false });
    await fireEvent.changeText(screen.getByTestId('find-search'), 'eenheden');
    expect(screen.getByTestId('find-setting-units')).toHaveTextContent(translate('nl', 'set.units'), { exact: false });
  });
});

describe('values in Find', () => {
  it('shows blood oxygen with one decimal, like its page', async () => {
    const days = createFixtureDays(FIXTURE_NOW).map((d) => ({ ...d, spo2: { ...d.spo2, value: 96.4, reason: null } }));
    await render(withAppData(<FindScreen />, 'en', { days }));
    expect(screen.getByTestId('metric-spo2')).toHaveTextContent('96.4', { exact: false });
  });
});

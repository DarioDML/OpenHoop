import { ALGO } from '@openhoop/analytics';
import { SLOTS } from '@openhoop/core/calculations';
import type * as Calculations from '@openhoop/core/calculations';
import type { PreviewPoint, PreviewSeries } from '@openhoop/core/calculations';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import type { CalculationState } from '@/data/calculationChoice';
import type { Language, SyncProgressView } from '@/data/types';
import { useExplain, type ExplainTarget } from '@/ui/explain/ExplainProvider';

import { fixtureAppData, withAppData, type AppDataOverrides } from './support/appData';

const mockPush = jest.fn();
const mockParams: { metric?: string } = { metric: 'readiness' };
const mockWindow = { width: 412, height: 915, scale: 3, fontScale: 1 };

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('@openhoop/core/calculations', () => {
  const actual = jest.requireActual<typeof Calculations>('@openhoop/core/calculations');
  const none = Object.fromEntries(Object.entries(actual.SLOTS).map(([metric, slot]) => [metric, { ...slot, candidates: [] }]));
  return {
    ...actual,
    SLOTS: {
      ...none,
      readiness: { ...actual.SLOTS.readiness, candidates: [{ algo: 'readiness.test@9', run: actual.SLOTS.readiness.current.run }] },
    },
  };
});

import CalculationRoute from '@/app/settings/calculation';
import AccuracyScreen from '@/app/you/accuracy';

const OPTION = 'readiness.test@9';
const IMPORTED_S = Date.UTC(2026, 10, 24, 12) / 1000;

function day(i: number): string {
  return new Date(Date.UTC(2026, 9, 17 + i)).toISOString().slice(0, 10);
}

function series(points: readonly Omit<PreviewPoint, 'day'>[], optionAlgo = OPTION, inUseAlgo: string = ALGO.readiness): PreviewSeries {
  const offset = 40 - points.length;
  return { metric: 'readiness', inUseAlgo, optionAlgo, points: points.map((p, i) => ({ ...p, day: day(offset + i) })) };
}

function readyPoints(): Omit<PreviewPoint, 'day'>[] {
  return Array.from({ length: 40 }, (_, i) => {
    if (i >= 30 && i <= 32) return { inUse: 60, option: 70, reference: 55 };
    if (i === 25) return { inUse: 30, option: 42, reference: 55 };
    return { inUse: 50, option: 52, reference: 55 };
  });
}

function ready(preview: PreviewSeries = series(readyPoints())): CalculationState {
  return { status: 'ready', metric: 'readiness', preview };
}

const previewCalculation = jest.fn(async (): Promise<void> => undefined);
const setAlgoChoice = jest.fn(async (_metric: string, _algo: string | null): Promise<boolean> => true);

function overrides(extra: AppDataOverrides = {}): AppDataOverrides {
  return { previewCalculation, setAlgoChoice, vendorImportedAt: IMPORTED_S, ...extra };
}

function view(extra: AppDataOverrides = {}, language: Language = 'en') {
  return withAppData(<CalculationRoute />, language, overrides(extra));
}

async function layout(testID: string): Promise<void> {
  await fireEvent(screen.getByTestId(testID), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 288, height: 168 } } });
}

const DAYS = fixtureAppData().days.length;
const WITH_ALTERNATIVE = SLOTS.readiness;
const WITHOUT_ALTERNATIVE = { ...SLOTS.readiness, candidates: [] };

beforeEach(() => {
  mockPush.mockClear();
  previewCalculation.mockClear();
  setAlgoChoice.mockClear();
  mockParams.metric = 'readiness';
  SLOTS.readiness = WITH_ALTERNATIVE;
  Object.assign(mockWindow, { width: 412, height: 915, fontScale: 1 });
});

describe('choose a calculation', () => {
  it('lists Standard and the alternative with their lines and previews the alternative first', async () => {
    await render(view({ calculation: ready() }));
    for (const text of ['Calculation', 'Readiness', 'Choose how Readiness is worked out', 'Now using: Standard', 'Calculations'])
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    const standard = within(screen.getByTestId(`calc-option-${ALGO.readiness}`));
    expect(standard.getByText('Standard')).toBeTruthy();
    expect(standard.getByText('In use')).toBeTruthy();
    expect(standard.getByText('Compares last night with your own last 28 complete nights, without unusual nights. 50 is usual for you.')).toBeTruthy();
    expect(standard.getByText('Based on: Manresa-Rocamora 2021; Granero-Gallegos 2020')).toBeTruthy();
    const other = within(screen.getByTestId(`calc-option-${OPTION}`));
    expect(other.getByText('Another calculation')).toBeTruthy();
    expect(other.queryByText('In use')).toBeNull();
    expect(screen.getByTestId(`calc-option-${OPTION}`).props.accessibilityState).toMatchObject({ selected: true });
    expect(previewCalculation).toHaveBeenCalledWith('readiness', OPTION);
  });

  it('shows the average difference, band changes and largest change, for 30 or 90 days', async () => {
    await render(view({ calculation: ready() }));
    const stats = within(screen.getByTestId('calc-stats'));
    for (const text of ['On average', '3 points higher', 'than now, on average', 'In a different band', '4 of 30 days', '3 days Medium → High · 1 day Low → Medium', 'Biggest single-day change', '30 → 42', 'Wed 11 Nov · 12 points'])
      expect(stats.getByText(text)).toBeTruthy();
    expect(screen.queryByText(/both calculations land in the same band/)).toBeNull();
    await fireEvent.press(screen.getByText('90 days'));
    expect(within(screen.getByTestId('calc-stats')).getByText('4 of 40 days')).toBeTruthy();
  });

  it('draws both calculations and the export, which can be hidden', async () => {
    await render(view({ calculation: ready() }));
    await layout('calc-chart');
    expect(screen.getByLabelText('Readiness per day with the current and the chosen calculation')).toBeTruthy();
    for (const id of ['calc-chart-inUse-0', 'calc-chart-option-0', 'calc-chart-reference-0', 'calc-chart-band-high']) expect(screen.getByTestId(id)).toBeTruthy();
    for (const text of ['27 Oct', '11 Nov', '25 Nov', 'Now: Standard', "Band maker's export", "Show the band maker's export", 'Imported 24 Nov']) expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    await fireEvent(screen.getByLabelText("Show the band maker's export"), 'valueChange', false);
    expect(screen.queryByTestId('calc-chart-reference-0')).toBeNull();
    expect(screen.queryByText("Band maker's export")).toBeNull();
  });

  it('leaves out the export switch when the preview has no export values', async () => {
    const points = readyPoints().map((p) => ({ ...p, reference: null }));
    await render(view({ calculation: ready(series(points)) }));
    expect(screen.queryByText("Show the band maker's export")).toBeNull();
  });

  it('shows the preview from the first night, with an honest label', async () => {
    const points = [{ inUse: 60, option: 66, reference: null }];
    await render(view({ calculation: ready(series(points)) }));
    await layout('calc-chart');
    expect(screen.getByTestId('calc-chart-dot-option-0')).toBeTruthy();
    const stats = within(screen.getByTestId('calc-stats'));
    for (const text of ['6 points higher', '0 of 1 day', 'Based on 1 night', 'The difference can still change as more nights come in.']) expect(stats.getByText(text)).toBeTruthy();
    expect(screen.queryByText(/Not enough nights/)).toBeNull();
    expect(screen.getByTestId('calc-use').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('lists the recent nights newest first, naming each calculation and the nights that have no value', async () => {
    const points = [
      { inUse: 58, option: null, reference: null },
      { inUse: 61, option: 64, reference: null },
      { inUse: 60, option: 66, reference: null },
    ];
    await render(view({ calculation: ready(series(points)) }));
    const rows = within(screen.getByTestId('calc-nights'));
    expect(rows.getByText('Recent nights')).toBeTruthy();
    expect(rows.getByText('Standard 60 · Another calculation 66')).toBeTruthy();
    expect(rows.getByText('Standard 61 · Another calculation 64')).toBeTruthy();
    expect(rows.getByText('Standard 58 · Another calculation: no value')).toBeTruthy();
    expect(rows.getAllByTestId(/^calc-night-/)).toHaveLength(3);
  });

  it('names the alternative on the HRV rows the way its option card does', async () => {
    const actual = jest.requireActual<typeof Calculations>('@openhoop/core/calculations');
    const saved = SLOTS.hrv;
    SLOTS.hrv = actual.SLOTS.hrv;
    mockParams.metric = 'hrv';
    const hrvOption = actual.SLOTS.hrv.candidates[0]?.algo ?? '';
    const points = [{ inUse: 34, option: 36, reference: null }];
    await render(view({ calculation: { status: 'ready', metric: 'hrv', preview: { metric: 'hrv', inUseAlgo: ALGO.hrv, optionAlgo: hrvOption, points: points.map((p) => ({ ...p, day: day(39) })) } } }));
    expect(within(screen.getByTestId(`calc-option-${hrvOption}`)).getByText('Stricter beat cleaning')).toBeTruthy();
    expect(within(screen.getByTestId('calc-nights')).getByText('Standard 34 ms · Stricter beat cleaning 36 ms')).toBeTruthy();
    SLOTS.hrv = saved;
  });

  it('drops the unsettled note from 7 nights and counts the nights', async () => {
    const points = Array.from({ length: 7 }, () => ({ inUse: 50, option: 54, reference: null }));
    await render(view({ calculation: ready(series(points)) }));
    const stats = within(screen.getByTestId('calc-stats'));
    expect(stats.getByText('Based on 7 nights')).toBeTruthy();
    expect(stats.queryByText(/can still change/)).toBeNull();
    expect(within(screen.getByTestId('calc-nights')).getAllByTestId(/^calc-night-/)).toHaveLength(7);
  });

  it('says why when no night has both calculations, and keeps Use this calculation', async () => {
    const points = [{ inUse: 60, option: null, reference: null }, { inUse: null, option: 66, reference: null }];
    await render(view({ calculation: ready(series(points)) }));
    for (const text of ['No night with both calculations yet', 'Both calculations need a night with a value, and none has one yet. The preview starts as soon as one does.', 'You can still switch now.'])
      expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByTestId('calc-stats')).toBeNull();
    expect(screen.getByTestId('calc-use').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('explains the wait when 3 nights do not differ for an alternative that needs 28', async () => {
    SLOTS.readiness = { ...WITH_ALTERNATIVE, candidates: [{ algo: OPTION, firstDiffers: { kind: 'after-nights', nights: 28 }, run: WITH_ALTERNATIVE.current.run }] };
    const points = Array.from({ length: 3 }, () => ({ inUse: 50, option: 50.2, reference: null }));
    await render(view({ calculation: ready(series(points)) }));
    expect(screen.getByText('These two only differ once you have more than 28 nights. You have 3.')).toBeTruthy();
    expect(screen.queryByText(/same band every day/)).toBeNull();
  });

  it('a band change on the first nights wins over the wait explanation', async () => {
    SLOTS.readiness = { ...WITH_ALTERNATIVE, candidates: [{ algo: OPTION, firstDiffers: { kind: 'after-nights', nights: 28 }, run: WITH_ALTERNATIVE.current.run }] };
    await render(view({ calculation: ready(series([{ inUse: 66.8, option: 67.2, reference: null }])) }));
    expect(screen.queryByTestId('calc-no-difference')).toBeNull();
    expect(within(screen.getByTestId('calc-stats')).getByText('1 of 1 day')).toBeTruthy();
  });

  it('lists nights at 360 dp and font scale 1.3 without fixed widths', async () => {
    Object.assign(mockWindow, { width: 360, fontScale: 1.3 });
    const points = Array.from({ length: 3 }, () => ({ inUse: 50, option: 54, reference: null }));
    await render(view({ calculation: ready(series(points)) }));
    const row = screen.getAllByTestId(/^calc-night-/)[0];
    expect(row).toBeDefined();
    expect(JSON.stringify(StyleSheet.flatten(row?.props.style))).not.toMatch(/"width"/);
  });

  it('says there is no visible difference only when no day changes band', async () => {
    const flat = Array.from({ length: 20 }, () => ({ inUse: 50, option: 50.3, reference: null }));
    await render(view({ calculation: ready(series(flat)) }));
    expect(screen.getByText('On your nights, both calculations land in the same band every day. Switching changes little for you.')).toBeTruthy();
    const stats = within(screen.getByTestId('calc-stats'));
    for (const text of ['About the same', 'Less than 1 point apart on average', '0 of 20 days', 'Every day stays in the same band']) expect(stats.getByText(text)).toBeTruthy();
  });

  it('a small change across a band edge is not called no visible difference', async () => {
    const edge = Array.from({ length: 20 }, (_, i) => (i === 7 ? { inUse: 66.8, option: 67.2, reference: null } : { inUse: 50, option: 50.3, reference: null }));
    await render(view({ calculation: ready(series(edge)) }));
    expect(screen.queryByText(/both calculations land in the same band/)).toBeNull();
    const stats = within(screen.getByTestId('calc-stats'));
    expect(stats.getByText('1 of 20 days')).toBeTruthy();
    expect(stats.getByText('1 day Medium → High')).toBeTruthy();
  });

  it('shows recalculating with its progress and keeps the last preview dimmed', async () => {
    const { rerender } = await render(view({ calculation: ready() }));
    const progress: SyncProgressView = { phase: 'compute', chunks: 0, percent: null, daysDone: 133, daysTotal: 214 };
    await rerender(view({ calculation: { status: 'recalculating', metric: 'readiness', preview: null }, syncProgress: progress }));
    const card = within(screen.getByTestId('calc-recalc'));
    expect(card.getByText('Recalculating 214 days')).toBeTruthy();
    expect(card.getByText('You can keep using the app. Readiness shows your current values until this finishes.')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId('calc-recalc-bar').props.style)).toMatchObject({ width: '62%' });
    expect(StyleSheet.flatten(screen.getByTestId('calc-chart').props.style)).toMatchObject({ opacity: 0.35 });
    expect(screen.getByTestId('calc-stats')).toBeTruthy();
    expect(screen.queryByTestId('calc-use')).toBeNull();
  });

  it('waits while another value recalculates and previews once it ends', async () => {
    const { rerender } = await render(view({ calculation: { status: 'recalculating', metric: 'hrv', preview: null } }));
    expect(previewCalculation).not.toHaveBeenCalled();
    await rerender(view({ calculation: { status: 'idle', metric: null, preview: null } }));
    expect(previewCalculation).toHaveBeenCalledWith('readiness', OPTION);
  });

  it('shows the work in progress and a failed preview with a retry', async () => {
    const { rerender } = await render(view({ calculation: { status: 'previewing', metric: 'readiness', preview: null } }));
    expect(screen.getByText('Working out the preview from your nights…')).toBeTruthy();
    await rerender(view({ calculation: { status: 'failed', metric: 'readiness', preview: null } }));
    expect(screen.getByText('The preview could not be worked out just now.')).toBeTruthy();
    previewCalculation.mockClear();
    await fireEvent.press(screen.getByText('Try again'));
    expect(previewCalculation).toHaveBeenCalledWith('readiness', OPTION);
  });

  it('confirms before switching and then says the history was recalculated', async () => {
    const { rerender } = await render(view({ calculation: ready() }));
    expect(screen.getByText('Recalculates your history. You can switch back at any time.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('calc-use'));
    const sheet = within(screen.getByTestId('calc-confirm'));
    expect(sheet.getByText('Use Another calculation for Readiness?')).toBeTruthy();
    expect(sheet.getByText(`OpenHoop recalculates Readiness for all ${DAYS} days. Anything built on it, like the Week review goals, updates too.`)).toBeTruthy();
    expect(sheet.getByText('Your readings are kept, so you can switch back here at any time.')).toBeTruthy();
    expect(setAlgoChoice).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(sheet.getByTestId('calc-confirm-use'));
    });
    expect(setAlgoChoice).toHaveBeenCalledWith('readiness', OPTION);
    expect(screen.queryByTestId('calc-confirm')).toBeNull();
    await rerender(view({ algoChoices: { readiness: OPTION }, calculation: { status: 'idle', metric: null, preview: null } }));
    expect(screen.getByText('Now using Another calculation')).toBeTruthy();
    expect(screen.getByText(`All ${DAYS} days were recalculated. Switch back here whenever you like.`)).toBeTruthy();
  });

  it('says the history was recalculated only once the switch has finished', async () => {
    let finish = (_ok: boolean): void => undefined;
    setAlgoChoice.mockImplementationOnce(() => new Promise<boolean>((resolve) => (finish = resolve)));
    const { rerender } = await render(view({ calculation: ready() }));
    await fireEvent.press(screen.getByTestId('calc-use'));
    await act(async () => {
      fireEvent.press(screen.getByTestId('calc-confirm-use'));
    });
    await rerender(view({ algoChoices: { readiness: OPTION }, calculation: { status: 'idle', metric: null, preview: null } }));
    expect(screen.queryByTestId('calc-done')).toBeNull();
    await act(async () => {
      finish(true);
    });
    expect(screen.getByText('Now using Another calculation')).toBeTruthy();
  });

  it('done follows the result of the switch, not the calculation in use', async () => {
    setAlgoChoice.mockResolvedValueOnce(false);
    const { rerender } = await render(view({ calculation: ready() }));
    await fireEvent.press(screen.getByTestId('calc-use'));
    await act(async () => {
      fireEvent.press(screen.getByTestId('calc-confirm-use'));
    });
    await rerender(view({ algoChoices: { readiness: OPTION }, calculation: { status: 'idle', metric: null, preview: null } }));
    expect(screen.queryByTestId('calc-done')).toBeNull();
  });

  it('a switch that did not finish shows no success and offers a retry', async () => {
    setAlgoChoice.mockResolvedValueOnce(false);
    const { rerender } = await render(view({ calculation: ready() }));
    await fireEvent.press(screen.getByTestId('calc-use'));
    await act(async () => {
      fireEvent.press(screen.getByTestId('calc-confirm-use'));
    });
    await rerender(view({ calculation: ready(), calculationFailure: { metric: 'readiness', algo: OPTION } }));
    expect(screen.queryByTestId('calc-done')).toBeNull();
    const card = within(screen.getByTestId('calc-switch-failed'));
    expect(card.getByText('Recalculating did not finish')).toBeTruthy();
    expect(card.getByText('Readiness still uses Standard. Try again, or keep it as it is.')).toBeTruthy();
    setAlgoChoice.mockClear();
    await act(async () => {
      fireEvent.press(card.getByText('Try again'));
    });
    expect(setAlgoChoice).toHaveBeenCalledWith('readiness', OPTION);
  });

  it('a failed switch of another value is not shown here', async () => {
    await render(view({ calculation: ready(), calculationFailure: { metric: 'hrv', algo: 'hrv.test@9' } }));
    expect(screen.queryByTestId('calc-switch-failed')).toBeNull();
  });

  it('cancel closes the confirmation without switching', async () => {
    await render(view({ calculation: ready() }));
    await fireEvent.press(screen.getByTestId('calc-use'));
    await fireEvent.press(within(screen.getByTestId('calc-confirm')).getByText('Cancel'));
    expect(screen.queryByTestId('calc-confirm')).toBeNull();
    expect(setAlgoChoice).not.toHaveBeenCalled();
  });

  it('offers switching back to Standard', async () => {
    const back = series(readyPoints(), ALGO.readiness, OPTION);
    await render(view({ algoChoices: { readiness: OPTION }, calculation: ready(back) }));
    expect(screen.getByText('Now using: Another calculation')).toBeTruthy();
    expect(previewCalculation).toHaveBeenCalledWith('readiness', ALGO.readiness);
    await fireEvent.press(screen.getByTestId('calc-use'));
    expect(within(screen.getByTestId('calc-confirm')).getByText('Use Standard for Readiness?')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByTestId('calc-confirm-use'));
    });
    expect(setAlgoChoice).toHaveBeenCalledWith('readiness', ALGO.readiness);
  });

  it('the calculation in use cannot be chosen again', async () => {
    const same = series(readyPoints().map((p) => ({ ...p, option: p.inUse })), ALGO.readiness);
    await render(view({ calculation: ready(same) }));
    await fireEvent.press(screen.getByTestId(`calc-option-${ALGO.readiness}`));
    expect(previewCalculation).toHaveBeenLastCalledWith('readiness', ALGO.readiness);
    expect(screen.getByText('This is the calculation you use now. Pick another one above to see how your Readiness would change.')).toBeTruthy();
    expect(screen.queryByTestId('calc-stats')).toBeNull();
    expect(screen.getByTestId('calc-use').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('a value without an alternative says so', async () => {
    SLOTS.readiness = WITHOUT_ALTERNATIVE;
    await render(view({ calculation: ready(series(readyPoints(), ALGO.readiness)) }));
    expect(screen.getByText('OpenHoop has no other calculation for Readiness yet.')).toBeTruthy();
  });

  it('an unknown metric says there is nothing to choose', async () => {
    mockParams.metric = 'spo2';
    await render(view());
    expect(screen.getByText('This value has no calculation to choose.')).toBeTruthy();
    expect(previewCalculation).not.toHaveBeenCalled();
  });

  it('is written in Dutch too', async () => {
    await render(view({ calculation: ready() }, 'nl'));
    for (const text of ['Kies hoe Paraatheid wordt berekend', 'Nu in gebruik: Standaard', 'Deze berekening gebruiken', '3 punten hoger', '4 van 30 dagen', '3 dagen Gemiddeld → Hoog · 1 dag Laag → Gemiddeld'])
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
  });

  it('holds at 360 dp with font scale 1.3', async () => {
    await render(view({ calculation: ready() }));
    expect(StyleSheet.flatten(screen.getByTestId('calc-range').props.style)).toMatchObject({ flexDirection: 'row' });
    Object.assign(mockWindow, { width: 360, height: 780, fontScale: 1.3 });
    await render(view({ calculation: ready() }));
    expect(StyleSheet.flatten(screen.getByTestId('calc-range').props.style)).toMatchObject({ flexDirection: 'column' });
    expect(StyleSheet.flatten(screen.getByTestId(`calc-option-${ALGO.readiness}-head`).props.style)).toMatchObject({ flexWrap: 'wrap' });
  });
});

function Open({ target }: { target: ExplainTarget }) {
  const explain = useExplain();
  return <Pressable testID="open" onPress={() => explain.about(target)} />;
}

describe('where the choice is offered', () => {
  it('the explain sheet links to the choice only for metrics with alternatives', async () => {
    await render(withAppData(<Open target={{ term: 'readiness', index: 0, shown: null }} />));
    await fireEvent.press(screen.getByTestId('open'));
    const card = within(screen.getByTestId('about-calculation'));
    for (const text of ['Calculation', 'In use', 'Standard', 'Based on: Manresa-Rocamora 2021; Granero-Gallegos 2020']) expect(card.getByText(text)).toBeTruthy();
    expect(within(screen.getByTestId('about-level')).queryByText(/^Based on/)).toBeNull();
    await fireEvent.press(card.getByText('Change calculation →'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/settings/calculation', params: { metric: 'readiness' } });
  });

  it('the explain sheet of a value without an alternative has no calculation card', async () => {
    await render(withAppData(<Open target={{ term: 'hrv', index: 0, shown: null }} />));
    await fireEvent.press(screen.getByTestId('open'));
    expect(screen.queryByTestId('about-calculation')).toBeNull();
  });

  it('Accuracy lists the calculations that can be changed', async () => {
    await render(withAppData(<AccuracyScreen />));
    const list = within(screen.getByTestId('accuracy-calculations'));
    expect(list.getByText('Calculations')).toBeTruthy();
    expect(list.getByText('Change per metric')).toBeTruthy();
    expect(list.getByText('Standard · 2 calculations to choose from')).toBeTruthy();
    await fireEvent.press(list.getByTestId('accuracy-calculation-readiness'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/settings/calculation', params: { metric: 'readiness' } });
  });

  it('Accuracy leaves the list out while no value has an alternative', async () => {
    SLOTS.readiness = WITHOUT_ALTERNATIVE;
    await render(withAppData(<AccuracyScreen />));
    expect(screen.queryByTestId('accuracy-calculations')).toBeNull();
  });
});

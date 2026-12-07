import type { DayRecord } from '@openhoop/core';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { NO_FEELING_LOGS } from '@/data/feelingFirst';
import { createFixtureDays } from '@/data/fixtureSource';
import { aimAt } from '@/data/loadDerived';
import { formatNumber } from '@/lib/format';

import { FIXTURE_NOW, withAppData } from './support/appData';
import { treeText } from './support/loadScale';

let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import LoadTargetScreen from '@/app/training/target';

const days = createFixtureDays(FIXTURE_NOW);

function latestNoon(): number {
  return (days[days.length - 1]?.start ?? 0) + 12 * 3600;
}

function withCounted(maxHr: number, dose: number | null, valid: number | undefined): DayRecord[] {
  const last = days[days.length - 1];
  if (last === undefined) throw new Error('fixture');
  return [
    ...days.slice(0, -1),
    {
      ...last,
      loadMaxHr: { value: maxHr, reason: null, coverage: null, algo: 'maxhr.profile@1' },
      loadDose: { value: dose, reason: dose === null ? 'low-coverage' : null, coverage: 1, algo: last.load.algo },
      loadValidMinutes: valid,
    },
  ];
}

beforeEach(() => {
  mockParams = {};
});

describe('Load target, how today was counted', () => {
  it('shows the max heart rate used, the load dose and the valid minutes', async () => {
    await render(withAppData(<LoadTargetScreen />, 'en', { days: withCounted(188, 1234.6, 1312) }, latestNoon()));
    expect(screen.getByTestId('target-counted')).toHaveTextContent(/How today was counted/);
    expect(screen.getByTestId('counted-max-hr-value')).toHaveTextContent('188 bpm');
    expect(screen.getByTestId('counted-dose-value')).toHaveTextContent(formatNumber(1234.6, 0, 'en'));
    expect(screen.getByTestId('counted-valid-value')).toHaveTextContent(`${formatNumber(1312, 0, 'en')} min`);
    expect(screen.getByTestId('counted-valid')).toHaveTextContent(/at least 600/);
  });

  it('says what is not counted yet instead of a blank', async () => {
    await render(withAppData(<LoadTargetScreen />, 'nl', { days: withCounted(190, null, undefined) }, latestNoon()));
    expect(screen.getByTestId('counted-dose-value')).toHaveTextContent('Nog niet geteld');
    expect(screen.getByTestId('counted-valid-value')).toHaveTextContent('Nog niet geteld');
    expect(screen.getByTestId('counted-max-hr-value')).toHaveTextContent('190 bpm');
  });

  it('explains each input in place', async () => {
    await render(withAppData(<LoadTargetScreen />, 'en', { days: withCounted(188, 1000, 900) }));
    await fireEvent.press(screen.getByTestId('counted-dose-name'));
    expect(screen.getByText(/The sum over the day is the load dose/)).toBeTruthy();
  });

  it('fills the valid-minute threshold into its explanation', async () => {
    await render(withAppData(<LoadTargetScreen />, 'nl', { days: withCounted(188, 1000, 900) }));
    await fireEvent.press(screen.getByTestId('counted-valid-name'));
    expect(screen.getByText(/minder dan 600 geldige minuten/)).toBeTruthy();
    expect(screen.queryByText(/\{min\}/)).toBeNull();
  });

  it('renders with one day and with no days', async () => {
    const one = withCounted(188, 1000, 900).slice(-1);
    const view = await render(withAppData(<LoadTargetScreen />, 'en', { days: one }));
    expect(screen.getByTestId('target-counted')).toBeTruthy();
    await view.rerender(withAppData(<LoadTargetScreen />, 'en', { days: [] }));
    expect(screen.queryByTestId('target-counted')).toBeNull();
    expect(screen.getByText('No data yet')).toBeTruthy();
  });
});

describe('Load target on a past day', () => {
  it('follows the viewed day and leaves out the buzz and time-to-target', async () => {
    const list = days.map((d, i) => (i === days.length - 3 ? { ...d, loadMaxHr: { value: 177, reason: null, coverage: null, algo: 'maxhr.profile@1' }, loadValidMinutes: 1001 } : d));
    const past = list[list.length - 3];
    if (past === undefined) throw new Error('fixture');
    mockParams = { day: past.day };
    await render(withAppData(<LoadTargetScreen />, 'en', { days: list }));
    expect(screen.getByTestId('counted-max-hr-value')).toHaveTextContent('177 bpm');
    expect(screen.getByTestId('counted-valid-value')).toHaveTextContent('1001 min');
    expect(screen.getByTestId('target-counted')).toHaveTextContent(/How this day was counted/);
    expect(screen.queryByTestId('buzz-target')).toBeNull();
    expect(screen.queryByTestId('target-live')).toBeNull();
    expect(screen.queryByTestId('target-basis')).toBeNull();
    expect(screen.getByTestId('range-bar')).toBeTruthy();
  });

  it('keeps the buzz and the live card for the latest day', async () => {
    await render(withAppData(<LoadTargetScreen />, 'en', { days: withCounted(188, 1000, 900) }, latestNoon()));
    expect(screen.getByTestId('target-live')).toBeTruthy();
    expect(screen.getByTestId('target-counted')).toHaveTextContent(/How today was counted/);
  });

  it('names the progress card by its term', async () => {
    await render(withAppData(<LoadTargetScreen />, 'en', { days: withCounted(188, 1000, 900) }));
    expect(screen.getByTestId('target-progress-name')).toHaveTextContent('Load target');
    expect(screen.getByTestId('target-progress')).toHaveTextContent(/Progress to target/);
  });
});

describe('Load target words a past day as that day', () => {
  const pastIndex = days.length - 4;
  function pastWith(load: number | null): DayRecord[] {
    return days.map((d, i) => (i === pastIndex ? { ...d, load: { ...d.load, value: load, reason: load === null ? 'no-data' : null }, loadSoFar: null } : d));
  }
  function aim(): { low: number; high: number } {
    const range = aimAt(days, pastIndex, NO_FEELING_LOGS);
    if (range === null) throw new Error('fixture has no aim');
    return range;
  }
  const pastDay = days[pastIndex]?.day ?? '';
  const noonOfLatest = (days[days.length - 1]?.start ?? 0) + 12 * 3600;

  beforeEach(() => {
    mockParams = { day: pastDay };
  });

  it('says the day went past, reached or ended below its target, never today', async () => {
    const { low, high } = aim();
    const view = await render(withAppData(<LoadTargetScreen />, 'en', { days: pastWith(high + 1) }, noonOfLatest));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent(/^This day went past the top of its target of \d+ to \d+\.$/);
    await view.rerender(withAppData(<LoadTargetScreen />, 'en', { days: pastWith((low + high) / 2) }, noonOfLatest));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent(/^This day reached its target of \d+ to \d+\./);
    await view.rerender(withAppData(<LoadTargetScreen />, 'en', { days: pastWith(Math.max(0, low - 2)) }, noonOfLatest));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent(/^This day ended below its target of \d+–\d+\.$/);
    expect(screen.queryByTestId('target-basis')).toBeNull();
    await view.rerender(withAppData(<LoadTargetScreen />, 'en', { days: pastWith(null) }, noonOfLatest));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent('There is no load for this day.');
    expect(screen.getByTestId('target-estimate')).not.toHaveTextContent(/sync/i);
    expect(screen.getByTestId('target-progress')).not.toHaveTextContent(/\byet\b/i);
    expect(screen.getByTestId('target-counted')).not.toHaveTextContent(/\byet\b/i);
    expect(screen.getByTestId('target-pill')).not.toHaveTextContent(/\byet\b/i);
  });

  it('drops the distance to go from the pill', async () => {
    const { low } = aim();
    await render(withAppData(<LoadTargetScreen />, 'en', { days: pastWith(Math.max(0, low - 2)) }, noonOfLatest));
    expect(screen.getByTestId('target-pill-text')).toHaveTextContent(/^Target \d+–\d+$/);
  });

  it('describes readiness and the range for that day', async () => {
    const { high } = aim();
    await render(withAppData(<LoadTargetScreen />, 'en', { days: pastWith(high + 1) }, noonOfLatest));
    expect(screen.getByText('Based on readiness on this day')).toBeTruthy();
    expect(screen.getByTestId('target-advice')).toHaveTextContent(/^(Readiness on this day was \d+%\.|There was no readiness for this day\.)$/);
    expect(screen.getByTestId('target-today')).toHaveTextContent(/^Target on this day: \d+–\d+$/);
    expect(treeText(screen.toJSON())).not.toMatch(/today/i);
  });

  it('says the same in Dutch', async () => {
    const { low, high } = aim();
    const view = await render(withAppData(<LoadTargetScreen />, 'nl', { days: pastWith(high + 1) }, noonOfLatest));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent(/^Deze dag ging over de bovengrens van het doel van \d+ tot \d+\.$/);
    expect(screen.getByTestId('target-today')).toHaveTextContent(/^Doel op deze dag: \d+–\d+$/);
    await view.rerender(withAppData(<LoadTargetScreen />, 'nl', { days: pastWith(Math.max(0, low - 2)) }, noonOfLatest));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent(/^Deze dag eindigde onder het doel van \d+–\d+\.$/);
    await view.rerender(withAppData(<LoadTargetScreen />, 'nl', { days: pastWith(null) }, noonOfLatest));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent('Er is geen belasting voor deze dag.');
    expect(treeText(screen.toJSON())).not.toMatch(/vandaag/i);
  });
});

describe('Load target after midnight, before the next sync', () => {
  const latestIndex = days.length - 1;
  const range = aimAt(days, latestIndex, NO_FEELING_LOGS);
  if (range === null) throw new Error('fixture has no aim');
  const nextNoon = (days[latestIndex]?.start ?? 0) + 36 * 3600;

  function latestWith(load: number | null, soFar: boolean): DayRecord[] {
    const last = days[latestIndex];
    if (last === undefined) throw new Error('fixture');
    const missing = { ...last.load, value: null, reason: 'low-coverage' as const };
    if (load === null) return [...days.slice(0, -1), { ...last, load: missing, loadSoFar: null }];
    return soFar
      ? [...days.slice(0, -1), { ...last, load: missing, loadSoFar: load }]
      : [...days.slice(0, -1), { ...last, load: { ...last.load, value: load, reason: null }, loadSoFar: null }];
  }

  const below = Math.max(0.5, range.low - 2);

  it.each([
    ['en', /^So far this day is below its target of \d+–\d+\. Sync your band to include the rest\.$/],
    ['nl', /^Tot nu toe blijft deze dag onder het doel van \d+–\d+\. Synchroniseer je band om de rest mee te tellen\.$/],
  ] as const)('says the day is not complete (%s)', async (language, text) => {
    await render(withAppData(<LoadTargetScreen />, language, { days: latestWith(below, true) }, nextNoon));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent(text);
    expect(screen.getByTestId('target-pill-text')).toHaveTextContent(/^\S+ \d+–\d+$/);
  });

  it.each([
    ['en', 'No load is recorded for this day yet. Sync your band to add what it recorded since your last sync.'],
    ['nl', 'Voor deze dag is nog geen belasting vastgelegd. Synchroniseer je band om toe te voegen wat hij sinds je laatste synchronisatie vastlegde.'],
  ] as const)('says no load is recorded yet (%s)', async (language, text) => {
    await render(withAppData(<LoadTargetScreen />, language, { days: latestWith(null, false) }, nextNoon));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent(text);
  });

  it('keeps the closed wording once the day is complete', async () => {
    await render(withAppData(<LoadTargetScreen />, 'en', { days: latestWith(below, false) }, nextNoon));
    expect(screen.getByTestId('target-estimate')).toHaveTextContent(/^This day ended below its target/);
  });
});

import type { DayRecord } from '@openhoop/core';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createFixtureDays } from '@/data/fixtureSource';
import { formatNumber } from '@/lib/format';

import { FIXTURE_NOW, withAppData } from './support/appData';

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
    await render(withAppData(<LoadTargetScreen />, 'en', { days: withCounted(188, 1234.6, 1312) }));
    expect(screen.getByTestId('target-counted')).toHaveTextContent(/How today was counted/);
    expect(screen.getByTestId('counted-max-hr-value')).toHaveTextContent('188 bpm');
    expect(screen.getByTestId('counted-dose-value')).toHaveTextContent(formatNumber(1234.6, 0, 'en'));
    expect(screen.getByTestId('counted-valid-value')).toHaveTextContent(`${formatNumber(1312, 0, 'en')} min`);
    expect(screen.getByTestId('counted-valid')).toHaveTextContent(/at least 600/);
  });

  it('says what is not counted yet instead of a blank', async () => {
    await render(withAppData(<LoadTargetScreen />, 'nl', { days: withCounted(190, null, undefined) }));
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
    await render(withAppData(<LoadTargetScreen />, 'en', { days: withCounted(188, 1000, 900) }));
    expect(screen.getByTestId('target-live')).toBeTruthy();
    expect(screen.getByTestId('target-counted')).toHaveTextContent(/How today was counted/);
  });

  it('names the progress card by its term', async () => {
    await render(withAppData(<LoadTargetScreen />, 'en', { days: withCounted(188, 1000, 900) }));
    expect(screen.getByTestId('target-progress-name')).toHaveTextContent('Load target');
    expect(screen.getByTestId('target-progress')).toHaveTextContent(/Progress to target/);
  });
});

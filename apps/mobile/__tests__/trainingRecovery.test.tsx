import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import { withAppData } from './support/appData';
import { event, trainingDays } from './support/trainingDays';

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

import RecoveryScreen from '@/app/training/recovery';

function withReadings(count: number) {
  return trainingDays(Array.from({ length: count }, (_, i) => ({ dose: 200, events: [event(0, 172, 20 + i, 40 + i)] }))).map((d) => ({
    ...d,
    hrRecovery: { algo: 'hrr.post-effort@1', events: (d.hrRecovery?.events ?? []).map((e) => ({ ...e, stopT: d.start + 3_600 })) },
  }));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
});

describe('Training › Heart-rate recovery', () => {
  it('shows the recovery card and the best reading of each day, newest first', async () => {
    const list = withReadings(4);
    await render(withAppData(<RecoveryScreen />, 'en', { days: list }));
    expect(screen.getByTestId('card-hr-recovery')).toBeTruthy();
    expect(screen.getByText('Best reading per day')).toBeTruthy();
    const rows = within(screen.getByTestId('hrr-history'));
    const newest = list[list.length - 1];
    const oldest = list[0];
    if (newest === undefined || oldest === undefined) throw new Error('fixture');
    expect(rows.getByTestId(`hrr-history-${newest.day}`)).toHaveTextContent(/−23 after 1 min · −43 after 2 min/);
    expect(rows.getByTestId(`hrr-history-${oldest.day}`)).toHaveTextContent(/from 172 bpm/);
    await fireEvent.press(rows.getByTestId(`hrr-history-${oldest.day}`));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/training', params: { day: oldest.day, range: 'day' } });
  });

  it('counts readings up to the day picked with ?day=', async () => {
    const list = withReadings(4);
    const second = list[1];
    if (second === undefined) throw new Error('fixture');
    mockParams = { day: second.day };
    await render(withAppData(<RecoveryScreen />, 'en', { days: list }));
    expect(screen.queryByTestId(`hrr-history-${list[3]?.day}`)).toBeNull();
    expect(screen.getByTestId(`hrr-history-${second.day}`)).toBeTruthy();
  });

  it('says there is no reading yet with one day and with no days', async () => {
    const view = await render(withAppData(<RecoveryScreen />, 'en', { days: trainingDays([{ dose: 200 }]) }));
    expect(screen.getByTestId('hrr-history-none')).toBeTruthy();
    expect(within(screen.getByTestId('card-hr-recovery')).getByText('No reading yet')).toBeTruthy();
    await view.rerender(withAppData(<RecoveryScreen />, 'en', { days: [] }));
    expect(screen.getByTestId('hrr-history-none')).toBeTruthy();
  });
});

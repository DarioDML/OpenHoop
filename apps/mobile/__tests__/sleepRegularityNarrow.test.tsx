import { render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { createFixtureDays } from '@/data/fixtureSource';

import { FIXTURE_NOW, withAppData } from './support/appData';
import { regularityDays } from './support/regularityDays';

const mockWindow = { width: 360, height: 780, scale: 3, fontScale: 1.3 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import SleepScreen from '@/app/(tabs)/sleep';
import SleepNeedScreen from '@/app/sleep/need';

function flat(style: unknown): ViewStyle & TextStyle {
  return StyleSheet.flatten<ViewStyle & TextStyle>(style as ViewStyle & TextStyle) ?? {};
}

const fixture = createFixtureDays(FIXTURE_NOW);
const last = fixture[fixture.length - 1];
if (last === undefined) throw new Error('no fixture day');
const days = [
  ...fixture.slice(0, -1),
  {
    ...last,
    sleep: {
      ...last.sleep,
      hrDip: { value: 18.2, reason: null, coverage: 1, algo: 'sleep.hr-dip@1' },
      bank: { value: 4_020, reason: null, coverage: 1, algo: 'sleep.bank@1' },
    },
  },
];

describe('heart-rate dip and sleep bank rows at 360 dp and 1.3x text', () => {
  it('rows hold at 360 dp with font scale 1.3', async () => {
    await render(withAppData(<SleepScreen />, 'nl', { days }));
    await waitFor(() => expect(screen.getByTestId('hr-stat-dip')).toHaveTextContent('18%'));
    expect(flat(screen.getByTestId('hr-stat-dip-value').parent?.props.style)).toMatchObject({ flex: 1, minWidth: 0 });
    expect(within(screen.getByTestId('hr-stat-dip-value')).getByTestId('hr-stat-dip')).toBeTruthy();
    await render(withAppData(<SleepNeedScreen />, 'nl', { days }));
    const bank = within(screen.getByTestId('row-sleep-bank')).getByText('1 u 7 min');
    expect(flat(bank.props.style)).toMatchObject({ flexShrink: 1, textAlign: 'right' });
    expect(screen.getByTestId('row-sleep-bank-name')).toHaveTextContent(/^Slaapbank$/);
    expect(within(screen.getByTestId('row-sleep-bank')).getByText('Laatste 14 nachten')).toBeTruthy();
    expect(flat(screen.getByTestId('row-sleep-bank-name').parent?.props.style)).toMatchObject({ flexGrow: 1, flexBasis: 0, minWidth: 96 });

    const early = [...days.slice(0, -1), { ...last, sleep: { ...last.sleep, bank: { value: null, reason: 'needs-history', coverage: null, algo: 'sleep.bank@1' } } }];
    await render(withAppData(<SleepNeedScreen />, 'nl', { days: early }));
    const why = within(screen.getByTestId('row-sleep-bank-why')).getByText('Nog niet ›');
    expect(flat(why.props.style)).toMatchObject({ textAlign: 'right' });
    expect(flat(screen.getByTestId('row-sleep-bank-why').props.style)).toMatchObject({ flexShrink: 1, maxWidth: '60%' });
    expect(flat(screen.getByTestId('row-sleep-bank-name').parent?.props.style)).toMatchObject({ flexGrow: 1, flexBasis: 0, minWidth: 96 });
  });
});

describe('sleep regularity card at 360 dp and 1.3x text', () => {
  it('holds at 360 dp with font scale 1.3', async () => {
    await render(withAppData(<SleepScreen />, 'nl', { days: regularityDays({ count: 4 }) }));
    expect(flat(screen.getByTestId('regularity-legend').props.style).flexWrap).toBe('wrap');
    const expected = within(screen.getByTestId('regularity-expected')).getByText(/^Verwacht op/);
    expect(flat(expected.parent?.props.style).flex).toBe(1);
    const row = screen.getByTestId('regularity-row-2026-11-19-none');
    expect(flat(row.props.style).flex).toBe(1);
    await render(withAppData(<SleepScreen />, 'nl', { days: regularityDays() }));
    expect(flat(screen.getByTestId('regularity-value').parent?.props.style).flexWrap).toBe('wrap');
    expect(screen.getByTestId('regularity-summary')).toHaveTextContent(/^Hoe gelijk je laatste 7 dagen waren/);
  });
});


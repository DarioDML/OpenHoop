import { render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { createFixtureDays } from '@/data/fixtureSource';

import { FIXTURE_NOW, withAppData } from './support/appData';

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

import LastNightScreen from '@/app/sleep/last-night';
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
    await render(withAppData(<LastNightScreen />, 'nl', { days }));
    const dip = within(screen.getByTestId('row-hr-dip')).getByText('18 %');
    expect(flat(dip.props.style)).toMatchObject({ flexShrink: 1, textAlign: 'right' });
    await render(withAppData(<SleepNeedScreen />, 'nl', { days }));
    const bank = within(screen.getByTestId('row-sleep-bank')).getByText('1 u 7 min');
    expect(flat(bank.props.style)).toMatchObject({ flexShrink: 1, textAlign: 'right' });
    expect(screen.getByTestId('row-sleep-bank-name')).toHaveTextContent('Slaapbank (14 nachten)');
  });
});

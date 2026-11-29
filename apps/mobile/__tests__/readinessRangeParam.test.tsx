import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import { withAppData } from './support/appData';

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

import ReadinessScreen from '@/app/readiness/index';

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
});

describe('Readiness ?range= landings', () => {
  it('applies the range, clears the param and applies the same range on a second landing', async () => {
    mockParams = { range: 'week' };
    const view = await render(withAppData(<ReadinessScreen />));
    expect(screen.getByTestId('readiness-range')).toBeTruthy();
    expect(router.setParams).toHaveBeenCalledWith({ range: undefined });

    mockParams = {};
    await view.rerender(withAppData(<ReadinessScreen />));
    await fireEvent.press(screen.getByTestId('range-day'));
    expect(screen.getByTestId('readiness-verdict')).toBeTruthy();
    expect(screen.queryByTestId('readiness-range')).toBeNull();

    mockParams = { range: 'week' };
    await view.rerender(withAppData(<ReadinessScreen />));
    expect(screen.getByTestId('readiness-range')).toBeTruthy();
  });
});

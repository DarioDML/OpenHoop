import { render } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { RangeKey, RangeWindow } from '@/data/viewRange';

import { withAppData } from './support/appData';

let mockParams: Record<string, string> = {};
const mockSeen: Array<{ range: RangeKey; window: RangeWindow }> = [];

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/ui/sleep/SleepRangeView', () => ({
  SleepRangeView: ({ range, window }: { range: RangeKey; window: RangeWindow }) => {
    mockSeen.push({ range, window });
    return null;
  },
}));

import SleepScreen from '@/app/(tabs)/sleep';

describe('Sleep landing on ?range=week', () => {
  it('gives the range view a week window from the first frame', async () => {
    mockParams = { range: 'week' };
    await render(withAppData(<SleepScreen />));
    expect(mockSeen.length).toBeGreaterThan(0);
    for (const seen of mockSeen) {
      expect(seen.range).toBe('week');
      expect(seen.window.days).toBe(7);
    }
  });
});

import { render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { createFixtureDays } from '@/data/fixtureSource';

import { FIXTURE_NOW, withAppData } from './support/appData';
import { event, trainingDays } from './support/trainingDays';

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

import LoadScreen from '@/app/(tabs)/training';
import EditProfileScreen from '@/app/you/edit';
import StepsScreen from '@/app/training/steps';
import RecoveryScreen from '@/app/training/recovery';

function flat(style: unknown): ViewStyle & TextStyle {
  return StyleSheet.flatten<ViewStyle & TextStyle>(style as ViewStyle & TextStyle) ?? {};
}

const fixture = createFixtureDays(FIXTURE_NOW);
const last = fixture[fixture.length - 1];
if (last === undefined) throw new Error('no fixture day');

describe('training trend rows at 360 dp and 1.3x text', () => {
  it('rows hold at 360 dp with font scale 1.3', async () => {
    const days = [...fixture.slice(0, -1), { ...last, cadence: { algo: 'cadence.minute@1', briskMin: 34, vigorousMin: 12, measuredMin: 960 } }];
    await render(withAppData(<StepsScreen />, 'nl', { days }));
    expect(flat(screen.getByTestId('steps-cadence-brisk').parent?.props.style).flexWrap).toBe('wrap');
    expect(flat(screen.getByTestId('steps-cadence-brisk').props.style)).toMatchObject({ flex: 1, minWidth: 96 });

    await render(withAppData(<EditProfileScreen />, 'nl', { observedMaxHr: { bpm: 187, activityId: 2, at: 1 } }));
    expect(flat(screen.getByTestId('profile-observed-max-value').props.style)).toMatchObject({ flexShrink: 1, textAlign: 'right' });
    expect(flat(screen.getByTestId('profile-observed-max-name').props.style).flexShrink).toBe(1);

    const start = last.start + 10 * 3_600;
    const possible = { start, end: start + 1_200, zoneSeconds: [0, 0, 1_200, 0, 0, 0], avgHr: 140, maxHr: 150, source: 'auto' as const, label: null, trigger: 'hr' as const, possible: true };
    await render(withAppData(<LoadScreen />, 'nl', { days: [...fixture.slice(0, -1), { ...last, workouts: [possible] }], activities: [] }));
    const confirm = within(screen.getByTestId(`entry-w:${start}`)).getByTestId(`entry-w:${start}-confirm`);
    expect(flat(confirm.parent?.props.style).flexWrap).toBe('wrap');
    expect(within(screen.getByTestId(`entry-w:${start}`)).getByText('Mogelijke training')).toBeTruthy();
  });
});

describe('training trend cards at 360 dp and 1.3x text', () => {
  it('both hold at 360 dp with font scale 1.3', async () => {
    const ready = trainingDays(Array.from({ length: 100 }, () => ({ dose: 300, trend: { reason: null, fatigue: 420, fitness: 300, state: 'building' as const } })));
    const withEvents = ready.map((d, i) => (i >= 90 ? { ...d, hrRecovery: { algo: 'hrr.post-effort@1', events: [event(d.start + 3_600, 172, 20 + i - 90, 40)] } } : d));
    await render(withAppData(<LoadScreen />, 'nl', { days: withEvents }));
    expect(flat(screen.getByTestId('load-trend-legend').props.style).flexWrap).toBe('wrap');
    expect(flat(screen.getByTestId('load-trend-short').parent?.props.style)).toMatchObject({ flexShrink: 1, minWidth: 0 });
    expect(flat(screen.getByTestId('load-trend-short').props.style).flexShrink).toBe(1);
    expect(flat(screen.getByTestId('hrr-summary-after1').parent?.props.style).flexWrap).toBe('wrap');
    expect(flat(screen.getByTestId('hrr-summary-after1').props.style)).toMatchObject({ flex: 1, minWidth: 0 });
    const calibrating = trainingDays(Array.from({ length: 16 }, (_, i) => ({ dose: 200, events: i === 15 ? [event(0, 172, 28, 41)] : [] })));
    await render(withAppData(<LoadScreen />, 'nl', { days: calibrating }));
    const expected = within(screen.getByTestId('load-trend-expected')).getByText(/^Vanaf /);
    expect(flat(expected.parent?.props.style).flex).toBe(1);
    await render(withAppData(<RecoveryScreen />, 'nl', { days: calibrating }));
    expect(flat(screen.getByTestId('hrr-progress').props.style).flexWrap).toBe('wrap');
  });
});

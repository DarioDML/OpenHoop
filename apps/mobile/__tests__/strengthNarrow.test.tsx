import type { StrengthSession, StrengthSet } from '@openhoop/core';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { FIXTURE_NOW, withAppData } from './support/appData';

const mockWindow = { width: 360, height: 780, scale: 3, fontScale: 1.3 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ id: '2' }),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import StrengthLiveScreen from '@/app/strength/live';
import StrengthSummaryScreen from '@/app/strength/summary';

const START = Math.floor(FIXTURE_NOW.getTime() / 1000) - 86_400;

const BENCH: StrengthSet = { id: 1, sessionId: 2, exerciseKey: 'lib:bench_press', exerciseName: 'Bench press', muscle: 'chest', reps: 8, weightKg: 60, rpe: null, doneAt: START + 600, source: 'manual', detected: null };

function rated(sessionRpe: number | null): StrengthSession {
  return { id: 2, templateId: null, name: 'Push', day: '2026-11-24', startedAt: START, endedAt: START + 3_120, sessionRpe, motionCursor: null, tombstones: [], exercises: [], sets: [BENCH] };
}

function style(id: string): ViewStyle & TextStyle {
  return StyleSheet.flatten<ViewStyle & TextStyle>(screen.getByTestId(id).props.style) ?? {};
}

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Strength live set types at 360 dp and 1.3x text', () => {
  it('wraps the set type choice and the logged set row', async () => {
    const running: StrengthSession = {
      id: 3,
      templateId: null,
      name: 'Push',
      day: '2026-11-25',
      startedAt: START,
      endedAt: null,
      sessionRpe: null, motionCursor: null, tombstones: [],
      exercises: [{ id: 11, sessionId: 3, position: 0, exerciseKey: 'lib:bench_press', exerciseName: 'Bench press', muscle: 'chest', sets: 3, reps: 8, weightKg: 60 }],
      sets: [{ ...BENCH, sessionId: 3, phase: 'warmup' }],
    };
    await render(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [running] } }));
    expect(screen.getByTestId('live-phase-lib:bench_press')).toHaveTextContent('1');
    expect(screen.getByTestId('live-set-phase-1')).toHaveTextContent('W');
    expect(screen.getByLabelText(/^Warm-up, .* Change type$/)).toBeTruthy();
  });
});

describe('Set edit sheet at 360 dp and 1.3x text', () => {
  it('wraps its rows', async () => {
    const running: StrengthSession = {
      id: 3,
      templateId: null,
      name: 'Push',
      day: '2026-11-25',
      startedAt: START,
      endedAt: null,
      sessionRpe: null, motionCursor: null, tombstones: [],
      exercises: [{ id: 11, sessionId: 3, position: 0, exerciseKey: 'lib:bench_press', exerciseName: 'Bench press', muscle: 'chest', sets: 3, reps: 8, weightKg: 60 }],
      sets: [{ ...BENCH, sessionId: 3, source: 'band', detected: { start: 0, end: 10 } }],
    };
    await render(withAppData(<StrengthLiveScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [running] } }));
    await fireEvent.press(screen.getByTestId('live-set-edit-1'));
    expect(style('set-edit-exercises').flexWrap).toBe('wrap');
    expect(style('set-edit-values').flexWrap).toBe('wrap');
    expect(style('set-edit-actions').flexWrap).toBe('wrap');
  });
});

describe('Strength summary at 360 dp and 1.3x text', () => {
  it('holds at 360 dp with font scale 1.3', async () => {
    await render(withAppData(<StrengthSummaryScreen />, 'en', { strength: { customExercises: [], templates: [], sessions: [rated(6)] } }));
    expect(style('summary-rpe-chips').flexWrap).toBe('wrap');
    expect(style('summary-rpe-ends').flexDirection).toBe('row');
    expect(style('summary-session-load-row').flexWrap).toBe('wrap');
    expect(screen.getByTestId('summary-session-load-value')).toHaveTextContent('312');
    expect(screen.getByTestId('summary-session-load-caption')).toHaveTextContent('6 × 52 min');
  });
});

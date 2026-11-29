import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { formatMinutes } from '@/data/dailyDerived';

import { withAppData } from './support/appData';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockPush = jest.fn();
const mockSetParams = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), setParams: (params: unknown) => mockSetParams(params), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import TonightScreen from '@/app/sleep/tonight';

function shown(section: 'planner' | 'alarm' | 'trip'): boolean {
  const panel = screen.queryByTestId(`tonight-panel-${section}`);
  if (panel === null) return false;
  const style: unknown = panel.props.style;
  return !(typeof style === 'object' && style !== null && 'display' in style && style.display === 'none');
}

beforeEach(() => {
  mockParams = {};
  mockPush.mockClear();
  mockSetParams.mockClear();
});

describe('Tonight', () => {
  it('opens on the planner and switches to the alarm and trip sections', async () => {
    await render(withAppData(<TonightScreen />));
    expect(screen.getByTestId('sleep-tonight')).toBeTruthy();
    expect(screen.getByTestId('sleep-planner')).toBeTruthy();
    expect(shown('planner')).toBe(true);
    expect(shown('alarm')).toBe(false);
    await fireEvent.press(screen.getByTestId('tonight-section-alarm'));
    expect(screen.getByTestId('sleep-alarm')).toBeTruthy();
    expect(shown('planner')).toBe(false);
    expect(shown('alarm')).toBe(true);
    await fireEvent.press(screen.getByTestId('tonight-section-trip'));
    expect(shown('trip')).toBe(true);
    expect(mockSetParams).toHaveBeenLastCalledWith({ section: 'trip', minutes: undefined });
  });

  it('lands on the alarm section with the time from an old /sleep/alarm?minutes= link', async () => {
    mockParams = { section: 'alarm', minutes: '405' };
    await render(withAppData(<TonightScreen />));
    expect(screen.getByTestId('sleep-alarm')).toBeTruthy();
    expect(screen.getByTestId('alarm-time')).toHaveTextContent(formatMinutes(405));
    expect(screen.getByTestId('alarm-from-planner')).toBeTruthy();
  });

  it('treats minutes alone as the alarm section', async () => {
    mockParams = { minutes: '405' };
    await render(withAppData(<TonightScreen />));
    expect(screen.getByTestId('alarm-time')).toHaveTextContent('06:45');
  });

  it('opens the trip section from ?section=trip', async () => {
    mockParams = { section: 'trip' };
    await render(withAppData(<TonightScreen />));
    expect(screen.getByTestId('sleep-jet-lag')).toBeTruthy();
  });

  it('sets the alarm from the planner without leaving the page', async () => {
    await render(withAppData(<TonightScreen />));
    await fireEvent.press(screen.getByTestId('planner-set-alarm'));
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByTestId('sleep-alarm')).toBeTruthy();
    expect(screen.getByTestId('alarm-from-planner')).toBeTruthy();
    expect(mockSetParams).toHaveBeenLastCalledWith({ section: 'alarm', minutes: expect.stringMatching(/^\d+$/) });
  });

  it('opens the alarm section from the planner alarm card', async () => {
    await render(withAppData(<TonightScreen />));
    await fireEvent.press(screen.getByTestId('planner-alarm'));
    expect(screen.getByTestId('sleep-alarm')).toBeTruthy();
    expect(screen.queryByTestId('alarm-from-planner')).toBeNull();
  });

  it('gives a reason instead of a blank planner with no days', async () => {
    await render(withAppData(<TonightScreen />, 'en', { days: [] }));
    expect(screen.getByTestId('planner-no-data')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tonight-section-alarm'));
    expect(screen.getByTestId('alarm-time')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tonight-section-trip'));
    expect(screen.getByTestId('sleep-jet-lag')).toBeTruthy();
  });

  it('labels the sections in Dutch', async () => {
    await render(withAppData(<TonightScreen />, 'nl'));
    expect(screen.getByTestId('tonight-section-planner')).toHaveTextContent('Planner');
    expect(screen.getByTestId('tonight-section-alarm')).toHaveTextContent('Wekker');
    expect(screen.getByTestId('tonight-section-trip')).toHaveTextContent('Reis');
  });

  it('keeps an unsaved alarm change when switching sections and back', async () => {
    await render(withAppData(<TonightScreen />));
    await fireEvent.press(screen.getByTestId('tonight-section-alarm'));
    const before = String(screen.getByTestId('alarm-time').props.children);
    await fireEvent.press(screen.getByTestId('alarm-later'));
    const changed = String(screen.getByTestId('alarm-time').props.children);
    expect(changed).not.toBe(before);
    await fireEvent.press(screen.getByTestId('tonight-section-trip'));
    await fireEvent.press(screen.getByTestId('tonight-section-alarm'));
    expect(String(screen.getByTestId('alarm-time').props.children)).toBe(changed);
  });
});

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode, useEffect } from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet } from 'react-native';

import WelcomeScreen from '@/app/onboarding/index';

import { withAppData } from './support/appData';

const mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (effect: () => void) => jest.requireActual<{ useEffect: typeof useEffect }>('react').useEffect(effect, [effect]),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));

const PAGES = [1, 2, 3, 4, 5];
const hidden = { includeHiddenElements: true };

type BackListener = Parameters<typeof BackHandler.addEventListener>[1];
let backListeners: Set<BackListener>;

function pressBack(): boolean {
  return [...backListeners].some((listener) => listener({ type: 'hardwareBackPress', timeStamp: 0 }) === true);
}

function shown(): number[] {
  return PAGES.filter((page) => screen.queryByTestId(`welcome-sheet-${page}`) !== null);
}

async function swipeTo(page: number): Promise<void> {
  const event = { nativeEvent: { contentOffset: { x: (page - 1) * mockWindow.width, y: 0 } } };
  await fireEvent(screen.getByTestId('welcome-pager'), 'scrollBeginDrag', event);
  await fireEvent(screen.getByTestId('welcome-pager'), 'momentumScrollEnd', event);
}

async function measureSheets(): Promise<void> {
  for (const page of PAGES) {
    for (const [part, height] of [['text', 112], ['actions', page === 5 ? 213 : 56]] as const) {
      await fireEvent(screen.getByTestId(`welcome-sheet-${page}-${part}`, hidden), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } });
    }
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  backListeners = new Set();
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, listener) => {
    backListeners.add(listener);
    return { remove: () => backListeners.delete(listener) };
  });
});

afterEach(() => jest.restoreAllMocks());

describe('Welcome screens (W1 to W5)', () => {
  it('has five pages and shows only the current one to a screen reader', async () => {
    await render(withAppData(<WelcomeScreen />));
    expect(PAGES.every((page) => screen.getByTestId(`welcome-page-${page}`, hidden))).toBe(true);
    expect(shown()).toEqual([1]);
    for (const page of PAGES) {
      const view = screen.getByTestId(`welcome-page-${page}`, hidden);
      expect(view.props.accessibilityElementsHidden).toBe(page !== 1);
      expect(view.props.importantForAccessibility).toBe(page === 1 ? 'auto' : 'no-hide-descendants');
    }
    expect(screen.getByTestId('welcome-dots').props.accessibilityLabel).toBe('Screen 1 of 5');
    expect(screen.queryByTestId('welcome-back')).toBeNull();
  });

  it('walks through the day with the button and back with the arrow', async () => {
    await render(withAppData(<WelcomeScreen />));
    const titles = ['You sleep.', 'You wake.', 'You move.', 'Your turn.'];
    expect(screen.getByTestId('welcome-next')).toHaveTextContent('Follow one day');
    for (const [i, title] of titles.entries()) {
      await fireEvent.press(screen.getByTestId('welcome-next'));
      expect(shown()).toEqual([i + 2]);
      expect(screen.getByRole('header', { name: title })).toBeTruthy();
      expect(screen.getByTestId('welcome-dots').props.accessibilityLabel).toBe(`Screen ${i + 2} of 5`);
    }
    expect(screen.queryByTestId('welcome-next')).toBeNull();
    expect(screen.queryByTestId('welcome-skip')).toBeNull();
    for (const page of [4, 3, 2, 1]) {
      await fireEvent.press(screen.getByTestId('welcome-back'));
      expect(shown()).toEqual([page]);
    }
    expect(screen.queryByTestId('welcome-back')).toBeNull();
  });

  it('follows a swipe', async () => {
    await render(withAppData(<WelcomeScreen />));
    await swipeTo(2);
    expect(shown()).toEqual([2]);
    await swipeTo(3);
    expect(shown()).toEqual([3]);
    await swipeTo(1);
    expect(shown()).toEqual([1]);
  });

  it('stays on its page when the screen gets another width', async () => {
    await render(withAppData(<WelcomeScreen />));
    await swipeTo(3);
    await fireEvent(screen.getByTestId('onboarding-welcome'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 800, height: 844 } } });
    await fireEvent.scroll(screen.getByTestId('welcome-pager'), { nativeEvent: { contentOffset: { x: 780, y: 0 } } });
    expect(shown()).toEqual([3]);
    await fireEvent.scroll(screen.getByTestId('welcome-pager'), { nativeEvent: { contentOffset: { x: 1600, y: 0 } } });
    await fireEvent.scroll(screen.getByTestId('welcome-pager'), { nativeEvent: { contentOffset: { x: 800, y: 0 } } });
    expect(shown()).toEqual([2]);
  });

  it('skips to the last page from every other page', async () => {
    for (const page of [1, 2, 3, 4]) {
      const view = await render(withAppData(<WelcomeScreen />));
      if (page > 1) await swipeTo(page);
      await fireEvent.press(screen.getByTestId('welcome-skip'));
      expect(shown()).toEqual([5]);
      await view.unmount();
    }
  });

  it('turns pages with the system back button and leaves from the first page', async () => {
    await render(withAppData(<WelcomeScreen />));
    expect(pressBack()).toBe(false);
    await swipeTo(3);
    await act(async () => expect(pressBack()).toBe(true));
    expect(shown()).toEqual([2]);
    await act(async () => expect(pressBack()).toBe(true));
    expect(shown()).toEqual([1]);
    expect(pressBack()).toBe(false);
    expect(router.back).not.toHaveBeenCalled();
  });

  it('keeps the three ways in on the last page', async () => {
    const updateSettings = jest.fn(async () => undefined);
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<WelcomeScreen />, 'en', { updateSettings, updateUserData }));
    await fireEvent.press(screen.getByTestId('welcome-skip'));
    expect(screen.getByTestId('welcome-start')).toHaveTextContent('Set up OpenHoop');
    await fireEvent.press(screen.getByTestId('welcome-start'));
    expect(router.push).toHaveBeenLastCalledWith('/onboarding/profile');
    await fireEvent.press(screen.getByTestId('welcome-have-data'));
    expect(router.push).toHaveBeenLastCalledWith('/you/data');
    await fireEvent.press(screen.getByTestId('welcome-demo'));
    await waitFor(() => expect(updateUserData).toHaveBeenCalledWith({ onboardingDone: true }));
    expect(updateSettings).toHaveBeenCalledWith({ dataSource: 'demo' });
  });

  it('does not start the demo with the second tap of a double tap on Continue', async () => {
    const updateSettings = jest.fn(async () => undefined);
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await render(withAppData(<WelcomeScreen />, 'en', { updateSettings }));
    await swipeTo(4);
    await fireEvent.press(screen.getByTestId('welcome-next'));
    now.mockReturnValue(1_000_300);
    await fireEvent.press(screen.getByTestId('welcome-demo'));
    expect(updateSettings).not.toHaveBeenCalled();
    now.mockReturnValue(1_002_000);
    await fireEvent.press(screen.getByTestId('welcome-demo'));
    expect(updateSettings).toHaveBeenCalledWith({ dataSource: 'demo' });
  });

  it('shows a notice on the last page only', async () => {
    const clearNotice = jest.fn();
    await render(withAppData(<WelcomeScreen />, 'en', { notice: { key: 'error.noBandPaired' }, clearNotice }));
    expect(screen.queryByTestId('notice-card')).toBeNull();
    await fireEvent.press(screen.getByTestId('welcome-skip'));
    expect(within(screen.getByTestId('welcome-sheet-5')).getByTestId('notice-card')).toBeTruthy();
    expect(screen.getAllByTestId('notice-card', hidden)).toHaveLength(1);
  });

  it.each([
    ['en', ['Example night: Sleep score 86%. Slept 7:24, Needed 7:52.', 'Example morning: Readiness 72%. HRV 58 ms, Resting 51 bpm.', 'Example day: Load 52 of 100. Target 45–62, Run 44 min.']],
    ['nl', ['Voorbeeldnacht: Slaapscore 86%. Geslapen 7:24, Nodig 7:52.', 'Voorbeeldochtend: Paraatheid 72%. HRV 58 ms, In rust 51 bpm.', 'Voorbeelddag: Belasting 52 van 100. Doel 45–62, Hardlopen 44 min.']],
  ] as const)('labels the art as an example in %s', async (language, labels) => {
    await render(withAppData(<WelcomeScreen />, language));
    for (const [i, label] of labels.entries()) {
      await swipeTo(i + 2);
      expect(screen.getByTestId(`welcome-art-${i + 2}`)).toBeTruthy();
      expect(screen.getByRole('image', { name: label })).toBeTruthy();
      expect(screen.getByText(label.split(':')[0] ?? '')).toBeTruthy();
    }
  });

  it('is in Dutch too', async () => {
    await render(withAppData(<WelcomeScreen />, 'nl'));
    expect(screen.getByRole('header', { name: 'Een dag om je pols, bewaard op je telefoon.' })).toBeTruthy();
    expect(screen.getByTestId('welcome-next')).toHaveTextContent('Volg één dag');
    expect(screen.getByTestId('welcome-skip')).toHaveTextContent('Sla over');
    await fireEvent.press(screen.getByTestId('welcome-skip'));
    expect(screen.getByTestId('welcome-dots').props.accessibilityLabel).toBe('Scherm 5 van 5');
    expect(screen.getByRole('header', { name: 'Jouw beurt.' })).toBeTruthy();
    expect(screen.getByTestId('welcome-start')).toHaveTextContent('OpenHoop instellen');
    expect(screen.getByTestId('welcome-have-data')).toHaveTextContent(/Ik heb al data/);
    expect(screen.getByTestId('welcome-demo')).toHaveTextContent(/Een demoband met verzonnen dagen/);
  });

  it('draws one line from page to page, once the sheets are measured', async () => {
    await render(withAppData(<WelcomeScreen />));
    expect(screen.queryByTestId('welcome-line-1', hidden)).toBeNull();
    await measureSheets();
    const ends = PAGES.map((page) => {
      const d: string = screen.getByTestId(`welcome-line-${page}`, hidden).props.d;
      const curves = d.split('C').slice(1).map((curve) => curve.split(' ').map(Number));
      const first = d.slice(1).split('C')[0]?.split(' ').map(Number) ?? [];
      const points = [first, ...curves.map((curve) => curve.slice(4))];
      return { start: points[page === 1 ? 0 : 1], end: points[points.length - (page === 5 ? 1 : 2)] };
    });
    ends.slice(1).forEach(({ start }, i) => {
      expect(start?.[0]).toBe(0);
      expect(ends[i]?.end?.[0]).toBe(390);
      expect(start?.[1]).toBe(ends[i]?.end?.[1]);
    });
  });

  it('makes every control at least 44 points tall', async () => {
    await render(withAppData(<WelcomeScreen />));
    await swipeTo(2);
    for (const id of ['welcome-back', 'welcome-skip']) {
      const style = StyleSheet.flatten(screen.getByTestId(id).props.style);
      expect(style.height).toBeGreaterThanOrEqual(44);
      expect(style.width ?? style.minWidth).toBeGreaterThanOrEqual(44);
    }
    expect(StyleSheet.flatten(screen.getByTestId('welcome-next').props.style).minHeight).toBeGreaterThanOrEqual(44);
  });

  it('moves the screen reader to the title of the new page', async () => {
    jest.useFakeTimers();
    try {
      jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
      const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
      await render(withAppData(<WelcomeScreen />));
      await act(async () => jest.advanceTimersByTimeAsync(1_000));
      expect(focus).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByTestId('welcome-next'));
      await act(async () => jest.advanceTimersByTimeAsync(1_000));
      expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
    } finally {
      jest.useRealTimers();
    }
  });
});

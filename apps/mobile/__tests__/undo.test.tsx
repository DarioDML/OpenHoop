import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet, Text, type ViewStyle } from 'react-native';

import type { UndoOffer } from '@/data/types';
import { UndoStack } from '@/data/undo';
import * as platform from '@/lib/platform';
import { HoldButton } from '@/ui/HoldButton';
import { Screen } from '@/ui/Screen';
import { UndoAnnouncer } from '@/ui/UndoBar';

import { withAppData } from './support/appData';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const soon = (): number => Date.now() + 4_000;

describe('the undo bar', () => {
  it('stands on any page, and above its footer', async () => {
    const undoRemoval = jest.fn(async () => undefined);
    await render(
      withAppData(
        <Screen footer={<Text>Footer</Text>}>
          <Text>Page</Text>
        </Screen>,
        'en',
        { undoOffer: { kind: 'strength_sets', until: soon() }, undoRemoval },
      ),
    );
    const bar = screen.getByTestId('undo-bar');
    expect(bar).toHaveTextContent(/Set deleted/);
    await fireEvent.press(within(bar).getByTestId('undo-bar-action'));
    expect(undoRemoval).toHaveBeenCalledTimes(1);
  });

  it('is gone when there is nothing to take back', async () => {
    await render(withAppData(<Screen testID="page" />, 'en'));
    expect(screen.queryByTestId('undo-bar')).toBeNull();
  });

  it.each([
    ['the workout', 9_000, 8_000, 'Activity deleted'],
    ['the note', 8_000, 9_000, 'Note deleted'],
  ])('offers %s when that went last', async (_name, activityMs, noteMs, message) => {
    const undoDelete = jest.fn(async () => undefined);
    const undoRemoval = jest.fn(async () => undefined);
    const now = Date.now();
    await render(withAppData(<Screen />, 'en', { pendingDelete: { id: 7, until: now + activityMs }, undoOffer: { kind: 'journal_notes', until: now + noteMs }, undoDelete, undoRemoval }));
    expect(screen.getByTestId('undo-bar')).toHaveTextContent(new RegExp(message));
    await fireEvent.press(screen.getByTestId('undo-bar-action'));
    expect(undoDelete).toHaveBeenCalledTimes(message === 'Activity deleted' ? 1 : 0);
    expect(undoRemoval).toHaveBeenCalledTimes(message === 'Activity deleted' ? 0 : 1);
  });
});

describe('the undo bar on a page', () => {
  afterEach(() => jest.restoreAllMocks());

  it('makes room for itself at the end of the page', async () => {
    await render(withAppData(<Screen />, 'en', { undoOffer: { kind: 'lab_results', until: soon() } }));
    const room = (): number => Number(StyleSheet.flatten<ViewStyle>(screen.getByTestId('screen-body').props.style)?.paddingBottom);
    const before = room();
    await fireEvent(screen.getByTestId('undo-float'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 60 } } });
    expect(room()).toBe(before + 60);
  });

  it('is said once on an iPhone, however many pages are open', async () => {
    jest.spyOn(platform, 'isIos').mockReturnValue(true);
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await render(
      withAppData(
        <>
          <UndoAnnouncer />
          <Screen />
          <Screen />
        </>,
        'en',
        { undoOffer: { kind: 'journal_notes', until: soon() } },
      ),
    );
    expect(say.mock.calls).toEqual([['Note deleted. For a moment you can undo this at the bottom of the screen.']]);
  });
});

describe('the undo stack', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('takes back the last deletion first and lets each one run out by itself', async () => {
    const offers: (UndoOffer['kind'] | null)[] = [];
    const undone: string[] = [];
    const stack = new UndoStack((offer) => offers.push(offer?.kind ?? null));
    const restore = (name: string) => async (): Promise<void> => {
      undone.push(name);
    };
    stack.offer('strength_sets', restore('set'), 8_000);
    jest.advanceTimersByTime(3_000);
    stack.offer('journal_notes', restore('note'), 8_000);
    await stack.undo();
    expect(undone).toEqual(['note']);
    expect(offers.at(-1)).toBe('strength_sets');
    jest.advanceTimersByTime(5_000);
    expect(offers.at(-1)).toBeNull();
    await stack.undo();
    expect(undone).toEqual(['note']);
  });

  it('forgets everything when the data itself is wiped', async () => {
    const restore = jest.fn(async () => undefined);
    const stack = new UndoStack(() => undefined);
    stack.offer('cycle_periods', restore, 8_000);
    stack.clear();
    await stack.undo();
    expect(restore).not.toHaveBeenCalled();
  });
});

describe('a button that wants to be held', () => {
  it('does nothing on a tap but say how it works', async () => {
    const onHold = jest.fn();
    await render(withAppData(<HoldButton label="Hold to end" hint="Press and hold to end." onHold={onHold} testID="hold" />));
    await fireEvent.press(screen.getByTestId('hold'));
    expect(onHold).not.toHaveBeenCalled();
    expect(screen.getByTestId('hold-hint')).toHaveTextContent('Press and hold to end.');
    await fireEvent(screen.getByTestId('hold'), 'longPress');
    expect(onHold).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('hold-hint')).toBeNull();
  });

  it('can be held through a screen reader action', async () => {
    const onHold = jest.fn();
    await render(withAppData(<HoldButton label="Hold to end" hint="Press and hold to end." onHold={onHold} testID="hold" />));
    await act(async () => {
      await fireEvent(screen.getByTestId('hold'), 'accessibilityAction', { nativeEvent: { actionName: 'longpress' } });
    });
    expect(onHold).toHaveBeenCalledTimes(1);
  });
});

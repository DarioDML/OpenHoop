import { openStore } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';

import { AppController } from '@/data/controller';
import type { UndoOffer } from '@/data/types';
import { UndoStack } from '@/data/undo';
import { HoldButton } from '@/ui/HoldButton';
import { Screen } from '@/ui/Screen';

import { withAppData } from './support/appData';

const mockOpenAppStore = jest.fn();
jest.mock('@/data/appStore', () => ({
  openAppStore: () => mockOpenAppStore() as unknown,
  keptFiles: () => [],
  keptShelf: () => ({ names: () => [], bytes: () => 0, remove: () => undefined, take: async () => undefined }),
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

describe('taking back a deletion in the app data', () => {
  async function started(): Promise<AppController> {
    const driver = openNodeDriver(':memory:');
    mockOpenAppStore.mockResolvedValue({ store: await openStore(driver), driver, databaseName: 'test.db', key: new Uint8Array(32), restoreUndone: false });
    const controller = new AppController();
    await controller.start();
    return controller;
  }

  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'));
  });
  afterEach(() => jest.restoreAllMocks());

  it('brings a deleted note back, but never a period after all cycle data was deleted', async () => {
    const controller = await started();
    const data = () => controller.getAppData();
    await data().saveJournalNote(null, { day: '2026-11-10', body: 'Long walk', tags: [] });
    const [note] = data().journalNotes;
    if (note === undefined) throw new Error('no note');
    expect(await data().removeJournalNote(note.id)).toBe(true);
    expect(data().journalNotes).toEqual([]);
    expect(controller.getSnapshot().undoOffer?.kind).toBe('journal_notes');
    await data().undoRemoval();
    expect(data().journalNotes).toEqual([note]);
    expect(controller.getSnapshot().undoOffer).toBeNull();

    await data().savePeriod(null, { startDay: '2026-11-10', endDay: null, flow: 2 });
    await data().removePeriod(data().cycle.periods[0]?.id ?? 0);
    expect(controller.getSnapshot().undoOffer?.kind).toBe('cycle_periods');
    await data().removeAllCycleData();
    expect(controller.getSnapshot().undoOffer).toBeNull();
    await data().undoRemoval();
    expect(data().cycle.periods).toEqual([]);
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

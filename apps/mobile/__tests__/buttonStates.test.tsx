import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Animated, StyleSheet, type ViewStyle } from 'react-native';

import { Button } from '@/ui/controls';
import * as motion from '@/ui/reduceMotion';
import { DONE_MS, SPINNER_DELAY_MS, useButtonAction, useDoneOnChange } from '@/ui/useButtonAction';

import { withAppData } from './support/appData';

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const later = (ms: number): Promise<void> =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

function Saver({ task }: { task: () => Promise<boolean> }): ReactElement {
  const save = useButtonAction(task);
  return <Button label="Save" busy={save.busy} done={save.done} onPress={() => void save.run()} testID="save" />;
}

function pending(): { task: jest.Mock<Promise<boolean>, []>; finish: (worked: boolean) => Promise<void> } {
  let resolve: (worked: boolean) => void = () => undefined;
  const task = jest.fn(() => new Promise<boolean>((done) => (resolve = done)));
  return { task, finish: (worked) => act(async () => resolve(worked)) };
}

describe('a button that does work', () => {
  it('runs once when tapped twice, and says it is busy', async () => {
    const { task, finish } = pending();
    await render(withAppData(<Saver task={task} />));
    await fireEvent.press(screen.getByTestId('save'));
    await fireEvent.press(screen.getByTestId('save'));
    expect(task).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('save').props.accessibilityState).toEqual({ disabled: true, busy: true });
    await finish(true);
  });

  it('shows a spinner only when the work takes a moment', async () => {
    const { task, finish } = pending();
    await render(withAppData(<Saver task={task} />));
    await fireEvent.press(screen.getByTestId('save'));
    await later(SPINNER_DELAY_MS - 50);
    expect(screen.queryByTestId('save-spinner')).toBeNull();
    await later(100);
    expect(screen.getByTestId('save-spinner')).toBeTruthy();
    await finish(true);
    expect(screen.queryByTestId('save-spinner')).toBeNull();
  });

  it('says it saved for a moment and then goes back', async () => {
    const { task, finish } = pending();
    await render(withAppData(<Saver task={task} />));
    await fireEvent.press(screen.getByTestId('save'));
    await finish(true);
    expect(screen.getByText('Saved')).toBeTruthy();
    await later(DONE_MS + 10);
    expect(screen.queryByText('Saved')).toBeNull();
    expect(screen.getByText('Save')).toBeTruthy();
  });

  it('never says it saved when it did not, and can be tried again', async () => {
    const { task, finish } = pending();
    await render(withAppData(<Saver task={task} />));
    await fireEvent.press(screen.getByTestId('save'));
    await finish(false);
    expect(screen.queryByText('Saved')).toBeNull();
    await fireEvent.press(screen.getByTestId('save'));
    expect(task).toHaveBeenCalledTimes(2);
    await finish(true);
  });

  it('does not repeat an earlier check after a try that failed', async () => {
    const { task, finish } = pending();
    await render(withAppData(<Saver task={task} />));
    await fireEvent.press(screen.getByTestId('save'));
    await finish(true);
    expect(screen.getByText('Saved')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('save'));
    await finish(false);
    expect(screen.queryByText('Saved')).toBeNull();
  });
});

describe('a button that is off', () => {
  it('says why, on screen and to a screen reader', async () => {
    await render(withAppData(<Button label="Save" disabled reason="Answer a question first." onPress={jest.fn()} testID="save" />));
    expect(screen.getByTestId('save-reason')).toHaveTextContent('Answer a question first.');
    expect(screen.getByTestId('save').props.accessibilityHint).toBe('Answer a question first.');
  });

  it('drops the reason once it is on', async () => {
    await render(withAppData(<Button label="Save" reason={null} onPress={jest.fn()} testID="save" />));
    expect(screen.queryByTestId('save-reason')).toBeNull();
    expect(screen.getByTestId('save').props.accessibilityHint).toBeUndefined();
  });
});

describe('a button with progress', () => {
  it('fills by the real fraction and reports it', async () => {
    await render(withAppData(<Button label="Installing" busy progress={0.4} onPress={jest.fn()} testID="go" />));
    const left = StyleSheet.flatten<ViewStyle>(screen.getByTestId('go-left').props.style);
    expect(left?.width).toBe('60%');
    expect(screen.getByTestId('go').props.accessibilityValue).toEqual({ min: 0, max: 100, now: 40 });
    await later(SPINNER_DELAY_MS + 10);
    expect(screen.queryByTestId('go-spinner')).toBeNull();
  });
});

describe('press effect', () => {
  it('shrinks under the finger, but only dims with Reduce Motion', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    const reduce = jest.spyOn(motion, 'reduceMotionNow').mockReturnValue(false);
    await render(withAppData(<Button label="Go" onPress={jest.fn()} testID="go" />));
    await fireEvent(screen.getByTestId('go'), 'pressIn');
    expect(timing).toHaveBeenCalledTimes(1);
    await fireEvent(screen.getByTestId('go'), 'pressOut');
    reduce.mockReturnValue(true);
    await fireEvent(screen.getByTestId('go'), 'pressIn');
    expect(timing).toHaveBeenCalledTimes(1);
    expect(StyleSheet.flatten<ViewStyle>(screen.getByTestId('go').props.style)?.opacity).toBe(0.8);
  });
});

function Synced({ at, busy, worked }: { at: number | null; busy: boolean; worked: boolean }): ReactElement {
  const done = useDoneOnChange(at, busy, worked);
  return <Button label="Sync now" doneLabel="Synced" busy={busy} done={done} onPress={() => undefined} testID="sync" />;
}

describe('a button whose work reports through the app', () => {
  it('says synced once the new time is in and the work is over', async () => {
    const { rerender } = await render(withAppData(<Synced at={1} busy={false} worked />));
    expect(screen.queryByText('Synced')).toBeNull();
    await rerender(withAppData(<Synced at={2} busy worked />));
    expect(screen.queryByText('Synced')).toBeNull();
    await rerender(withAppData(<Synced at={2} busy={false} worked />));
    expect(screen.getByText('Synced')).toBeTruthy();
  });

  it('stays quiet when the sync stopped with a problem', async () => {
    const { rerender } = await render(withAppData(<Synced at={1} busy={false} worked />));
    await rerender(withAppData(<Synced at={2} busy={false} worked={false} />));
    expect(screen.queryByText('Synced')).toBeNull();
    await rerender(withAppData(<Synced at={2} busy={false} worked />));
    expect(screen.queryByText('Synced')).toBeNull();
  });
});

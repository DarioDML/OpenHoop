import { AndroidHaptics, NotificationFeedbackType, notificationAsync, performAndroidHapticsAsync } from 'expo-haptics';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState, type ReactElement } from 'react';
import { Animated, Platform } from 'react-native';

import appJson from '../app.json';
import { feel } from '@/lib/haptics';
import * as platform from '@/lib/platform';
import { refused } from '@/lib/refusal';
import { Button, Field } from '@/ui/controls';
import { HoldButton } from '@/ui/HoldButton';
import { Pop } from '@/ui/Pop';
import * as motion from '@/ui/reduceMotion';
import { HealthConnectPanel } from '@/ui/manage/HealthConnectPanel';
import { useButtonAction } from '@/ui/useButtonAction';
import { defaultHealthConnectState } from '@/data/healthConnectState';
import type { HealthConnectView } from '@/data/types';

import { withAppData } from './support/appData';

jest.mock('expo-haptics', () => ({
  AndroidHaptics: { Confirm: 'confirm', Reject: 'reject', Gesture_Start: 'gesture-start', Long_Press: 'long-press', Context_Click: 'context-click' },
  ImpactFeedbackStyle: { Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  performAndroidHapticsAsync: jest.fn(async () => undefined),
}));

const android = jest.mocked(performAndroidHapticsAsync);
const ios = jest.mocked(notificationAsync);
let now = 1_000_000;

beforeEach(() => {
  now += 60_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  jest.spyOn(platform, 'isIos').mockReturnValue(false);
  jest.spyOn(motion, 'reduceMotionNow').mockReturnValue(false);
  android.mockClear();
  ios.mockClear();
});
afterEach(() => jest.restoreAllMocks());

function Form({ live = false }: { live?: boolean }): ReactElement {
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState(false);
  return (
    <>
      <Field label="Weight" value={text} onChangeText={setText} error={wrong || (live && text === 'x')} testID="weight" />
      <Field label="Fat" value="" error={wrong} testID="fat" />
      <Button
        label="Save"
        onPress={() => {
          refused();
          setWrong(true);
        }}
        testID="save"
      />
    </>
  );
}

const shakes = (timing: jest.SpyInstance): number => timing.mock.calls.filter(([, config]) => (config as { duration?: number }).duration === 320).length;

describe('a refused save', () => {
  it('shakes the fields at fault, and is felt once', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    await render(withAppData(<Form />));
    await fireEvent.press(screen.getByTestId('save'));
    expect(shakes(timing)).toBe(2);
    expect(android.mock.calls).toEqual([[AndroidHaptics.Reject]]);
  });

  it('is only felt with Reduce Motion', async () => {
    jest.spyOn(motion, 'reduceMotionNow').mockReturnValue(true);
    const timing = jest.spyOn(Animated, 'timing');
    await render(withAppData(<Form />));
    await fireEvent.press(screen.getByTestId('save'));
    expect(shakes(timing)).toBe(0);
    expect(android).toHaveBeenCalledTimes(1);
  });

  it('shakes again when it is refused again', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    await render(withAppData(<Form />));
    await fireEvent.press(screen.getByTestId('save'));
    now += 5_000;
    await fireEvent.press(screen.getByTestId('save'));
    expect(shakes(timing)).toBe(4);
    expect(android).toHaveBeenCalledTimes(2);
  });

  it('leaves a field alone that turns red because other data is shown', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    await render(withAppData(<Form />));
    await fireEvent.press(screen.getByTestId('save'));
    const before = shakes(timing);
    now += 5_000;
    await screen.rerender(withAppData(<Field label="Reps" value="x" error testID="reps" />));
    expect(shakes(timing)).toBe(before);
  });

  it('leaves a field alone that turns red while typing', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    await render(withAppData(<Form live />));
    await fireEvent.changeText(screen.getByTestId('weight'), 'x');
    expect(shakes(timing)).toBe(0);
    expect(android).not.toHaveBeenCalled();
  });
});

describe('what is felt', () => {
  function Saver({ works }: { works: boolean }): ReactElement {
    const save = useButtonAction(async () => works);
    return <Button label="Save" onPress={() => void save.run()} done={save.done} testID="save" />;
  }

  it.each([
    [true, 1],
    [false, 0],
  ])('a save that worked (%s)', async (works, times) => {
    await render(withAppData(<Saver works={works} />));
    await fireEvent.press(screen.getByTestId('save'));
    expect(android.mock.calls.filter(([kind]) => kind === AndroidHaptics.Confirm)).toHaveLength(times);
  });

  const health = (at: number, syncing: boolean): Partial<{ healthConnect: HealthConnectView }> => ({
    healthConnect: {
      availability: 'available',
      granted: [],
      syncing,
      state: {
        ...defaultHealthConnectState(),
        export: { ...defaultHealthConnectState().export, sleep: true },
        lastSync: { at, results: { sleep: { status: 'ok', count: 1 } } },
      },
    },
  });

  it('a health sync that was asked for, not one that ran by itself', async () => {
    let finish: () => void = () => undefined;
    const syncHealthConnect = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const show = (at: number, syncing: boolean): ReactElement => withAppData(<HealthConnectPanel />, 'en', { ...health(at, syncing), syncHealthConnect });
    await render(show(1, false));
    await screen.rerender(show(2, false));
    expect(android).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('hc-sync'));
    await screen.rerender(show(3, false));
    await act(async () => finish());
    expect(android.mock.calls).toEqual([[AndroidHaptics.Confirm]]);
  });

  it('uses patterns an Android before 11 knows', async () => {
    const version = Object.getOwnPropertyDescriptor(Platform, 'Version');
    Object.defineProperty(Platform, 'Version', { configurable: true, value: 29 });
    try {
      await feel('done');
      await feel('error');
      await feel('start');
      expect(android.mock.calls).toEqual([[AndroidHaptics.Context_Click], [AndroidHaptics.Long_Press], [AndroidHaptics.Context_Click]]);
    } finally {
      if (version !== undefined) Object.defineProperty(Platform, 'Version', version);
    }
  });

  it('a full hold, but not a tap', async () => {
    await render(withAppData(<HoldButton label="Hold to end" hint="Press and hold." onHold={jest.fn()} testID="hold" />));
    await fireEvent.press(screen.getByTestId('hold'));
    expect(android).not.toHaveBeenCalled();
    await fireEvent(screen.getByTestId('hold'), 'longPress');
    expect(android.mock.calls).toEqual([[AndroidHaptics.Long_Press]]);
  });

  it('uses the iPhone patterns there, and never fails for want of a motor', async () => {
    jest.spyOn(platform, 'isIos').mockReturnValue(true);
    ios.mockRejectedValueOnce(new Error('no motor'));
    await expect(feel('done')).resolves.toBeUndefined();
    expect(ios).toHaveBeenCalledWith(NotificationFeedbackType.Success);
    expect(android).not.toHaveBeenCalled();
  });

  it('needs no vibration permission', () => {
    expect(appJson.expo.android.blockedPermissions).toContain('android.permission.VIBRATE');
  });
});

describe('a mark that pops', () => {
  it('moves only when it is new', async () => {
    const spring = jest.spyOn(Animated, 'spring');
    const played = jest.fn();
    await render(
      <Pop play={false} onPlayed={played}>
        {null}
      </Pop>,
    );
    expect(spring).not.toHaveBeenCalled();
    await act(async () => {
      await render(<Pop onPlayed={played}>{null}</Pop>);
    });
    expect(spring).toHaveBeenCalledTimes(1);
    expect(played).toHaveBeenCalledTimes(2);
  });
});

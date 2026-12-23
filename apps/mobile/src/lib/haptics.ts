import { AndroidHaptics, ImpactFeedbackStyle, NotificationFeedbackType, impactAsync, notificationAsync, performAndroidHapticsAsync } from 'expo-haptics';
import { Platform } from 'react-native';

import { isIos } from './platform';

export type Feel = 'done' | 'start' | 'end' | 'error';

/** These follow the phone's own touch feedback setting and need no vibration permission, which the app does not have. */
const ANDROID: Readonly<Record<Feel, AndroidHaptics>> = {
  done: AndroidHaptics.Confirm,
  start: AndroidHaptics.Gesture_Start,
  end: AndroidHaptics.Long_Press,
  error: AndroidHaptics.Reject,
};

/** Android 8 to 10 do not know the newer ones and refuse them. */
const ANDROID_BEFORE_11: Readonly<Record<Feel, AndroidHaptics>> = {
  done: AndroidHaptics.Context_Click,
  start: AndroidHaptics.Context_Click,
  end: AndroidHaptics.Long_Press,
  error: AndroidHaptics.Long_Press,
};

function androidFeel(kind: Feel): AndroidHaptics {
  const old = typeof Platform.Version === 'number' && Platform.Version < 30;
  return (old ? ANDROID_BEFORE_11 : ANDROID)[kind];
}

const IOS: Readonly<Record<Feel, () => Promise<void>>> = {
  done: () => notificationAsync(NotificationFeedbackType.Success),
  start: () => impactAsync(ImpactFeedbackStyle.Medium),
  end: () => impactAsync(ImpactFeedbackStyle.Heavy),
  error: () => notificationAsync(NotificationFeedbackType.Error),
};

const SAME_MOMENT_MS = 300;
let last: { feel: Feel; at: number } | null = null;

/** A short tick in the hand for the few moments that matter. */
export async function feel(kind: Feel): Promise<void> {
  const at = Date.now();
  if (last !== null && last.feel === kind && at - last.at < SAME_MOMENT_MS) return;
  last = { feel: kind, at };
  try {
    await (isIos() ? IOS[kind]() : performAndroidHapticsAsync(androidFeel(kind)));
  } catch {
    // a phone without a vibration motor
  }
}

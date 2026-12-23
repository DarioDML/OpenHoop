import { AccessibilityInfo } from 'react-native';

/** Holds still until the phone has answered. */
let reduce = true;
let watching = false;

/** Starts one app-wide watch, so a control read hundreds of times over does not need its own listener. */
export function watchReduceMotion(): void {
  if (watching) return;
  watching = true;
  const set = (value: boolean): void => {
    reduce = value;
  };
  AccessibilityInfo.addEventListener('reduceMotionChanged', set);
  Promise.resolve(AccessibilityInfo.isReduceMotionEnabled())
    .then(set)
    .catch(() => undefined);
}

export function reduceMotionNow(): boolean {
  return reduce;
}

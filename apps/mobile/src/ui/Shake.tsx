import { useEffect, useRef, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';

import { refusalCount, refusalIsFresh, watchRefusals } from '@/lib/refusal';

import { reduceMotionNow } from './reduceMotion';

const SHAKE_MS = 320;

interface Props {
  /** Whether what is inside is at fault. */
  on: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

/** Shakes when a save is refused while `on`; still with Reduce Motion. */
export function Shake({ on, style, children }: Props): ReactElement {
  const move = useRef(new Animated.Value(0)).current;
  const refusals = useSyncExternalStore(watchRefusals, refusalCount);
  const shaken = useRef(0);
  useEffect(() => {
    if (!on || shaken.current === refusals) return;
    shaken.current = refusals;
    if (!refusalIsFresh() || reduceMotionNow()) return;
    move.setValue(0);
    Animated.timing(move, { toValue: 1, duration: SHAKE_MS, easing: Easing.linear, useNativeDriver: true }).start();
  }, [on, refusals, move]);
  const translateX = move.interpolate({ inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1], outputRange: [0, -6, 5, -4, 2, 0] });
  return <Animated.View style={[style, { transform: [{ translateX }] }]}>{children}</Animated.View>;
}

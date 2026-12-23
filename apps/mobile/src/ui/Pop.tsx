import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { Animated } from 'react-native';

import { reduceMotionNow } from './reduceMotion';

interface Props {
  play?: boolean;
  onPlayed?: () => void;
  children: ReactNode;
}

/** Lets a mark pop into place when it appears; still with Reduce Motion. */
export function Pop({ play = true, onPlayed, children }: Props): ReactElement {
  const moves = useRef(play && !reduceMotionNow()).current;
  const scale = useRef(new Animated.Value(moves ? 0.6 : 1)).current;
  const played = useRef(onPlayed);
  useEffect(() => {
    if (moves) Animated.spring(scale, { toValue: 1, speed: 24, bounciness: 10, useNativeDriver: true }).start();
    played.current?.();
  }, [moves, scale]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}

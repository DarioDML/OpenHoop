import { useEffect, useRef, useState, type ComponentRef, type ReactElement, type Ref } from 'react';
import { Animated, Pressable, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

import { reduceMotionNow, watchReduceMotion } from './reduceMotion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const PRESSED_SCALE = 0.97;
const PRESS_IN_MS = 100;

interface Props extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  pressedOpacity?: number;
  pressedScale?: number;
  ref?: Ref<ComponentRef<typeof Pressable>>;
}

/** A pressable that gives way under the finger; with Reduce Motion it only dims. */
export function PressScale({ style, pressedOpacity = 0.8, pressedScale = PRESSED_SCALE, onPressIn, onPressOut, ref, ...rest }: Props): ReactElement {
  const scale = useRef(new Animated.Value(1)).current;
  const [pressed, setPressed] = useState(false);
  useEffect(watchReduceMotion, []);

  const pressIn = (event: GestureResponderEvent): void => {
    setPressed(true);
    if (!reduceMotionNow()) Animated.timing(scale, { toValue: pressedScale, duration: PRESS_IN_MS, useNativeDriver: true }).start();
    onPressIn?.(event);
  };
  const pressOut = (event: GestureResponderEvent): void => {
    setPressed(false);
    Animated.spring(scale, { toValue: 1, speed: 40, bounciness: 6, useNativeDriver: true }).start();
    onPressOut?.(event);
  };

  return <AnimatedPressable {...rest} ref={ref} onPressIn={pressIn} onPressOut={pressOut} style={[style, { transform: [{ scale }] }, pressed ? { opacity: pressedOpacity } : null]} />;
}

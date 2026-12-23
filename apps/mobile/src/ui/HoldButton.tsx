import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Animated, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import { feel } from '@/lib/haptics';

import { AppText } from './AppText';
import { Button, type ButtonVariant } from './Button';
import type { IconName } from './Icon';
import { useTheme } from './theme';

export const HOLD_MS = 900;
const LET_GO_MS = 180;

interface Props {
  label: string;
  /** Said by a screen reader instead of `label`. */
  accessibilityLabel?: string;
  /** Shown after a tap that was too short. */
  hint: string;
  onHold: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  testID: string;
}

/** For what cannot be taken back: the button fills while it is held, and only a full hold counts. */
export function HoldButton({ label, accessibilityLabel, hint, onHold, variant = 'danger', icon, busy = false, style, testID }: Props): ReactElement {
  const { colors } = useTheme();
  const held = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  const [tooShort, setTooShort] = useState(false);
  useEffect(() => () => held.stopAnimation(), [held]);

  const fillTo = (toValue: number, duration: number): void => Animated.timing(held, { toValue, duration, useNativeDriver: true }).start();
  const measure = (event: LayoutChangeEvent): void => setWidth(event.nativeEvent.layout.width);

  return (
    <View style={[{ gap: 6 }, style]}>
      <Button
        label={label}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={hint}
        variant={variant}
        icon={icon}
        busy={busy}
        onPress={() => setTooShort(true)}
        onLongPress={() => {
          setTooShort(false);
          void feel('end');
          onHold();
        }}
        delayLongPress={HOLD_MS}
        onPressIn={() => fillTo(1, HOLD_MS)}
        onPressOut={() => fillTo(0, LET_GO_MS)}
        underlay={
          <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={measure}>
            <Animated.View
              testID={`${testID}-fill`}
              style={{
                width,
                height: '100%',
                backgroundColor: variant === 'primary' ? colors.primaryOn : variant === 'secondary' ? colors.text : colors.negative,
                opacity: 0.3,
                transform: [{ translateX: held.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }],
              }}
            />
          </View>
        }
        testID={testID}
      />
      {tooShort ? (
        <AppText variant="caption" muted style={{ textAlign: 'center' }} accessibilityLiveRegion="polite" testID={`${testID}-hint`}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

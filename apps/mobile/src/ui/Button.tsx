import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useT } from '@/i18n/useT';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';
import { PressScale } from './PressScale';
import { reduceMotionNow } from './reduceMotion';
import { radius, spacing, useTheme } from './theme';
import { useAnnouncement } from './useAnnouncement';
import { SPINNER_DELAY_MS, useDelayed } from './useButtonAction';

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'danger' | 'soft' | 'outlineDanger';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  onLongPress?: () => void;
  delayLongPress?: number;
  onPressIn?: () => void;
  onPressOut?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  /** Work is running: the button cannot be pressed again and shows a spinner when it takes a moment. */
  busy?: boolean;
  /** The work just succeeded: shows a check and `doneLabel`. */
  done?: boolean;
  doneLabel?: string;
  /** How far the work is, 0 to 1; fills the button. */
  progress?: number;
  /** Why the button is off, shown under it. Pass null while there is nothing to say. */
  reason?: string | null;
  icon?: IconName;
  compact?: boolean;
  /** Drawn on the button's background, behind the label. */
  underlay?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

const GLYPH = 18;

function DoneCheck({ color }: { color: string }): ReactElement {
  const scale = useRef(new Animated.Value(reduceMotionNow() ? 1 : 0.6)).current;
  useEffect(() => {
    if (!reduceMotionNow()) Animated.spring(scale, { toValue: 1, speed: 24, bounciness: 10, useNativeDriver: true }).start();
  }, [scale]);
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Icon name="check" color={color} size={GLYPH} strokeWidth={2.5} />
    </Animated.View>
  );
}

export function Button({
  label,
  onPress,
  onLongPress,
  delayLongPress,
  onPressIn,
  onPressOut,
  variant = 'primary',
  disabled = false,
  busy = false,
  done = false,
  doneLabel,
  progress,
  reason,
  icon,
  compact = false,
  underlay,
  style,
  testID,
  accessibilityLabel,
  accessibilityHint,
}: ButtonProps): ReactElement {
  const { colors } = useTheme();
  const { t } = useT();
  const spinning = useDelayed(busy && progress === undefined, SPINNER_DELAY_MS);
  const finished = done && !busy;
  const finishedLabel = doneLabel ?? t('common.saved');
  useAnnouncement(finished ? finishedLabel : null);
  const background =
    variant === 'primary' ? colors.primary : variant === 'danger' ? colors.negativeSoft : variant === 'soft' ? colors.surfaceAlt : 'transparent';
  const foreground =
    variant === 'primary'
      ? colors.primaryOn
      : variant === 'tertiary'
        ? colors.link
        : variant === 'danger' || variant === 'outlineDanger'
          ? colors.negative
          : colors.text;
  const border = variant === 'secondary' ? colors.text : variant === 'danger' || variant === 'outlineDanger' ? colors.negative : 'transparent';
  const bordered = variant === 'secondary' || variant === 'danger' || variant === 'outlineDanger';
  const off = disabled || busy;
  const why = disabled && !busy && !finished ? reason : null;
  const left = progress === undefined ? null : 1 - Math.min(1, Math.max(0, progress));

  const pressable = (
    <PressScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={finished ? finishedLabel : accessibilityLabel}
      accessibilityHint={why ?? accessibilityHint}
      accessibilityState={busy ? { disabled: off, busy } : { disabled: off }}
      accessibilityValue={left === null ? undefined : { min: 0, max: 100, now: Math.round((1 - left) * 100) }}
      accessibilityLiveRegion={finished ? 'polite' : undefined}
      disabled={off}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={delayLongPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityActions={onLongPress === undefined ? undefined : [{ name: 'longpress' }]}
      onAccessibilityAction={onLongPress === undefined ? undefined : (event) => (event.nativeEvent.actionName === 'longpress' ? onLongPress() : undefined)}
      style={[
        {
          backgroundColor: background,
          borderColor: border,
          borderWidth: bordered ? 2 : 0,
          opacity: disabled && !busy && !finished ? 0.4 : 1,
          borderRadius: radius.pill,
          minHeight: compact ? 44 : 52,
          paddingHorizontal: variant === 'tertiary' ? spacing.md : compact ? spacing.lg : spacing.xl,
          paddingVertical: spacing.sm,
          flexDirection: 'row',
          gap: spacing.sm,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: left === null && underlay === undefined ? undefined : 'hidden',
        },
        reason === undefined ? style : null,
      ]}>
      {underlay}
      {left === null ? null : (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View testID={testID === undefined ? undefined : `${testID}-left`} style={{ alignSelf: 'flex-end', width: `${left * 100}%`, height: '100%', backgroundColor: foreground, opacity: 0.3 }} />
        </View>
      )}
      {spinning ? (
        <ActivityIndicator size="small" color={foreground} testID={testID === undefined ? undefined : `${testID}-spinner`} style={{ width: GLYPH, height: GLYPH }} />
      ) : finished ? (
        <DoneCheck color={foreground} />
      ) : icon ? (
        <Icon name={icon} color={foreground} size={GLYPH} strokeWidth={2} />
      ) : null}
      <AppText variant="action" color={foreground} style={{ flexShrink: 1, textAlign: 'center' }}>
        {finished ? finishedLabel : label}
      </AppText>
    </PressScale>
  );
  if (reason === undefined) return pressable;
  return (
    <View style={[{ gap: 6 }, style]}>
      {pressable}
      {why === null || why === undefined ? null : (
        <AppText variant="caption" muted testID={testID === undefined ? undefined : `${testID}-reason`} style={{ textAlign: 'center' }}>
          {why}
        </AppText>
      )}
    </View>
  );
}

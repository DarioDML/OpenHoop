import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { Animated, type ViewStyle } from 'react-native';

import { useReduceMotionSetting } from '@/ui/useReduceMotion';

export const REDUCED_FADE_MS = 200;
export const NUMBER_RISE = 12;
export const NUMBER_MS = 250;
export const SHEET_RISE = 16;
export const SHEET_DELAY_MS = 100;
export const SHEET_MS = 250;
export const BAR_MS = 400;
export const BAR_STAGGER_MS = 25;
export const LINE_MS = 600;
export const DIAL_MS = 400;
export const DIAL_STAGGER_MS = 40;
export const DIAL_RINGS_MS = 11 * DIAL_STAGGER_MS + DIAL_MS;
export const RUN_ARC_MS = 500;
export const COUNTS_MS = 150;
export const STORY_TOTAL_MS = DIAL_RINGS_MS + RUN_ARC_MS + COUNTS_MS;

export type MotionStyle = Animated.WithAnimatedValue<Pick<ViewStyle, 'opacity' | 'transform'>>;

export interface StoryMotion {
  number: MotionStyle;
  text: MotionStyle;
  draw: Animated.Value;
  reduce: boolean;
}

export function span(draw: Animated.Value, startMs: number, durationMs: number, from: number = 0, to: number = 1): Animated.AnimatedInterpolation<number> {
  return draw.interpolate({ inputRange: [startMs / STORY_TOTAL_MS, (startMs + durationMs) / STORY_TOTAL_MS], outputRange: [from, to], extrapolate: 'clamp' });
}

const FINISHED = new Animated.Value(1);

export const StoryDrawContext = createContext<Animated.Value | null>(null);

export function useStoryDraw(): Animated.Value | null {
  return useContext(StoryDrawContext);
}

export function useStoryDrawValue(): Animated.Value {
  return useContext(StoryDrawContext) ?? FINISHED;
}

export function useStoryMotion(index: number, paused: boolean): StoryMotion {
  const setting = useReduceMotionSetting();
  const known = setting !== null;
  const reduce = setting === true;
  const clock = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const still = useRef(new Animated.Value(1)).current;
  const shown = useRef<{ index: number; reduce: boolean } | null>(null);
  const at = useRef(0);
  const running = reduce ? fade : clock;
  const total = reduce ? REDUCED_FADE_MS : STORY_TOTAL_MS;

  useEffect(() => {
    if (!known) return undefined;
    const id = running.addListener(({ value }) => {
      at.current = value;
    });
    const previous = shown.current;
    if (previous === null || previous.index !== index || previous.reduce !== reduce) running.setValue(0);
    shown.current = { index, reduce };
    const remaining = 1 - at.current;
    const animation = Animated.timing(running, { toValue: 1, duration: remaining * total, easing: (value) => value, useNativeDriver: false });
    if (!paused && remaining > 0) animation.start();
    return () => {
      animation.stop();
      running.removeListener(id);
    };
  }, [index, paused, known, reduce, running, total]);

  return useMemo<StoryMotion>(() => {
    if (reduce) return { number: { opacity: fade }, text: { opacity: fade }, draw: still, reduce };
    return {
      number: { opacity: span(clock, 0, NUMBER_MS), transform: [{ translateY: span(clock, 0, NUMBER_MS, NUMBER_RISE, 0) }] },
      text: { opacity: span(clock, SHEET_DELAY_MS, SHEET_MS), transform: [{ translateY: span(clock, SHEET_DELAY_MS, SHEET_MS, SHEET_RISE, 0) }] },
      draw: clock,
      reduce,
    };
  }, [clock, fade, still, reduce]);
}

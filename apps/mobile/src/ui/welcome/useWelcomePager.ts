import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AccessibilityInfo, Animated, BackHandler, type HostInstance, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';

import { useReduceMotion } from '@/ui/useReduceMotion';

import { LAST_PAGE } from './fit';

const FOCUS_DELAY_MS = 400;

type PagerScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => void;

export interface WelcomePager {
  page: number;
  scrollX: Animated.Value;
  scrollRef: RefObject<ScrollViewInstance | null>;
  onScroll: PagerScroll;
  onScrollBeginDrag: () => void;
  onMomentumScrollEnd: PagerScroll;
  goTo: (page: number) => void;
  headers: ReadonlyArray<(node: HostInstance | null) => void>;
}

function inRange(page: number): number {
  return Math.max(0, Math.min(LAST_PAGE, page));
}

export function useWelcomePager(width: number): WelcomePager {
  const [page, setPage] = useState(0);
  const [scrollX] = useState(() => new Animated.Value(0));
  const scrollRef = useRef<ScrollViewInstance>(null);
  const pageRef = useRef(0);
  const offset = useRef(0);
  const heading = useRef<number | null>(null);
  const headerNodes = useRef<(HostInstance | null)[]>([]);
  const reduceMotion = useReduceMotion();

  const show = useCallback((next: number): void => {
    pageRef.current = next;
    setPage(next);
  }, []);

  const scrollToPage = useCallback(
    (target: number, animated: boolean): void => {
      const x = target * width;
      heading.current = Math.abs(offset.current - x) < 1 ? null : target;
      scrollRef.current?.scrollTo({ x, y: 0, animated });
    },
    [width],
  );

  const goTo = useCallback(
    (next: number): void => {
      const target = inRange(next);
      show(target);
      scrollToPage(target, !reduceMotion);
    },
    [reduceMotion, scrollToPage, show],
  );

  const follow = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
      offset.current = event.nativeEvent.contentOffset.x;
      const at = inRange(Math.round(offset.current / width));
      if (heading.current !== null) {
        if (at === heading.current) heading.current = null;
        return;
      }
      if (at !== pageRef.current) show(at);
    },
    [show, width],
  );

  const onScroll = useMemo<PagerScroll>(() => Animated.event<NativeScrollEvent>([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true, listener: follow }), [follow, scrollX]);

  const onScrollBeginDrag = useCallback((): void => {
    heading.current = null;
  }, []);

  const onMomentumScrollEnd = useCallback<PagerScroll>(
    (event) => {
      heading.current = null;
      follow(event);
    },
    [follow],
  );

  useLayoutEffect(() => {
    scrollToPage(pageRef.current, false);
  }, [scrollToPage]);

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (pageRef.current === 0) return false;
        goTo(pageRef.current - 1);
        return true;
      });
      return () => subscription.remove();
    }, [goTo]),
  );

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return undefined;
    }
    let active = true;
    const timer = setTimeout(() => {
      void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
        const node = headerNodes.current[page];
        if (active && enabled && node) AccessibilityInfo.sendAccessibilityEvent(node, 'focus');
      });
    }, FOCUS_DELAY_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [page]);

  const headers = useMemo(
    () =>
      Array.from({ length: LAST_PAGE + 1 }, (_, i) => (node: HostInstance | null): void => {
        headerNodes.current[i] = node;
      }),
    [],
  );

  return { page, scrollX, scrollRef, onScroll, onScrollBeginDrag, onMomentumScrollEnd, goTo, headers };
}

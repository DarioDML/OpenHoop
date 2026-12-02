import { router, usePathname } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ComponentRef, type ReactElement, type ReactNode, type RefObject } from 'react';
import { View, type ScrollView, type StyleProp, type ViewStyle } from 'react-native';

import { useAppData } from '@/data/context';
import { useViewRange } from '@/data/ViewRangeProvider';
import { joinCopies } from '@/i18n/copy';
import { useT } from '@/i18n/useT';

import { GUIDES, guideBlocked, guideContext, type GuideContext, type GuideId, type GuideSignal } from './guides';
import { GUIDE_IDLE, guideDeadline, guideReducer, type GuideState } from './machine';
import { createTargetRegistry, type TargetId, type TargetRegistry, type TargetRect } from './targets';
import { TOUR_IDLE, TOURS, tourReducer, type TourId, type TourState } from './tours';

/** The page that scrolls on the open screen, so a guide can bring a control into view. */
export interface GuideScroller {
  scrollBy(dy: number): void;
}

interface GuideApi {
  registry: TargetRegistry;
  tour: TourState;
  guide: GuideState;
  context: GuideContext;
  startTour(tour: TourId): void;
  /** Starts a live guide; returns why it cannot be followed on the day in view instead, when it cannot. */
  startGuide(guide: GuideId): string | null;
  next(): void;
  back(): void;
  stop(): void;
  signal(signal: GuideSignal): void;
  setScroller(scroller: GuideScroller | null): () => void;
  scroller(): GuideScroller | null;
}

export type GuideTargetRef = ComponentRef<typeof View>;
type ScrollRef = ComponentRef<typeof ScrollView>;

const GuideCtx = createContext<GuideApi | null>(null);

export function useGuide(): GuideApi | null {
  return useContext(GuideCtx);
}

function measureView(ref: RefObject<GuideTargetRef | null>): Promise<TargetRect | null> {
  return new Promise((resolve) => {
    const view = ref.current;
    if (view === null) {
      resolve(null);
      return;
    }
    view.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
  });
}

/** Registers a real control as something a tour or a guide can point at. Attach the returned ref to the control. */
export function useGuideTarget(id: TargetId | readonly TargetId[] | null): RefObject<GuideTargetRef | null> {
  const ref = useRef<GuideTargetRef | null>(null);
  const api = useContext(GuideCtx);
  const registry = api?.registry ?? null;
  const ids = id === null ? '' : typeof id === 'string' ? id : id.join(',');
  useEffect(() => {
    if (registry === null || ids === '') return undefined;
    const removals = (ids.split(',') as TargetId[]).map((one) => registry.register(one, () => measureView(ref)));
    return () => removals.forEach((remove) => remove());
  }, [registry, ids]);
  return ref;
}

/** Wraps a control that has no ref of its own, so a tour or a guide can point at it. */
export function GuideTarget({ id, children, style }: { id: TargetId | readonly TargetId[]; children: ReactNode; style?: StyleProp<ViewStyle> }): ReactElement {
  const ref = useGuideTarget(id);
  return (
    <View ref={ref} collapsable={false} style={style}>
      {children}
    </View>
  );
}

/** What a control reports while a guide runs; does nothing when no guide is there. */
export function useGuideSignal(): (signal: GuideSignal) => void {
  const api = useContext(GuideCtx);
  return useCallback((signal: GuideSignal) => api?.signal(signal), [api]);
}

/** Lets the open screen's scroll view be moved by a guide; returns the ref and the scroll handler to attach. */
export function useGuideScroll(): { ref: RefObject<ScrollRef | null>; onScroll: (y: number) => void } {
  const api = useContext(GuideCtx);
  const ref = useRef<ScrollRef | null>(null);
  const offset = useRef(0);
  useEffect(() => {
    if (api === null) return undefined;
    return api.setScroller({ scrollBy: (dy) => ref.current?.scrollTo({ y: Math.max(0, offset.current + dy), animated: false }) });
  }, [api]);
  return { ref, onScroll: (y) => (offset.current = y) };
}

/** A screen with its own day arrows says which day it shows, for the guides that work on that screen. */
export function useGuideDay(path: Parameters<TargetRegistry['showDay']>[0], day: string | null): void {
  const api = useContext(GuideCtx);
  const registry = api?.registry ?? null;
  useEffect(() => (registry === null || day === null ? undefined : registry.showDay(path, day)), [registry, path, day]);
}

export function GuideProvider({ children, overlay }: { children: ReactNode; overlay: ReactNode }): ReactElement {
  const { t } = useT();
  const path = usePathname();
  const { days, sleepEdits, activities, alarm, sleepEditLimits } = useAppData();
  const { day, range } = useViewRange();
  const registry = useMemo(() => createTargetRegistry(), []);
  const [, setVersion] = useState(0);
  useEffect(() => registry.subscribe(() => setVersion((v) => v + 1)), [registry]);
  const [tour, tourDispatch] = useReducer(tourReducer, TOUR_IDLE);
  const [guide, guideDispatch] = useReducer(guideReducer, GUIDE_IDLE as GuideState);
  const scrollers = useRef<GuideScroller[]>([]);
  const context = guideContext({ days, day, editDay: registry.dayOn('/sleep/edit'), range, sleepEdits, activities, alarmOn: alarm.plan.enabled, napMaxS: sleepEditLimits.napMaxS });
  const pathRef = useRef(path);
  pathRef.current = path;

  useEffect(() => {
    tourDispatch({ type: 'path', path });
    guideDispatch({ type: 'path', path });
  }, [path]);

  const deadline = guideDeadline(guide);
  useEffect(() => {
    if (deadline === null) return undefined;
    const timer = setTimeout(() => guideDispatch({ type: 'time', atMs: Date.now() }), Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [deadline]);

  const contextRef = useRef(context);
  contextRef.current = context;

  const setScroller = useCallback((next: GuideScroller | null) => {
    if (next === null) return () => undefined;
    scrollers.current = [...scrollers.current, next];
    return () => {
      scrollers.current = scrollers.current.filter((other) => other !== next);
    };
  }, []);
  const scroller = useCallback(() => scrollers.current.at(-1) ?? null, []);

  const api = useMemo<GuideApi>(
    () => ({
      registry,
      tour,
      guide,
      context,
      startTour: (id) => {
        guideDispatch({ type: 'exit' });
        router.push(TOURS[id].open);
        tourDispatch({ type: 'start', tour: id });
      },
      startGuide: (id) => {
        const now = contextRef.current;
        const blocked = guideBlocked(id, now);
        if (blocked !== null) return joinCopies(blocked, t);
        tourDispatch({ type: 'stop' });
        guideDispatch({ type: 'start', guide: id, context: now, path: pathRef.current, atMs: Date.now() });
        router.push(GUIDES[id].open(now));
        return null;
      },
      next: () => tourDispatch({ type: 'next' }),
      back: () => tourDispatch({ type: 'back' }),
      stop: () => {
        tourDispatch({ type: 'stop' });
        guideDispatch({ type: 'exit' });
      },
      signal: (signal) => guideDispatch({ type: 'signal', signal }),
      setScroller,
      scroller,
    }),
    [registry, tour, guide, context, t, setScroller, scroller],
  );

  return (
    <GuideCtx.Provider value={api}>
      {children}
      {overlay}
    </GuideCtx.Provider>
  );
}

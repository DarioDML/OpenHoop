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

/** What never changes while the app runs: the registry and what can be done with a tour or a guide. */
interface GuideActions {
  registry: TargetRegistry;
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

/** What a tour or a guide is doing now; `context` is there only while a guide runs. */
interface GuideRun {
  tour: TourState;
  guide: GuideState;
  context: GuideContext | null;
}

export type GuideApi = GuideActions & GuideRun;

export type GuideTargetRef = ComponentRef<typeof View>;
type ScrollRef = ComponentRef<typeof ScrollView>;

const ActionsCtx = createContext<GuideActions | null>(null);
const RunCtx = createContext<GuideRun | null>(null);

/** For the overlay and Help, which follow the run; controls use the hooks below, which never re-render with it. */
export function useGuide(): GuideApi | null {
  const actions = useContext(ActionsCtx);
  const run = useContext(RunCtx);
  return useMemo(() => (actions === null || run === null ? null : { ...actions, ...run }), [actions, run]);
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
  const registry = useContext(ActionsCtx)?.registry ?? null;
  const wanted = useRef<readonly TargetId[]>([]);
  wanted.current = id === null ? [] : typeof id === 'string' ? [id] : id;
  const ids = wanted.current.join(',');
  useEffect(() => {
    if (registry === null || ids === '') return undefined;
    const removals = wanted.current.map((one) => registry.register(one, () => measureView(ref)));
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
  const actions = useContext(ActionsCtx);
  return useCallback((signal: GuideSignal) => actions?.signal(signal), [actions]);
}

/** Lets the open screen's scroll view be moved by a guide; returns the ref and the scroll handler to attach. */
export function useGuideScroll(): { ref: RefObject<ScrollRef | null>; onScroll: (y: number) => void } {
  const actions = useContext(ActionsCtx);
  const ref = useRef<ScrollRef | null>(null);
  const offset = useRef(0);
  useEffect(() => {
    if (actions === null) return undefined;
    return actions.setScroller({ scrollBy: (dy) => ref.current?.scrollTo({ y: Math.max(0, offset.current + dy), animated: false }) });
  }, [actions]);
  return { ref, onScroll: (y) => (offset.current = y) };
}

/** A screen with its own day arrows says which day it shows, for the guides that work on that screen. */
export function useGuideDay(path: Parameters<TargetRegistry['showDay']>[0], day: string | null): void {
  const registry = useContext(ActionsCtx)?.registry ?? null;
  useEffect(() => (registry === null || day === null ? undefined : registry.showDay(path, day)), [registry, path, day]);
}

export function GuideProvider({ children, overlay }: { children: ReactNode; overlay: ReactNode }): ReactElement {
  const { t } = useT();
  const path = usePathname();
  const { days, sleepEdits, activities, alarm, sleepEditLimits } = useAppData();
  const { day, range } = useViewRange();
  const registry = useMemo(() => createTargetRegistry(), []);
  const [tour, tourDispatch] = useReducer(tourReducer, TOUR_IDLE);
  const [guide, guideDispatch] = useReducer(guideReducer, GUIDE_IDLE);
  const running = guide.kind === 'running';
  const [, setRegistryVersion] = useState(0);
  useEffect(() => (running ? registry.subscribe(() => setRegistryVersion((v) => v + 1)) : undefined), [running, registry]);
  const scrollers = useRef<GuideScroller[]>([]);
  const editDay = running ? registry.dayOn('/sleep/edit') : null;
  const alarmOn = alarm.plan.enabled;
  const napMaxS = sleepEditLimits.napMaxS;
  const context = useMemo(
    () => (running ? guideContext({ days, day, editDay, range, sleepEdits, activities, alarmOn, napMaxS }) : null),
    [running, days, day, editDay, range, sleepEdits, activities, alarmOn, napMaxS],
  );
  const latest = useRef({ path, t, source: { days, day, range, sleepEdits, activities, alarmOn, napMaxS } });
  latest.current = { path, t, source: { days, day, range, sleepEdits, activities, alarmOn, napMaxS } };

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

  const actions = useMemo<GuideActions>(
    () => ({
      registry,
      startTour: (id) => {
        guideDispatch({ type: 'exit' });
        router.push(TOURS[id].open);
        tourDispatch({ type: 'start', tour: id });
      },
      startGuide: (id) => {
        const { source, path: from, t: words } = latest.current;
        const now = guideContext({ ...source, editDay: registry.dayOn('/sleep/edit') });
        const blocked = guideBlocked(id, now);
        if (blocked !== null) return joinCopies(blocked, words);
        tourDispatch({ type: 'stop' });
        guideDispatch({ type: 'start', guide: id, context: now, path: from, atMs: Date.now() });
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
      setScroller: (next) => {
        if (next === null) return () => undefined;
        scrollers.current = [...scrollers.current, next];
        return () => {
          scrollers.current = scrollers.current.filter((other) => other !== next);
        };
      },
      scroller: () => scrollers.current.at(-1) ?? null,
    }),
    [registry],
  );
  const run = useMemo<GuideRun>(() => ({ tour, guide, context }), [tour, guide, context]);

  return (
    <ActionsCtx.Provider value={actions}>
      <RunCtx.Provider value={run}>
        {children}
        {overlay}
      </RunCtx.Provider>
    </ActionsCtx.Provider>
  );
}

import { router, useLocalSearchParams } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { localDay } from '@/lib/notificationPlan';

import { useAppData } from './context';
import { singleParam } from './dailyDerived';
import { rangeWindow, resolveViewDay, type RangeKey, type RangeWindow } from './viewRange';

interface ViewRangeStore {
  day: string;
  latest: string;
  first: string | null;
  range: RangeKey;
  resolve: (day: string | null) => string;
  setDay: (day: string) => string;
  setRange: (range: RangeKey) => void;
}

export interface ViewRange {
  day: string;
  range: RangeKey;
  isToday: boolean;
  window: RangeWindow;
  setDay(day: string): void;
  setRange(range: RangeKey): void;
}

const ViewRangeContext = createContext<ViewRangeStore | null>(null);

const MIDNIGHT_MARGIN_MS = 500;

function msUntilNextMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime() + MIDNIGHT_MARGIN_MS;
}

function useCalendarToday(): [string, () => string] {
  const [today, setToday] = useState(() => localDay(new Date()));
  const refresh = useCallback((): string => {
    const now = localDay(new Date());
    setToday(now);
    return now;
  }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (): void => {
      timer = setTimeout(() => {
        refresh();
        schedule();
      }, msUntilNextMidnight(new Date()));
    };
    schedule();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [refresh]);
  return [today, refresh];
}

export function ViewRangeProvider({ children }: { children: ReactNode }) {
  const { days } = useAppData();
  const [today, refreshToday] = useCalendarToday();
  const [chosen, setChosen] = useState<{ day: string; on: string } | null>(null);
  const [range, setRange] = useState<RangeKey>('day');
  const recorded = useMemo(() => days.map((d) => d.day), [days]);
  const resolve = useCallback((day: string | null): string => resolveViewDay(day, recorded, today), [recorded, today]);
  const latest = resolve(null);
  const day = chosen !== null && chosen.on === today ? resolve(chosen.day) : latest;

  const setDay = useCallback(
    (next: string): string => {
      const on = refreshToday();
      const resolved = resolveViewDay(next, recorded, on);
      setChosen(resolved === resolveViewDay(null, recorded, on) ? null : { day: resolved, on });
      return resolved;
    },
    [recorded, refreshToday],
  );

  const value = useMemo<ViewRangeStore>(
    () => ({ day, latest, first: recorded[0] ?? null, range, resolve, setDay, setRange }),
    [day, latest, recorded, range, resolve, setDay],
  );
  return <ViewRangeContext.Provider value={value}>{children}</ViewRangeContext.Provider>;
}

function useViewRangeStore(): ViewRangeStore {
  const store = useContext(ViewRangeContext);
  if (store === null) throw new Error('useViewRange must be used inside ViewRangeProvider');
  return store;
}

export function useViewBounds(): { latest: string; first: string | null } {
  const { latest, first } = useViewRangeStore();
  return { latest, first };
}

export function useSetViewDay(): (day: string) => void {
  const { setDay } = useViewRangeStore();
  return setDay;
}

export function useViewRange(): ViewRange {
  const store = useViewRangeStore();
  const { setDay: setStoreDay, setRange, resolve } = store;
  const params = useLocalSearchParams<{ day?: string | string[] }>();
  const requested = singleParam(params.day);
  const applied = useRef<string | null>(null);
  const fresh = requested !== null && requested !== applied.current;

  useEffect(() => {
    if (requested === null || requested === applied.current) return;
    applied.current = requested;
    setStoreDay(requested);
  }, [requested, setStoreDay]);

  const setDay = useCallback(
    (next: string): void => {
      const resolved = setStoreDay(next);
      if (requested !== null) router.setParams({ day: resolved });
    },
    [requested, setStoreDay],
  );

  const day = fresh ? resolve(requested) : store.day;
  const window = useMemo(() => rangeWindow(day, store.range), [day, store.range]);
  return { day, range: store.range, isToday: day === store.latest, window, setDay, setRange };
}

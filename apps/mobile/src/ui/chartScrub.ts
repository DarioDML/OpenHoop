import { useEffect, useRef, useState } from 'react';
import type { GestureResponderEvent, GestureResponderHandlers } from 'react-native';

export const SCRUB_HOLD_MS = 200;
export const SCRUB_DIM_OPACITY = 0.25;
export const SCRUB_SLOP_PX = 10;
export const SCRUB_DASH = '4 4';

export function scrubIndex(locationX: number, width: number, count: number, padX = 0): number | null {
  if (count <= 0 || width <= 0 || !Number.isFinite(locationX)) return null;
  const inner = width - padX * 2;
  if (count === 1 || inner <= 0) return 0;
  const fraction = (locationX - padX) / inner;
  return Math.min(count - 1, Math.max(0, Math.round(fraction * (count - 1))));
}

export function nearestSeries(locationY: number, ys: ReadonlyArray<number | null>): number | null {
  let best: number | null = null;
  let distance = Infinity;
  ys.forEach((y, i) => {
    if (y === null) return;
    const d = Math.abs(y - locationY);
    if (d < distance) {
      distance = d;
      best = i;
    }
  });
  return best;
}

export function seriesOpacity(active: number | null, series: number): number {
  return active === null || active === series ? 1 : SCRUB_DIM_OPACITY;
}

type Pick<T> = (x: number, y: number) => T | null;

export interface ChartScrub<T> {
  active: T | null;
  handlers: Partial<GestureResponderHandlers>;
}

/**
 * Hold for SCRUB_HOLD_MS to start reading values, then drag. Moving further than SCRUB_SLOP_PX before that hands the
 * touch back to the scroll view, so a chart never traps a scroll.
 */
export function useChartScrub<T>(enabled: boolean, pick: Pick<T>): ChartScrub<T> {
  const [active, setActive] = useState<T | null>(null);
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const last = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const live = useRef(false);

  const stopTimer = (): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  const end = (): void => {
    stopTimer();
    origin.current = null;
    live.current = false;
    setActive(null);
  };

  useEffect(() => stopTimer, []);

  if (!enabled) return { active: null, handlers: {} };

  const where = (event: GestureResponderEvent): { x: number; y: number } => ({ x: event.nativeEvent.locationX, y: event.nativeEvent.locationY });

  return {
    active,
    handlers: {
      onStartShouldSetResponder: () => true,
      onResponderGrant: (event) => {
        stopTimer();
        const at = where(event);
        origin.current = at;
        last.current = at;
        timer.current = setTimeout(() => {
          timer.current = null;
          live.current = true;
          setActive(pickRef.current(last.current.x, last.current.y));
        }, SCRUB_HOLD_MS);
      },
      onResponderMove: (event) => {
        const at = where(event);
        last.current = at;
        const start = origin.current;
        if (!live.current) {
          if (start !== null && Math.hypot(at.x - start.x, at.y - start.y) > SCRUB_SLOP_PX) end();
          return;
        }
        setActive(pickRef.current(at.x, at.y));
      },
      onResponderRelease: end,
      onResponderTerminate: end,
      onResponderTerminationRequest: () => !live.current,
    },
  };
}

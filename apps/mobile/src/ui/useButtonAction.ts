import { useCallback, useEffect, useRef, useState } from 'react';

import { feel } from '@/lib/haptics';

export const DONE_MS = 1_500;
export const SPINNER_DELAY_MS = 300;

/** True for a moment after `flash` is called, so a button can show that it worked; `reset` ends that early. */
export function useDoneFlash(): readonly [done: boolean, flash: () => void, reset: () => void] {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = (): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  const flash = useCallback((): void => {
    clear();
    setDone(true);
    timer.current = setTimeout(() => setDone(false), DONE_MS);
  }, []);
  const reset = useCallback((): void => {
    clear();
    setDone(false);
  }, []);
  return [done, flash, reset];
}

/** Flashes when `value` has changed and the work behind it ended well. */
export function useDoneOnChange(value: number | null, busy: boolean, worked: boolean): boolean {
  const [done, flash] = useDoneFlash();
  const seen = useRef(value);
  useEffect(() => {
    if (busy || seen.current === value) return;
    seen.current = value;
    if (value !== null && worked) flash();
  }, [value, busy, worked, flash]);
  return done;
}

export interface ButtonAction {
  busy: boolean;
  done: boolean;
  run: () => Promise<void>;
}

/** Runs a button's work once at a time; `task` answers whether it worked. */
export function useButtonAction(task: () => Promise<boolean>): ButtonAction {
  const [busy, setBusy] = useState(false);
  const [done, flash, reset] = useDoneFlash();
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = async (): Promise<void> => {
    if (running.current) return;
    running.current = true;
    reset();
    setBusy(true);
    let worked = false;
    try {
      worked = await task();
    } finally {
      running.current = false;
      if (worked) void feel('done');
      if (mounted.current) {
        setBusy(false);
        if (worked) flash();
      }
    }
  };
  return { busy, done, run };
}

export function useDelayed(on: boolean, delayMs: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    const timer = setTimeout(() => setLate(true), delayMs);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [on, delayMs]);
  return on && late;
}

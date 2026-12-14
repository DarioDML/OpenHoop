import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { addOnState, type AddOnState } from '@/data/phoneBuzzInstall';
import { phoneBuzzNative } from '@/lib/phoneBuzzNative';

interface AddOn {
  state: AddOnState;
  refresh: () => void;
}

const REACHABLE: ReadonlySet<AddOnState> = new Set<AddOnState>(['no-access', 'ready']);

/** The wearer installs the add-on and gives it access outside the app, so its state is read again on every return. */
export function useAddOn(onReached: () => void): AddOn {
  const [state, setState] = useState<AddOnState>(() => addOnState(phoneBuzzNative.addOn()));
  const last = useRef(state);
  const reached = useRef(onReached);
  useEffect(() => {
    reached.current = onReached;
  });

  const refresh = useCallback((): void => {
    const next = addOnState(phoneBuzzNative.addOn());
    if (next === last.current) return;
    last.current = next;
    setState(next);
    if (REACHABLE.has(next)) reached.current();
  }, []);

  useEffect(() => {
    if (REACHABLE.has(last.current)) reached.current();
    const subscription = AppState.addEventListener('change', (app) => {
      if (app === 'active') refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  return { state, refresh };
}

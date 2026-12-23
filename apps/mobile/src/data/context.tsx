import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';

import type { RawLiveState } from './rawLive';
import type { AppData, EcgLiveState, ExportProgressView, LiveData, LiveDataStore, LiveState, PendingDelete, SyncProgressView, UndoOffer } from './types';

export const AppDataContext = createContext<AppData | null>(null);
export const LiveDataContext = createContext<LiveDataStore | null>(null);

const NOTHING_TO_HEAR = (): (() => void) => () => undefined;

export function useAppData(): AppData {
  const value = useContext(AppDataContext);
  if (!value) throw new Error('useAppData must be used inside an AppDataContext provider');
  return value;
}

function missingLiveData(): never {
  throw new Error('live data hooks must be used inside a LiveDataContext provider');
}

function useLiveField<K extends keyof LiveData>(key: K): LiveData[K] {
  const store = useContext(LiveDataContext) ?? missingLiveData();
  return useSyncExternalStore(store.subscribe, () => store.getSnapshot()[key]);
}

export function useLive(): LiveState {
  return useLiveField('live');
}

export function useSyncProgress(): SyncProgressView | null {
  return useLiveField('syncProgress');
}

export function usePendingDelete(): PendingDelete | null {
  return useLiveField('pendingDelete');
}

/** The newest deletion that can be taken back. Null as well where there is no app data, because every page frame asks. */
export function useUndoOffer(): UndoOffer | null {
  const store = useContext(LiveDataContext);
  const subscribe = store?.subscribe ?? NOTHING_TO_HEAR;
  const small = useSyncExternalStore(subscribe, () => store?.getSnapshot().undoOffer ?? null);
  const activity = useSyncExternalStore(subscribe, () => store?.getSnapshot().pendingDelete ?? null);
  return useMemo(
    () => (activity === null || (small !== null && small.until >= activity.until) ? small : { kind: 'activity', until: activity.until }),
    [small, activity],
  );
}

export function useEcgLive(): EcgLiveState {
  return useLiveField('ecgLive');
}

export function useRawLive(): RawLiveState {
  return useLiveField('rawLive');
}

export function useExportProgress(): ExportProgressView | null {
  return useLiveField('exportProgress');
}

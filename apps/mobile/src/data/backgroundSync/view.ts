import { nextTryAt, parseSkipReason, type BackgroundOutcome, type BackgroundSyncState } from './policy';


export interface BackgroundSyncView {
  /** False on iPhone, which syncs while the app is open. */
  available: boolean;
  on: boolean;
  lastSyncAt: number | null;
  /** The newest run or the newest reason there was none. */
  last: { at: number; outcome: BackgroundOutcome } | null;
  failures: number;
  nextTryAt: number | null;
  /** Whether Android leaves the app alone in the background; null where that cannot be told. */
  unrestrictedBattery: boolean | null;
}

export interface BackgroundSyncActions {
  set(on: boolean): Promise<boolean>;
  openBatterySettings(): boolean;
}

export const NO_BACKGROUND_VIEW: BackgroundSyncView = { available: false, on: false, lastSyncAt: null, last: null, failures: 0, nextTryAt: null, unrestrictedBattery: null };

interface ViewInput {
  available: boolean;
  on: boolean;
  state: BackgroundSyncState;
  /** Android skipped a run without starting the app. */
  nativeSkip: { reason: string; at: number } | null;
  unrestrictedBattery: boolean | null;
}

export function backgroundView({ available, on, state, nativeSkip, unrestrictedBattery }: ViewInput): BackgroundSyncView {
  const recorded = state.last === null || state.lastAt === null ? null : { at: state.lastAt, outcome: state.last };
  const reason = nativeSkip === null ? null : parseSkipReason(nativeSkip.reason);
  const skipped = nativeSkip === null || reason === null ? null : { at: nativeSkip.at, outcome: { kind: 'skipped' as const, reason } };
  const last = skipped !== null && (recorded === null || skipped.at > recorded.at) ? skipped : recorded;
  return { available, on, lastSyncAt: state.lastSyncAt, last, failures: state.failures, nextTryAt: nextTryAt(state), unrestrictedBattery };
}

import type { SyncAttempt } from './log';
import { nextTryAt, parseSkipReason, type BackgroundOutcome, type BackgroundSyncState, type ReachProblem } from './policy';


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
  /** Every try of the last two days, by hand, on opening, in the background or for a smart wake. */
  log: SyncAttempt[];
}

/** What stands between the phone and the band right now; null where a phone cannot tell. */
export interface BandChecks {
  permission: boolean;
  bluetoothOn: boolean | null;
  paired: boolean | null;
  unrestrictedBattery: boolean | null;
  /** The first of these that keeps a sync from starting. */
  problem: ReachProblem | null;
}

export interface BackgroundSyncActions {
  set(on: boolean): Promise<boolean>;
  openBatterySettings(): boolean;
  /** Looks without asking for anything, so it opens no dialog. */
  checkBand(): Promise<BandChecks>;
}

export const NO_BACKGROUND_VIEW: BackgroundSyncView = { available: false, on: false, lastSyncAt: null, last: null, failures: 0, nextTryAt: null, unrestrictedBattery: null, log: [] };

interface ViewInput {
  available: boolean;
  on: boolean;
  state: BackgroundSyncState;
  /** Android skipped a run without starting the app. */
  nativeSkip: { reason: string; at: number } | null;
  unrestrictedBattery: boolean | null;
  log: SyncAttempt[];
}

export function backgroundView({ available, on, state, nativeSkip, unrestrictedBattery, log }: ViewInput): BackgroundSyncView {
  const recorded = state.last === null || state.lastAt === null ? null : { at: state.lastAt, outcome: state.last };
  const reason = nativeSkip === null ? null : parseSkipReason(nativeSkip.reason);
  const skipped = nativeSkip === null || reason === null ? null : { at: nativeSkip.at, outcome: { kind: 'skipped' as const, reason } };
  const last = skipped !== null && (recorded === null || skipped.at > recorded.at) ? skipped : recorded;
  return { available, on, lastSyncAt: state.lastSyncAt, last, failures: state.failures, nextTryAt: nextTryAt(state), unrestrictedBattery, log };
}

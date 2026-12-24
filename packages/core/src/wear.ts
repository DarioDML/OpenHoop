import { decodeEventDetail, fromHex } from '@openhoop/protocol';
import type { WearChange, WearPhase } from './engine/wear';
import type { EventRow, Store } from './store/types';

export { emptyWornSeconds, phaseAt, readingGaps, wornSeconds } from './engine/wear';
export type { WearChange, WearPhase } from './engine/wear';

const WRIST_ON = 9;
const WRIST_OFF = 10;
const WEAR_DETECT = 120;
export const WEAR_EVENTS: readonly number[] = [WRIST_ON, WRIST_OFF, WEAR_DETECT];

export function wearPhaseOf(row: EventRow): WearPhase | null {
  if (row.event === WRIST_ON) return 'on';
  if (row.event === WRIST_OFF) return 'off';
  if (row.event !== WEAR_DETECT || !/^(?:[0-9a-f]{2})*$/i.test(row.payloadHex)) return null;
  const detail = decodeEventDetail(WEAR_DETECT, fromHex(row.payloadHex));
  if (detail?.kind !== 'wearDetect') return null;
  if (detail.toState === 'onWrist' || detail.toState === 'onWristUnconfirmed') return 'on';
  return detail.toState === 'offWrist' ? 'off' : null;
}

export function wearChanges(rows: readonly EventRow[]): WearChange[] {
  const sorted = [...rows].sort((a, b) => a.t - b.t);
  const out: WearChange[] = [];
  for (const row of sorted) {
    const phase = wearPhaseOf(row);
    if (phase === null || out[out.length - 1]?.phase === phase) continue;
    out.push({ t: row.t, phase });
  }
  return out;
}

export function loadWearChanges(store: Store, deviceId: number): Promise<WearChange[]> {
  return store.eventsOf(deviceId, WEAR_EVENTS).then(wearChanges);
}

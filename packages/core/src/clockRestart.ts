import type { Packet } from '@openhoop/protocol';
import { MAX_CLOCK_OFFSET_S, UNDATED_BEFORE_S, isBelievable } from './clockDrift';
import type { SqlDriver, Store } from './store/types';

/** What the phone measured when it found that the band clock had restarted, before it set the clock again. */
export interface ClockRestart {
  /** Band clock minus phone clock. */
  offsetS: number;
  /** The band clock at that moment. Records from after the restart are not later than this. */
  bandS: number;
  /** The phone clock at that moment. */
  at: number;
  /** Newest record with a real date that the band has handed over. */
  datedT: number | null;
  /** Records of an earlier restart may still come first. They are over once a record dated after this has arrived. */
  afterT: number | null;
}

type Settings = Pick<Store, 'getSetting' | 'setSetting'>;

const restartKey = (deviceId: number): string => `clock.restart.${deviceId}`;
const emptiedKey = (deviceId: number): string => `history.emptiedFor.${deviceId}`;

function wholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function parseRestart(text: string | null): ClockRestart | null {
  if (text === null || text === '') return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  if (!('offsetS' in value && 'bandS' in value && 'at' in value && 'datedT' in value && 'afterT' in value)) return null;
  const { offsetS, bandS, at, datedT, afterT } = value;
  if (!wholeNumber(offsetS) || !wholeNumber(bandS) || !wholeNumber(at)) return null;
  if ((datedT !== null && !wholeNumber(datedT)) || (afterT !== null && !wholeNumber(afterT))) return null;
  return { offsetS, bandS, at, datedT, afterT };
}

export async function loadClockRestart(settings: Settings, deviceId: number): Promise<ClockRestart | null> {
  return parseRestart(await settings.getSetting(restartKey(deviceId)));
}

export async function saveClockRestart(settings: Settings, deviceId: number, restart: ClockRestart | null): Promise<void> {
  await settings.setSetting(restartKey(deviceId), restart === null ? '' : JSON.stringify(restart));
}

/**
 * Call this before the band clock is set: afterwards nothing tells how far off it was.
 * `offsetS` is null when the band clock reports no time at all, so nothing recorded since can be placed.
 */
export async function rememberClockRestart(store: Store, deviceId: number, offsetS: number | null, nowS: number): Promise<void> {
  if (nowS < UNDATED_BEFORE_S) return;
  const earlier = await loadClockRestart(store, deviceId);
  if (offsetS === null) {
    if (earlier !== null) await saveClockRestart(store, deviceId, null);
    return;
  }
  const bandS = nowS + offsetS;
  if (bandS >= UNDATED_BEFORE_S) return;
  if (earlier !== null && bandS >= earlier.bandS && Math.abs(offsetS - earlier.offsetS) <= MAX_CLOCK_OFFSET_S) {
    await saveClockRestart(store, deviceId, { ...earlier, bandS, at: nowS });
    return;
  }
  const newest = (await store.getSyncState(deviceId))?.newestSampleT ?? null;
  await saveClockRestart(store, deviceId, {
    offsetS,
    bandS,
    at: nowS,
    datedT: earlier !== null ? earlier.datedT : newest !== null && isBelievable(newest, nowS) ? newest : null,
    afterT: earlier?.at ?? null,
  });
}

/**
 * The real time of a record that the band dated while its clock had restarted, or null when that cannot be proven.
 * The band hands over history in the order it was recorded, so a record that follows one dated after `ownerSince` is the owner's.
 */
export function restartedTime(restart: ClockRestart, unixS: number, datedT: number | null, ownerSince: number, nowS: number): number | null {
  if (unixS <= 0 || unixS > restart.bandS || datedT === null || datedT < ownerSince) return null;
  if (restart.afterT !== null && datedT <= restart.afterT) return null;
  const t = unixS - restart.offsetS;
  return t > datedT && t <= nowS ? t : null;
}

/**
 * Where the next sync can start to add history, or null when that can be anywhere. Records from after a clock restart
 * are placed after the last dated one, which can be before the newest one that is stored.
 */
export async function earliestNewHistory(store: Store, deviceId: number): Promise<number | null> {
  const newest = (await store.getSyncState(deviceId))?.newestSampleT ?? null;
  const restart = await loadClockRestart(store, deviceId);
  if (newest === null || restart === null) return newest;
  return restart.datedT === null ? null : Math.min(newest, restart.datedT);
}

/** Gives a stored frame the time it was stored under. `restartOffsetS` comes with its raw chunk. */
export function placedPacket(packet: Packet, restartOffsetS: number | null): Packet {
  if (restartOffsetS === null || !('unixS' in packet) || packet.unixS <= 0 || packet.unixS >= UNDATED_BEFORE_S) return packet;
  return { ...packet, unixS: packet.unixS - restartOffsetS };
}

/** Whether a sync has read this band to its end since the owner date was set. Before that, a previous owner's records may still wait on it. */
export async function historyEmptied(settings: Settings, deviceId: number, ownerSince: number): Promise<boolean> {
  return (await settings.getSetting(emptiedKey(deviceId))) === String(ownerSince);
}

export async function noteHistoryEmptied(settings: Settings, deviceId: number, ownerSince: number): Promise<void> {
  await settings.setSetting(emptiedKey(deviceId), String(ownerSince));
  if ((await loadClockRestart(settings, deviceId)) !== null) await saveClockRestart(settings, deviceId, null);
}

/** For a new owner date, a band that is paired again and removed recordings: what earlier syncs proved no longer counts. */
export async function forgetHistoryProof(driver: SqlDriver, deviceId: number): Promise<void> {
  await driver.run('DELETE FROM settings WHERE key IN (?, ?)', [restartKey(deviceId), emptiedKey(deviceId)]);
}

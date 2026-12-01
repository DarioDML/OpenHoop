import { bindStore, rebindDevice, type BandModel, type DeviceRow, type Store } from '@openhoop/core';

import { SETTING_KEYS } from '../settingsCodec';

export const PAIR_AGAIN_KEY = 'band.pairAgain';

const SIM_PREFIX = 'sim:';

export interface SeenBand {
  bleId: string;
  serial: string | null;
  model: BandModel | null;
}

/** A Bluetooth id belongs to one phone, so a restored one counts only where this phone already used it. */
export function needsPairingAgain(currentBleId: string | null, restoredBleId: string | null): boolean {
  return restoredBleId !== null && restoredBleId !== currentBleId;
}

function couldBe<T>(a: T | null, b: T | null): boolean {
  return a === null || b === null || a === b;
}

/** The restored row of the band that is being paired; null when it is another band. */
export function restoredRowFor(rows: readonly DeviceRow[], band: SeenBand, restoredBleId: string | null): DeviceRow | null {
  const real = rows.filter((row) => !row.bleId.startsWith(SIM_PREFIX));
  const bySerial = band.serial === null ? undefined : real.find((row) => row.serial === band.serial);
  if (bySerial !== undefined) return bySerial;
  const last = real.find((row) => row.bleId === restoredBleId);
  if (last === undefined) return null;
  const serialUnknown = last.serial === null || band.serial === null;
  return serialUnknown && couldBe(last.model, band.model) ? last : null;
}

/** Gives the restored history the band's id on this phone, so it stays visible whatever happens to the rest of the pairing. */
export async function adoptRestoredBand(store: Store, band: SeenBand): Promise<DeviceRow | null> {
  return store.driver.transaction(async (tx) => {
    const inner = bindStore(tx);
    const row = restoredRowFor(await inner.listDevices(), band, await inner.getSetting(SETTING_KEYS.bandBleId));
    if (row === null || !(await rebindDevice(tx, row.id, band.bleId))) return null;
    await inner.setSetting(SETTING_KEYS.bandBleId, band.bleId);
    return { ...row, bleId: band.bleId };
  });
}

/** The same band keeps its start date, so pairing it again hides no day it already counted. */
export function ownerSinceAfter(entered: number | null, restored: number | null): number | null {
  if (entered === null) return restored;
  return restored === null ? entered : Math.min(entered, restored);
}

import { newestDelivered } from './futureDates';
import { LOOK_BACK_MAX_S } from './recomputeInputs';
import { markRecomputeOwed } from './recomputeOwed';
import type { ImportedSample } from './sampleCsv';
import { bindStore } from './store/store';
import type { SampleRow, Store } from './store/types';
import { OwnerSinceRequiredError } from './sync';

export interface SampleImportResult {
  added: number;
  present: number;
  beforeOwner: number;
  afterNewest: number;
  range: { from: number; to: number } | null;
}

// Seconds the band already delivered stay as they are: the rows go in as history without a chunk and never replace one.
// A row newer than the band's newest delivered second is refused, because the sync would then drop the band's own row for it.
export async function importSamples(store: Store, deviceId: number, rows: readonly ImportedSample[], nowS: number): Promise<SampleImportResult> {
  const device = await store.getDevice(deviceId);
  if (device === null) throw new Error(`device ${deviceId} is not in the store`);
  const ownerSince = device.ownerSince;
  if (ownerSince === null) throw new OwnerSinceRequiredError(deviceId);
  const newest = await newestDelivered(store, deviceId, nowS);
  const owned = rows.filter((row) => row.t >= ownerSince);
  const kept = owned.filter((row) => newest !== null && row.t <= newest);
  const samples: SampleRow[] = kept.map((row) => ({ deviceId, source: 'history', spo2Raw: null, chunkId: null, ...row }));
  let range: SampleImportResult['range'] = null;
  for (const row of kept) range = range === null ? { from: row.t, to: row.t } : { from: Math.min(range.from, row.t), to: Math.max(range.to, row.t) };
  const from = range?.from ?? null;
  // Stored together, so readings that are never calculated because the app closes are calculated later.
  const added = from === null ? 0 : await store.driver.transaction(async (tx) => {
    const inner = bindStore(tx);
    const count = await inner.insertSamples(samples);
    if (count > 0) await markRecomputeOwed(inner, deviceId, from - LOOK_BACK_MAX_S);
    return count;
  });
  return {
    added,
    present: kept.length - added,
    beforeOwner: rows.length - owned.length,
    afterNewest: owned.length - kept.length,
    range: added > 0 ? range : null,
  };
}

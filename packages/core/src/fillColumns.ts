import { FrameError, RECORD_LENGTHS, decodeFrame } from '@openhoop/protocol';
import { placedPacket } from './clockRestart';
import { sampleFromPacket } from './mapping';
import { SAMPLE_DECODER_VERSION_KEY, storedVersion } from './redecode';
import { bulkInsert } from './store/bulk';
import { ChunkIntegrityError } from './store/chunkCodec';
import { bindStore, tenths } from './store/store';
import type { SampleRow, SqlDriver, SqlValue, Store } from './store/types';
import { SAMPLE_DECODER_VERSION } from './versions';

// Since this version the decoder only added values, so stored samples can stay and just get them. Older ones are rebuilt.
const FILLABLE_FROM_VERSION = 4;
const FILL_CURSOR_KEY = 'samples.fillCursor';
const CHUNKS_PER_QUERY = 20;
const BIOMETRIC_LENGTH = RECORD_LENGTHS.get(18);
/** Raw data read per step: about 20,000 seconds of samples. */
export const FILL_BYTES_PER_STEP = 2_500_000;
// Opening a chunk takes time even when it is damaged or nearly empty.
const MIN_BYTES_PER_CHUNK = 5_000;

function needsFilling(version: number): boolean {
  return version >= FILLABLE_FROM_VERSION && version < SAMPLE_DECODER_VERSION;
}

/** Whether stored samples still wait for values from their raw chunks, which must not be pruned until then. */
export async function sampleFillPending(store: Store): Promise<boolean> {
  return needsFilling(storedVersion(await store.getSetting(SAMPLE_DECODER_VERSION_KEY)));
}

/**
 * Gives stored samples the second temperature and the signal quality from their raw chunks. One call does a bounded amount
 * of work and remembers where it stopped, so a sync can run in between and an app closed half-way goes on from there.
 * True when nothing is left to do.
 */
export function fillSampleColumns(store: Store, maxBytes: number = FILL_BYTES_PER_STEP): Promise<boolean> {
  return store.driver.transaction(async (tx) => {
    const inner = bindStore(tx);
    if (!needsFilling(storedVersion(await inner.getSetting(SAMPLE_DECODER_VERSION_KEY)))) return true;
    let cursor = storedVersion(await inner.getSetting(FILL_CURSOR_KEY));
    let read = 0;
    for (;;) {
      const chunks = await tx.all<{ id: number; device_id: number; restart_offset_s: number | null }>('SELECT id, device_id, restart_offset_s FROM raw_chunks WHERE id > ? ORDER BY id LIMIT ?', [cursor, CHUNKS_PER_QUERY]);
      if (chunks.length === 0) {
        await inner.setSetting(SAMPLE_DECODER_VERSION_KEY, String(SAMPLE_DECODER_VERSION));
        await inner.setSetting(FILL_CURSOR_KEY, '0');
        return true;
      }
      for (const chunk of chunks) {
        read += Math.max(MIN_BYTES_PER_CHUNK, await fillChunk(tx, inner, chunk.device_id, chunk.id, chunk.restart_offset_s));
        cursor = chunk.id;
        if (read >= maxBytes) {
          await inner.setSetting(FILL_CURSOR_KEY, String(cursor));
          return false;
        }
      }
    }
  });
}

/** Returns how many bytes of raw data it read. */
async function fillChunk(tx: SqlDriver, inner: Store, deviceId: number, chunkId: number, restartOffsetS: number | null): Promise<number> {
  let frames: Uint8Array[];
  try {
    frames = await inner.readChunkFrames(chunkId);
  } catch (error) {
    if (error instanceof ChunkIntegrityError) return 0;
    throw error;
  }
  const bytes = frames.reduce((sum, frame) => sum + frame.length, 0);
  const values = new Map<number, SampleRow>();
  let first = Infinity;
  let last = -Infinity;
  for (const frame of frames) {
    if (frame.length !== BIOMETRIC_LENGTH) continue;
    const row = decodedSample(deviceId, frame, restartOffsetS);
    if (row === null || values.has(row.t)) continue;
    values.set(row.t, row);
    if (row.t < first) first = row.t;
    if (row.t > last) last = row.t;
  }
  if (values.size === 0) return bytes;
  // Only seconds that are still stored get a value: a second that was deleted must not come back.
  const stored = await tx.all<{ t: number }>("SELECT t FROM samples_1hz WHERE device_id = ? AND t BETWEEN ? AND ? AND source = 'history' AND chunk_id = ?", [deviceId, first, last, chunkId]);
  const rows: SqlValue[][] = [];
  for (const { t } of stored) {
    const row = values.get(t);
    if (row !== undefined) rows.push([deviceId, t, 'history', tenths(row.auxTempC), row.hrQuality ?? null]);
  }
  await bulkInsert(
    tx,
    'INSERT INTO samples_1hz (device_id, t, source, aux_temp_dc, hr_quality)',
    5,
    rows,
    ' ON CONFLICT (device_id, t, source) DO UPDATE SET aux_temp_dc = excluded.aux_temp_dc, hr_quality = excluded.hr_quality',
  );
  return bytes;
}

function decodedSample(deviceId: number, frame: Uint8Array, restartOffsetS: number | null): SampleRow | null {
  try {
    return sampleFromPacket(deviceId, placedPacket(decodeFrame(frame), restartOffsetS));
  } catch (error) {
    if (error instanceof FrameError) return null;
    throw error;
  }
}

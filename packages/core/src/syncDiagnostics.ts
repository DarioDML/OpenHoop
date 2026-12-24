import { loadSkippedHistory } from './damagedHistory';
import { loadMissingRecords } from './recordGaps';
import type { SqlValue, Store } from './store/types';

export interface SyncDiagnostics {
  unknownFrames: number | null;
  /** Records of the last sync that the band numbered but that never arrived. */
  missingRecords: number | null;
  /** Parts of the history that stayed damaged and were passed over, ever. */
  skippedParts: number | null;
  clockOffsetS: number | null;
  readPage: number | null;
  writePage: number | null;
  trimPage: number | null;
}

const SYNC_GAP_S = 600;
const CHUNKS_LOOKED_AT = 5_000;

interface ChunkStat {
  receivedAt: number;
  unknownFrames: number;
  clockOffsetS: number | null;
}

function isChunkStat(row: Record<string, SqlValue>): row is Record<string, SqlValue> & { received_at: number; unknown_frames: number; clock_offset_s: number | null } {
  return typeof row['received_at'] === 'number' && typeof row['unknown_frames'] === 'number' && (row['clock_offset_s'] === null || typeof row['clock_offset_s'] === 'number');
}

async function lastSyncChunks(store: Store, deviceId: number): Promise<ChunkStat[]> {
  const rows = await store.driver.all<Record<string, SqlValue>>(
    'SELECT received_at, unknown_frames, clock_offset_s FROM raw_chunks WHERE device_id = ? ORDER BY id DESC LIMIT ?',
    [deviceId, CHUNKS_LOOKED_AT],
  );
  const out: ChunkStat[] = [];
  for (const row of rows.filter(isChunkStat)) {
    const previous = out[out.length - 1];
    if (previous !== undefined && previous.receivedAt - row.received_at > SYNC_GAP_S) break;
    out.push({ receivedAt: row.received_at, unknownFrames: row.unknown_frames, clockOffsetS: row.clock_offset_s });
  }
  return out;
}

export async function syncDiagnostics(store: Store, deviceId: number): Promise<SyncDiagnostics> {
  const state = await store.getSyncState(deviceId);
  const chunks = await lastSyncChunks(store, deviceId);
  return {
    unknownFrames: chunks.length === 0 ? null : chunks.reduce((sum, chunk) => sum + chunk.unknownFrames, 0),
    missingRecords: await loadMissingRecords(store, deviceId),
    skippedParts: (await loadSkippedHistory(store, deviceId))?.parts ?? null,
    clockOffsetS: chunks.find((chunk) => chunk.clockOffsetS !== null)?.clockOffsetS ?? null,
    readPage: state?.readPage ?? null,
    writePage: state?.writePage ?? null,
    trimPage: state?.trimPage ?? null,
  };
}

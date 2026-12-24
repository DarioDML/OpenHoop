import { newestFrameTime } from './pipeline';
import { pruneSignalsBefore } from './signals';
import { ChunkIntegrityError } from './store/chunkCodec';
import type { SqlDriver, SqlValue, Store } from './store/types';

export interface RawPruneResult {
  chunks: number;
  frames: number;
  signals: number;
}

const CHUNK_REFERENCES = ['samples_1hz', 'events', 'battery_pack_events', 'console_log', 'optical_bursts', 'imu_blocks'] as const;

const DAY_S = 86_400;

export interface PruneLimits {
  chunks: number;
  /** A step stops looking for more chunks after this long. */
  searchMs: number;
}

const STEP_LIMITS: PruneLimits = { chunks: 2_000, searchMs: 4_000 };

export interface RawPrune {
  /** Removes the next group of old chunks; true once none is left. A finished group stays removed whatever happens later. */
  step(): Promise<boolean>;
  readonly removed: Readonly<RawPruneResult>;
}

/** Statements over one day at a time, so no single one holds up the database for long. */
async function eachDay(driver: SqlDriver, table: string, deviceId: number, from: number, before: number | null, onDay: (from: number, to: number) => Promise<void>): Promise<void> {
  for (let start = from; ; ) {
    const [next] = await driver.all<{ t: number | null }>(`SELECT MIN(t) AS t FROM ${table} WHERE device_id = ? AND t >= ?`, [deviceId, start]);
    const first = next?.t ?? null;
    if (first === null || (before !== null && first >= before)) return;
    const end = before === null ? first + DAY_S : Math.min(first + DAY_S, before);
    await onDay(first, end);
    start = end;
  }
}

/**
 * Removes the band's raw bytes and the optical and motion signals before t. Readings and events decoded from a removed
 * chunk stay, without a link to it. Nothing may add chunks between the steps; start a new prune after a sync.
 *
 * The links to raw_chunks have no index, because one would cost every user about a third more storage. So the links of a
 * whole group are cleared in one pass over the readings before t, and the group is then deleted without SQLite looking
 * for links again. Rows from t on cannot point to the group: chunks they point to are kept.
 */
export function startRawPrune(store: Store, deviceId: number, t: number, limits: PruneLimits = STEP_LIMITS): RawPrune {
  const { driver } = store;
  const removed: RawPruneResult = { chunks: 0, frames: 0, signals: 0 };
  let left: number[] | null = null;

  const plan = async (): Promise<number[]> => {
    removed.signals += await driver.transaction((tx) => pruneSignalsBefore(tx, deviceId, t));
    const kept = new Set<number>();
    for (const table of CHUNK_REFERENCES) {
      await eachDay(driver, table, deviceId, t, null, async (from, to) => {
        const rows = await driver.all<{ id: number }>(`SELECT DISTINCT chunk_id AS id FROM ${table} WHERE device_id = ? AND t >= ? AND t < ? AND chunk_id IS NOT NULL`, [deviceId, from, to]);
        for (const { id } of rows) kept.add(id);
      });
    }
    return (await store.listChunkIds(deviceId)).filter((id) => !kept.has(id));
  };

  const isOld = async (id: number): Promise<boolean> => {
    try {
      const meta = await store.getChunkMeta(id);
      const newest = newestFrameTime(await store.readChunkFrames(id), meta?.restartOffsetS ?? null);
      return newest !== null && newest < t;
    } catch (error) {
      if (error instanceof ChunkIntegrityError) return false;
      throw error;
    }
  };

  const remove = async (ids: readonly number[]): Promise<void> => {
    const list = `(${ids.map(() => '?').join(', ')})`;
    for (const table of CHUNK_REFERENCES) {
      await eachDay(driver, table, deviceId, Number.MIN_SAFE_INTEGER, t, async (from, to) => {
        await driver.run(`UPDATE ${table} SET chunk_id = NULL WHERE device_id = ? AND t >= ? AND t < ? AND chunk_id IN ${list}`, [deviceId, from, to, ...ids]);
      });
    }
    await driver.transaction(
      async (tx) => {
        const [sum] = await tx.all<{ frames: number | null }>(`SELECT SUM(frame_count) AS frames FROM raw_chunks WHERE id IN ${list}`, [...ids]);
        removed.chunks += (await tx.run(`DELETE FROM raw_chunks WHERE id IN ${list}`, [...ids])).changes;
        removed.frames += sum?.frames ?? 0;
      },
      { foreignKeys: false },
    );
  };

  return {
    removed,
    async step() {
      left ??= await plan();
      const group: number[] = [];
      const started = Date.now();
      let looked = 0;
      while (looked < left.length && group.length < limits.chunks && (group.length === 0 || Date.now() - started < limits.searchMs)) {
        const id = left[looked++];
        if (id !== undefined && (await isOld(id))) group.push(id);
      }
      if (group.length > 0) await remove(group);
      left = left.slice(looked);
      return left.length === 0;
    },
  };
}

export async function pruneRawBefore(store: Store, deviceId: number, t: number, limits: PruneLimits = STEP_LIMITS): Promise<RawPruneResult> {
  const prune = startRawPrune(store, deviceId, t, limits);
  while (!(await prune.step()));
  return { ...prune.removed };
}

export interface StorageStats {
  databaseBytes: number | null;
  rawChunks: number;
  rawFrames: number;
  oldestRawAt: number | null;
}

function firstNumber(rows: readonly Record<string, SqlValue>[], column: string): number | null {
  const value = rows[0]?.[column];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export async function storageStats(driver: SqlDriver): Promise<StorageStats> {
  const pages = firstNumber(await driver.all<Record<string, SqlValue>>('PRAGMA page_count'), 'page_count');
  const size = firstNumber(await driver.all<Record<string, SqlValue>>('PRAGMA page_size'), 'page_size');
  const raw = await driver.all<Record<string, SqlValue>>('SELECT COUNT(*) AS chunks, COALESCE(SUM(frame_count), 0) AS frames, MIN(received_at) AS oldest FROM raw_chunks');
  return {
    databaseBytes: pages === null || size === null ? null : pages * size,
    rawChunks: firstNumber(raw, 'chunks') ?? 0,
    rawFrames: firstNumber(raw, 'frames') ?? 0,
    oldestRawAt: firstNumber(raw, 'oldest'),
  };
}

export interface WipeResult {
  tables: number;
}

async function linkedTablesFirst(driver: SqlDriver): Promise<string[]> {
  const tables = await driver.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid DESC");
  const links = await driver.all<{ child: string; parent: string }>(
    `SELECT DISTINCT m.name AS child, f."table" AS parent FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f
     WHERE m.type = 'table' AND m.name <> f."table"`,
  );
  const ordered: string[] = [];
  let left = tables.map((table) => table.name);
  while (left.length > 0) {
    const waiting = new Set(links.filter((link) => left.includes(link.child)).map((link) => link.parent));
    const free = left.filter((name) => !waiting.has(name));
    const next = free.length > 0 ? free : left;
    ordered.push(...next);
    left = left.filter((name) => !next.includes(name));
  }
  return ordered;
}

// Every table is emptied in one transaction. For each row that is deleted SQLite looks for rows that still point to it, and that link has no index:
// a table is emptied only after the tables that point to it, or a long history takes hours.
export async function wipeAllData(driver: SqlDriver): Promise<WipeResult> {
  const tables = await linkedTablesFirst(driver);
  await driver.transaction(async (tx) => {
    await tx.exec('PRAGMA defer_foreign_keys = ON');
    for (const name of tables) await tx.run(`DELETE FROM "${name.replace(/"/g, '""')}"`);
  });
  return { tables: tables.length };
}

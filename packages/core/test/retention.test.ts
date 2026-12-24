import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { itemAt } from '@openhoop/protocol/guards';
import { SCHEMA_VERSION, exportJson, openStore, pruneRawBefore, rebuildFromRaw, startRawPrune, storageStats, wipeAllData } from '../src/index';
import type { DeviceRow, SampleRow, SqlDriver, Store, SyncStateRow } from '../src/index';
import { openStrictDriver } from './strictDriver';
import { decodeRow, simulateDays, toFrame } from './sampleFactory';

const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA:BB:CC', name: 'Band', model: '5.0', firmware: '50.43.2.0', serial: 'SN1', ownerSince: null, configSnapshot: null };
const CHUNK_S = 3_600;

function syncState(deviceId: number): SyncStateRow {
  return { deviceId, lastEndToken: null, lastSyncAt: 1, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null };
}

describe('raw data retention', () => {
  let store: Store;
  let deviceId: number;
  let rows: SampleRow[];

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
    rows = simulateDays(deviceId, { days: 1 }).slice(0, 4 * CHUNK_S);
    for (let from = 0; from < rows.length; from += CHUNK_S) {
      const frames = rows.slice(from, from + CHUNK_S).map((row, i) => toFrame(row, from + i));
      const stored = frames.map((frame) => decodeRow(deviceId, frame)).filter((row): row is SampleRow => row !== null);
      await store.commitChunk({ deviceId, endToken: null, frames, clockOffsetS: 0, receivedAt: 1_000 + from }, stored, {
        events: [],
        console: [],
        unknownFrames: 0,
        syncState: syncState(deviceId),
      });
    }
  });
  afterEach(async () => {
    await store.driver.close();
  });

  const at = (index: number): number => itemAt(rows, index).t;

  it('counts the raw chunks and frames and reports a database size', async () => {
    const stats = await storageStats(store.driver);
    expect(stats.rawChunks).toBe(4);
    expect(stats.rawFrames).toBe(rows.length);
    expect(stats.oldestRawAt).toBe(1_000);
    expect(stats.databaseBytes).toBeGreaterThan(0);
  });

  it('removes only chunks whose frames are all older than the cut-off, and keeps every reading', async () => {
    const before = await store.sampleRange(deviceId);
    const pruned = await pruneRawBefore(store, deviceId, at(2 * CHUNK_S + 10));
    expect(pruned).toEqual({ chunks: 2, frames: 2 * CHUNK_S, signals: 0 });
    expect(await store.listChunkIds(deviceId)).toHaveLength(2);
    expect(await store.sampleRange(deviceId)).toEqual(before);
    const [orphan] = await store.samplesBetween(deviceId, at(0), at(0) + 1);
    expect(orphan?.chunkId).toBeNull();
    expect(await pruneRawBefore(store, deviceId, at(2 * CHUNK_S + 10))).toEqual({ chunks: 0, frames: 0, signals: 0 });
  });

  it('keeps the chunks it already removed when it is stopped halfway, and goes on from there', async () => {
    const before = await store.sampleRange(deviceId);
    let deletes = 0;
    const failing: Store = {
      ...store,
      driver: {
        ...store.driver,
        transaction: (fn, options) =>
          store.driver.transaction(
            (tx) =>
              fn({
                ...tx,
                run: (sql, params) => {
                  if (sql.startsWith('DELETE FROM raw_chunks') && ++deletes === 2) throw new Error('app closed');
                  return tx.run(sql, params);
                },
              }),
            options,
          ),
      },
    };
    const cut = at(3 * CHUNK_S + 10);
    const oneAtATime = { chunks: 1, searchMs: 60_000 };
    await expect(pruneRawBefore(failing, deviceId, cut, oneAtATime)).rejects.toThrow('app closed');
    expect(await store.listChunkIds(deviceId)).toHaveLength(3);
    expect(await pruneRawBefore(store, deviceId, cut, oneAtATime)).toEqual({ chunks: 2, frames: 2 * CHUNK_S, signals: 0 });
    expect(await store.listChunkIds(deviceId)).toHaveLength(1);
    expect(await store.sampleRange(deviceId)).toEqual(before);
  });

  it('removes at least one chunk per step, however little time there is', async () => {
    const prune = startRawPrune(store, deviceId, at(2 * CHUNK_S + 10), { chunks: 100, searchMs: 0 });
    expect(await prune.step()).toBe(false);
    expect(prune.removed.chunks).toBe(1);
    expect(await prune.step()).toBe(true);
    expect(prune.removed).toEqual({ chunks: 2, frames: 2 * CHUNK_S, signals: 0 });
  });

  it('leaves no link to a removed chunk in any table, and the schema and the foreign keys as they were', async () => {
    const [chunkId] = await store.listChunkIds(deviceId);
    if (chunkId === undefined) throw new Error('no chunk');
    const t = at(5);
    await store.driver.run('INSERT INTO events (device_id, t, event, name, payload_hex, chunk_id) VALUES (?, ?, 1, ?, ?, ?)', [deviceId, t, 'x', '00', chunkId]);
    await store.driver.run('INSERT INTO battery_pack_events (device_id, t, event, name, payload_hex, chunk_id) VALUES (?, ?, 1, ?, ?, ?)', [deviceId, t, 'x', '00', chunkId]);
    await store.driver.run('INSERT INTO console_log (device_id, t, sequence, text, chunk_id) VALUES (?, ?, 1, ?, ?)', [deviceId, t, 'x', chunkId]);
    const schema = await store.driver.all('SELECT * FROM sqlite_master ORDER BY name');
    expect((await pruneRawBefore(store, deviceId, at(2 * CHUNK_S + 10))).chunks).toBe(2);
    expect(await store.driver.all('PRAGMA foreign_key_check')).toEqual([]);
    expect(await store.driver.all('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
    expect(await store.driver.all('SELECT * FROM sqlite_master ORDER BY name')).toEqual(schema);
    expect(await store.driver.all('SELECT (SELECT COUNT(*) FROM events) AS events, (SELECT COUNT(*) FROM battery_pack_events) AS pack, (SELECT COUNT(*) FROM console_log) AS lines')).toEqual([
      { events: 1, pack: 1, lines: 1 },
    ]);
  });

  it('keeps an old chunk that a newer reading or signal still points to', async () => {
    const [first, second] = await store.listChunkIds(deviceId);
    const cut = at(2 * CHUNK_S + 10);
    await store.driver.run('INSERT INTO events (device_id, t, event, name, payload_hex, chunk_id) VALUES (?, ?, 1, ?, ?, ?)', [deviceId, cut + 60, 'x', '00', first ?? 0]);
    await store.driver.run('INSERT INTO imu_blocks (device_id, t, data, chunk_id) VALUES (?, ?, ?, ?)', [deviceId, cut + 60, Uint8Array.of(1), second ?? 0]);
    expect((await pruneRawBefore(store, deviceId, cut)).chunks).toBe(0);
    expect(await store.driver.all('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('keeps history whose raw bytes were pruned when the rest is rebuilt from raw', async () => {
    const before = await store.sampleRange(deviceId);
    await pruneRawBefore(store, deviceId, at(CHUNK_S + 5));
    const rebuilt = await rebuildFromRaw(store, deviceId);
    expect(rebuilt.chunks).toBe(3);
    expect(await store.sampleRange(deviceId)).toEqual(before);
  });

  it('keeps every reading when a surviving chunk overlaps the time of a pruned one', async () => {
    const overlap = simulateDays(deviceId, { days: 1 }).slice(0, 200);
    const fresh = await openStore(openStrictDriver());
    const id = (await fresh.upsertDevice({ ...DEVICE, bleId: 'DD:EE:FF' })).id;
    const own = overlap.map((row) => ({ ...row, deviceId: id }));
    const commit = async (from: number, to: number, received: number): Promise<void> => {
      const frames = own.slice(from, to).map((row, i) => toFrame(row, from + i));
      const stored = frames.map((frame) => decodeRow(id, frame)).filter((row): row is SampleRow => row !== null);
      await fresh.commitChunk({ deviceId: id, endToken: null, frames, clockOffsetS: 0, receivedAt: received }, stored, {
        events: [],
        console: [],
        unknownFrames: 0,
        syncState: syncState(id),
      });
    };
    await commit(0, 100, 10);
    await commit(50, 200, 20);
    const before = await fresh.sampleRange(id);
    expect(await pruneRawBefore(fresh, id, itemAt(own, 150).t)).toEqual({ chunks: 1, frames: 100, signals: 0 });
    await rebuildFromRaw(fresh, id);
    expect(await fresh.sampleRange(id)).toEqual(before);
    await fresh.driver.close();
  });

  it('exports a table as JSON objects with the same columns as the CSV', async () => {
    const parsed: unknown = JSON.parse(await exportJson(store, 'devices'));
    expect(parsed).toEqual([{ id: deviceId, ble_id: 'AA:BB:CC', name: 'Band', model: '5.0', firmware: '50.43.2.0', serial: 'SN1', owner_since: null, config_snapshot: null }]);
  });

  it('empties every table and keeps the schema version', async () => {
    await store.setSetting('user.data', '{"name":"A"}');
    await store.insertSamples([{ ...itemAt(rows, 0), source: 'live', chunkId: null }]);
    const result = await wipeAllData(store.driver);
    const tables = await store.driver.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
    expect(result.tables).toBe(tables.length);
    for (const { name } of tables) {
      const [count] = await store.driver.all<{ n: number }>(`SELECT COUNT(*) AS n FROM "${name}"`);
      expect({ name, n: count?.n }).toEqual({ name, n: 0 });
    }
    const [version] = await store.driver.all<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(await store.listDevices()).toEqual([]);
    expect(await store.getSetting('user.data')).toBeNull();
  });

  it('empties the tables that point to another table before that table, whatever tables exist', async () => {
    const statements: string[] = [];
    const watched: SqlDriver = {
      ...store.driver,
      transaction: (fn) => store.driver.transaction((tx) => fn({ ...tx, run: (sql, params) => (statements.push(sql), tx.run(sql, params)) })),
    };
    await store.driver.exec('CREATE TABLE added_later (id INTEGER PRIMARY KEY, up INTEGER REFERENCES added_later(id), chunk_id INTEGER REFERENCES raw_chunks(id))');
    await store.driver.exec('CREATE TABLE a_parent_made_last (id INTEGER PRIMARY KEY); ALTER TABLE added_later ADD COLUMN late INTEGER REFERENCES a_parent_made_last(id)');
    await wipeAllData(watched);
    const emptied = statements.flatMap((sql) => /^DELETE FROM "(.+)"$/.exec(sql)?.[1] ?? []);
    const links = await store.driver.all<{ child: string; parent: string }>(
      `SELECT DISTINCT m.name AS child, f."table" AS parent FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND m.name <> f."table"`,
    );
    expect(links.filter((link) => link.parent === 'raw_chunks').map((link) => link.child).sort()).toEqual(
      ['added_later', 'battery_pack_events', 'console_log', 'events', 'imu_blocks', 'optical_bursts', 'samples_1hz'],
    );
    expect(links.filter((link) => emptied.indexOf(link.child) > emptied.indexOf(link.parent))).toEqual([]);
    expect(emptied).toContain('raw_chunks');
  });

  it('wipes the stored band signal strength with everything else', async () => {
    await store.setSetting('band.signal.AA:BB:CC', '{"rssi":-61,"at":1,"source":"pairing"}');
    await wipeAllData(store.driver);
    expect(await store.getSetting('band.signal.AA:BB:CC')).toBeNull();
  });
});

import { mkdtempSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BackupError, SCHEMA_VERSION, attachBackup, copyBackup, copySchemaVersion, inspectBackup, loadTzTimeline, markBackup, openStore, rebindDevice, summarizeDatabase, tzTimelineKey } from '../src/index';
import type { SqlDriver } from '../src/index';
import { MIGRATIONS, migrate } from '../src/store/migrations';
import { openNodeDriver } from '../src/node/index';

const DAY_T = 1_700_000_000;

let dir: string;
const open: SqlDriver[] = [];

function track(driver: SqlDriver): SqlDriver {
  open.push(driver);
  return driver;
}

async function closeAll(): Promise<void> {
  for (const driver of open.splice(0)) await driver.close();
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'openhoop-backup-'));
});

afterEach(async () => {
  await closeAll();
  rmSync(dir, { recursive: true, force: true });
});

async function seed(driver: SqlDriver): Promise<void> {
  await driver.run("INSERT INTO devices (id, ble_id, name, model, owner_since) VALUES (1, 'AA:00:00:00:00:01', 'Band', 'MG', 1000), (2, 'sim:1', 'Demo', NULL, 1000)");
  await driver.run("INSERT INTO daily_metrics (device_id, day, record) VALUES (1, '2026-01-10', '{}'), (1, '2026-01-12', '{}'), (2, '2025-01-01', '{}')");
  await driver.run('INSERT INTO sync_state (device_id, last_sync_at) VALUES (1, ?), (2, 10)', [DAY_T]);
  await driver.run("INSERT INTO settings (key, value) VALUES ('ui.dataSource', 'band'), ('band.bleId', 'AA:00:00:00:00:01')");
  await driver.run("INSERT INTO samples_1hz (device_id, t, source, hr) VALUES (1, ?, 'history', 60)", [DAY_T]);
}

async function makeSource(name: string, version: number, options: { userVersion?: number; fill?: boolean; extra?: string } = {}): Promise<string> {
  const path = join(dir, name);
  const driver = openNodeDriver(path);
  await migrate(driver, version);
  if (options.fill !== false) await seed(driver);
  if (options.extra !== undefined) await driver.exec(options.extra);
  if (options.userVersion !== undefined) await driver.exec(`PRAGMA user_version = ${options.userVersion}`);
  await driver.exec('PRAGMA journal_mode = DELETE');
  await driver.close();
  return path;
}

async function attached(path: string, target = ':memory:'): Promise<SqlDriver> {
  const driver = track(openNodeDriver(target));
  await attachBackup(driver, 'source', path, '');
  return driver;
}

async function problemOf(work: Promise<unknown>): Promise<string> {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof BackupError)) throw new Error(`expected a BackupError, got ${String(error)}`);
  return error.problem;
}

describe('inspectBackup', () => {
  it('says what a backup holds, without the demo band and without changing it', async () => {
    const path = await makeSource('a.db', SCHEMA_VERSION);
    const before = statSync(path).size;
    const driver = await attached(path);
    expect(await inspectBackup(driver, 'source')).toEqual({
      version: SCHEMA_VERSION,
      demo: false,
      days: 2,
      workouts: 0,
      firstDay: '2026-01-10',
      lastDay: '2026-01-12',
      lastSyncAt: DAY_T,
      madeAt: null,
      installId: null,
      bandBleId: 'AA:00:00:00:00:01',
    });
    expect(statSync(path).size).toBe(before);
  });

  it('counts the demo days of a backup made in demo mode', async () => {
    const path = await makeSource('demo.db', SCHEMA_VERSION, { extra: "UPDATE settings SET value = 'demo' WHERE key = 'ui.dataSource'" });
    expect(await inspectBackup(await attached(path), 'source')).toMatchObject({ demo: true, days: 1, firstDay: '2025-01-01', lastSyncAt: 10 });
  });

  it('reads when the backup was made', async () => {
    const path = await makeSource('made.db', SCHEMA_VERSION);
    const writer = await attached(path);
    await markBackup(writer, 'source', 1_800_000_000, 'ab'.repeat(16));
    await markBackup(writer, 'source', 1_800_000_100, 'cd'.repeat(16));
    await closeAll();
    expect(await inspectBackup(await attached(path), 'source')).toMatchObject({ madeAt: 1_800_000_100, installId: 'cd'.repeat(16) });
  });

  it('refuses an install id that is not its own random hex, and ignores one read from a file', async () => {
    const path = await makeSource('install.db', SCHEMA_VERSION, { extra: "INSERT INTO settings (key, value) VALUES ('backup.installId', 'not-hex')" });
    const writer = await attached(path);
    await expect(markBackup(writer, 'source', 1, "x'; DROP TABLE devices; --")).rejects.toThrow('install id');
    expect(await inspectBackup(writer, 'source')).toMatchObject({ installId: null });
  });

  it.each(MIGRATIONS.map((_, i) => i + 1))('recognises version %i by its tables when the file says version 0', async (version) => {
    const path = await makeSource('old.db', version, { userVersion: 0 });
    expect(await inspectBackup(await attached(path), 'source')).toMatchObject({ version, days: 2 });
  });

  it('refuses a database from a newer app', async () => {
    const path = await makeSource('new.db', SCHEMA_VERSION, { userVersion: SCHEMA_VERSION + 1, extra: 'CREATE TABLE later (id INTEGER)' });
    expect(await problemOf(inspectBackup(await attached(path), 'source'))).toBe('too-new');
  });

  it('refuses a version number that does not fit the tables', async () => {
    const path = await makeSource('lie.db', SCHEMA_VERSION - 1, { userVersion: SCHEMA_VERSION });
    expect(await problemOf(inspectBackup(await attached(path), 'source'))).toBe('not-openhoop');
  });

  it.each([
    ['a trigger', 'CREATE TRIGGER surprise AFTER INSERT ON settings BEGIN DELETE FROM devices; END'],
    ['a view', 'CREATE VIEW surprise AS SELECT 1 AS one'],
    ['an extra table', 'CREATE TABLE surprise (id INTEGER)'],
    ['an extra column', 'ALTER TABLE devices ADD COLUMN surprise TEXT'],
    ['a missing index', 'DROP INDEX daily_metrics_day'],
  ])('refuses %s', async (_name, extra) => {
    const path = await makeSource('odd.db', SCHEMA_VERSION, { extra });
    expect(await problemOf(inspectBackup(await attached(path), 'source'))).toBe('not-openhoop');
    await closeAll();
    const zero = await makeSource('odd0.db', SCHEMA_VERSION, { extra, userVersion: 0 });
    expect(await problemOf(inspectBackup(await attached(zero), 'source'))).toBe('not-openhoop');
  });

  it('refuses a database of another app and an empty one', async () => {
    const other = join(dir, 'other.db');
    const driver = openNodeDriver(other);
    await driver.exec('CREATE TABLE notes (id INTEGER); PRAGMA user_version = 40; PRAGMA journal_mode = DELETE');
    await driver.close();
    expect(await problemOf(inspectBackup(await attached(other), 'source'))).toBe('not-openhoop');
    await closeAll();
    const empty = join(dir, 'empty.db');
    writeFileSync(empty, '');
    expect(await problemOf(inspectBackup(await attached(empty), 'source'))).toBe('not-openhoop');
  });

  it('refuses a file that was cut short', async () => {
    const path = await makeSource('cut.db', SCHEMA_VERSION);
    truncateSync(path, Math.floor(statSync(path).size / 2));
    expect(await problemOf(attached(path))).toBe('damaged');
  });

  it('refuses a file that is not a database and stays usable', async () => {
    const path = join(dir, 'noise.db');
    writeFileSync(path, Uint8Array.from({ length: 8192 }, (_, i) => (i * 37 + 11) & 0xff));
    const driver = track(openNodeDriver(':memory:'));
    expect(await problemOf(attachBackup(driver, 'source', path, 'a passphrase'))).toBe('wrong-key');
    await attachBackup(driver, 'source', await makeSource('good.db', SCHEMA_VERSION), '');
    expect(await inspectBackup(driver, 'source')).toMatchObject({ days: 2 });
  });

  it('refuses a schema name that is not a plain identifier', async () => {
    await expect(inspectBackup(track(openNodeDriver(':memory:')), 'x; DROP TABLE devices')).rejects.toThrow('schema name');
  });
});

async function dump(driver: SqlDriver, schema: string): Promise<Record<string, unknown>> {
  const tables = await driver.all<{ name: string }>(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' ORDER BY name`);
  const out: Record<string, unknown> = {};
  for (const { name } of tables) out[name] = await driver.all(`SELECT * FROM ${schema}."${name}"`);
  return out;
}

describe('summarizeDatabase', () => {
  it('counts the workouts that were not deleted, of the real band only', async () => {
    const path = await makeSource('sum.db', SCHEMA_VERSION, {
      extra: `INSERT INTO activities (device_id, source, type, start, end, created_at, updated_at) VALUES (1, 'manual', 'run', 100, 200, 1, 1), (1, 'manual', 'run', 300, 400, 1, 1), (2, 'manual', 'run', 300, 400, 1, 1);
              INSERT INTO activities (device_id, source, type, start, end, created_at, updated_at, deleted_at) VALUES (1, 'manual', 'run', 500, 600, 1, 1, 7)`,
    });
    const driver = track(openNodeDriver(path));
    expect(await summarizeDatabase(driver)).toMatchObject({ version: SCHEMA_VERSION, days: 2, workouts: 2, lastDay: '2026-01-12' });
  });

  it('counts no workouts in a database from before they existed', async () => {
    const driver = track(openNodeDriver(await makeSource('v5.db', 5)));
    expect(await summarizeDatabase(driver)).toMatchObject({ version: 5, workouts: 0, days: 2 });
  });
});

describe('copyBackup', () => {
  it('copies every table and the counters behind automatic ids', async () => {
    const path = await makeSource('full.db', SCHEMA_VERSION, {
      extra: `INSERT INTO strength_exercises (id, name, muscle, created_at) VALUES (7, 'Press', 'chest', 1);
              INSERT INTO strength_exercises (id, name, muscle, created_at) VALUES (9, 'Row', 'back', 1);
              DELETE FROM strength_exercises WHERE id = 9;
              INSERT INTO settings (key, value) VALUES ('${tzTimelineKey(1)}', '[[0,3600]]');
              INSERT INTO lab_results (biomarker, unit, value, day, created_at) VALUES ('ldl', 'mg/dL', 100, '2026-01-11', 5)`,
    });
    const target = join(dir, 'target.db');
    const driver = await attached(path, target);
    const progress: [number, number][] = [];
    await copyBackup(driver, 'source', SCHEMA_VERSION, (done, total) => progress.push([done, total]));
    const total = progress.length - 1;
    expect(progress).toEqual(Array.from({ length: total + 1 }, (_, done) => [done, total]));
    expect(await dump(driver, 'main')).toEqual(await dump(driver, 'source'));
    expect(await driver.all("SELECT seq FROM main.sqlite_sequence WHERE name = 'strength_exercises'")).toEqual([{ seq: 9 }]);
    await closeAll();
    const store = await openStore(track(openNodeDriver(target)));
    expect((await store.listDevices()).map((row) => row.bleId).sort()).toEqual(['AA:00:00:00:00:01', 'sim:1']);
    expect(await store.getSetting('band.bleId')).toBe('AA:00:00:00:00:01');
    expect(await loadTzTimeline(store, 1)).toEqual([{ from: 0, offsetS: 3_600 }]);
  });

  it.each([1, 5, 12, 18])('migrates a backup of version %i to this version', async (version) => {
    const path = await makeSource('older.db', version, { userVersion: 0 });
    const target = join(dir, `target-${version}.db`);
    const driver = await attached(path, target);
    await copyBackup(driver, 'source', version);
    await closeAll();
    const reopened = track(openNodeDriver(target));
    expect(await reopened.all('PRAGMA user_version')).toEqual([{ user_version: SCHEMA_VERSION }]);
    const store = await openStore(reopened);
    expect(await store.sampleRange(1)).toMatchObject({ first: DAY_T, last: DAY_T });
  });

  it('refuses rows that break the rules of a table', async () => {
    const path = await makeSource('broken.db', SCHEMA_VERSION, { extra: "PRAGMA ignore_check_constraints = ON; UPDATE devices SET model = 'other' WHERE id = 1" });
    expect(await problemOf(copyBackup(await attached(path, join(dir, 't1.db')), 'source', SCHEMA_VERSION))).toBe('damaged');
  });

  it('refuses rows that point at nothing', async () => {
    const path = await makeSource('loose.db', SCHEMA_VERSION, { extra: 'PRAGMA foreign_keys = OFF; DELETE FROM devices WHERE id = 1' });
    const driver = await attached(path, join(dir, 't2.db'));
    expect(await problemOf(copyBackup(driver, 'source', SCHEMA_VERSION))).toBe('damaged');
    expect(await driver.all('SELECT COUNT(*) AS n FROM main.daily_metrics')).toEqual([{ n: 0 }]);
  });

  it('refuses an impossible version', async () => {
    const path = await makeSource('v.db', SCHEMA_VERSION);
    const driver = await attached(path);
    expect(await problemOf(copyBackup(driver, 'source', SCHEMA_VERSION + 1))).toBe('not-openhoop');
    expect(await problemOf(copyBackup(driver, 'source', 0))).toBe('not-openhoop');
  });
});

describe('rebindDevice', () => {
  it('gives a restored band its id on this phone and keeps its rows', async () => {
    const path = await makeSource('re.db', SCHEMA_VERSION);
    const driver = track(openNodeDriver(path));
    expect(await rebindDevice(driver, 1, 'new-id')).toBe(true);
    expect(await driver.all("SELECT id FROM devices WHERE ble_id = 'new-id'")).toEqual([{ id: 1 }]);
    expect(await driver.all('SELECT COUNT(*) AS n FROM daily_metrics WHERE device_id = 1')).toEqual([{ n: 2 }]);
  });

  it('does not take an id another band already has, or an empty one', async () => {
    const path = await makeSource('re2.db', SCHEMA_VERSION);
    const driver = track(openNodeDriver(path));
    expect(await rebindDevice(driver, 1, 'sim:1')).toBe(false);
    expect(await rebindDevice(driver, 1, '')).toBe(false);
    expect(await rebindDevice(driver, 99, 'x')).toBe(false);
  });
});

describe('a sealed copy', () => {
  it('keeps the schema version of the database it came from', async () => {
    const source = track(openNodeDriver(join(dir, 'main.db')));
    await migrate(source);
    await seed(source);
    const copy = await makeSource('copy.db', SCHEMA_VERSION, { userVersion: 0, fill: false });
    await source.run('ATTACH DATABASE ? AS backup KEY ?', [copy, '']);
    await copySchemaVersion(source, 'backup');
    await markBackup(source, 'backup', 1_800_000_000, 'ab'.repeat(16));
    expect(await source.all('PRAGMA backup.user_version')).toEqual([{ user_version: SCHEMA_VERSION }]);
    expect(await source.all("SELECT value FROM main.settings WHERE key = 'backup.madeAt'")).toEqual([]);
  });
});

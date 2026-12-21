import { SCHEMA_VERSION, migrate } from './store/migrations';
import type { SqlDriver } from './store/types';

export type BackupProblem = 'wrong-key' | 'not-openhoop' | 'too-new' | 'damaged';

export class BackupError extends Error {
  constructor(
    readonly problem: BackupProblem,
    options?: { cause?: unknown },
  ) {
    super(`This backup cannot be used: ${problem}`, options);
    this.name = 'BackupError';
  }
}

export interface BackupContents {
  version: number;
  demo: boolean;
  days: number;
  workouts: number;
  firstDay: string | null;
  lastDay: string | null;
  lastSyncAt: number | null;
  madeAt: number | null;
  /** The random id of the install that made the copy; null for a plain export. */
  installId: string | null;
  bandBleId: string | null;
}

export const BACKUP_MADE_AT_KEY = 'backup.madeAt';
export const BACKUP_INSTALL_KEY = 'backup.installId';
const INSTALL_ID = /^[0-9a-f]{32}$/;
export const BAND_BLE_ID_KEY = 'band.bleId';
export const DATA_SOURCE_KEY = 'ui.dataSource';

const SCHEMA_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SIM_PREFIX = 'sim:';
const CORE_TABLES = ['devices', 'raw_chunks', 'samples_1hz', 'daily_metrics', 'settings'] as const;

function checkedSchema(schema: string): string {
  if (!SCHEMA_NAME.test(schema)) throw new Error(`Invalid schema name: ${schema}`);
  return schema;
}

function quoted(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

async function asDamaged<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError('damaged', { cause: error });
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The path and the key are bound, so neither is ever part of the SQL text. An empty key opens a plain database. */
export async function attachBackup(driver: SqlDriver, schema: string, path: string, key: string): Promise<void> {
  const name = checkedSchema(schema);
  try {
    await driver.run(`ATTACH DATABASE ? AS ${name} KEY ?`, [path, key]);
    try {
      await driver.all(`SELECT COUNT(*) AS n FROM ${name}.sqlite_master`);
    } catch (error) {
      await driver.exec(`DETACH DATABASE ${name}`);
      throw error;
    }
  } catch (error) {
    if (/not a database/i.test(messageOf(error))) throw new BackupError('wrong-key', { cause: error });
    if (/malformed/i.test(messageOf(error))) throw new BackupError('damaged', { cause: error });
    throw error;
  }
}

type Column = { name: string; type: string; notnull: number; pk: number };

async function columnsOf(driver: SqlDriver, schema: string, table: string): Promise<Column[]> {
  return driver.all<Column>('SELECT name, type, "notnull", pk FROM pragma_table_info(?, ?) ORDER BY cid', [table, schema]);
}

async function schemaShape(driver: SqlDriver, schema: string): Promise<string> {
  const objects = await driver.all<{ type: string; name: string; tbl_name: string; stored: number }>(
    `SELECT type, name, tbl_name, rootpage > 0 AS stored FROM ${schema}.sqlite_master WHERE substr(name, 1, 7) <> 'sqlite_' ORDER BY type, name`,
  );
  const lines: string[] = [];
  for (const item of objects) {
    const columns =
      item.type === 'table'
        ? (await columnsOf(driver, schema, item.name)).map((c) => `${c.name} ${c.type} ${c.notnull} ${c.pk}`)
        : item.type === 'index'
          ? (await driver.all<{ name: string | null }>('SELECT name FROM pragma_index_info(?, ?) ORDER BY seqno', [item.name, schema])).map((c) => c.name ?? '')
          : [];
    lines.push(JSON.stringify([item.type, item.name, item.tbl_name, item.stored, columns]));
  }
  return lines.join('\n');
}

async function claimedVersion(driver: SqlDriver, schema: string): Promise<number> {
  const rows = await driver.all<{ user_version: number }>(`PRAGMA ${schema}.user_version`);
  const version = rows[0]?.user_version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 0) throw new BackupError('not-openhoop');
  return version;
}

async function checkIntegrity(driver: SqlDriver, schema: string): Promise<void> {
  const cipher = await driver.all(`PRAGMA ${schema}.cipher_integrity_check`);
  if (cipher.length > 0) throw new BackupError('damaged');
  const rows = await driver.all<{ quick_check: string }>(`PRAGMA ${schema}.quick_check(1)`);
  if (rows.length !== 1 || rows[0]?.quick_check !== 'ok') throw new BackupError('damaged');
}

/** Exports made before the schema version was copied say version 0, so their version is read from their tables. The scratch database must be empty and is left migrated. */
async function matchVersion(scratch: SqlDriver, schema: string): Promise<number> {
  const claimed = await claimedVersion(scratch, schema);
  const tables = new Set((await scratch.all<{ name: string }>(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table'`)).map((row) => row.name));
  if (!CORE_TABLES.every((name) => tables.has(name))) throw new BackupError('not-openhoop');
  if (claimed > SCHEMA_VERSION) throw new BackupError('too-new');
  const found = await schemaShape(scratch, schema);
  if (claimed >= 1) {
    await migrate(scratch, claimed);
    if ((await schemaShape(scratch, 'main')) === found) return claimed;
    throw new BackupError('not-openhoop');
  }
  for (let version = 1; version <= SCHEMA_VERSION; version++) {
    await migrate(scratch, version);
    if ((await schemaShape(scratch, 'main')) === found) return version;
  }
  throw new BackupError('not-openhoop');
}

function dayOrNull(value: string | null | undefined): string | null {
  return typeof value === 'string' && DAY.test(value) ? value : null;
}

function unixOrNull(value: number | string | null | undefined): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function readContents(driver: SqlDriver, schema: string, version: number): Promise<BackupContents> {
  const rows = await driver.all<{ key: string; value: string }>(`SELECT key, value FROM ${schema}.settings WHERE key IN (?, ?, ?, ?)`, [
    BACKUP_MADE_AT_KEY,
    BACKUP_INSTALL_KEY,
    BAND_BLE_ID_KEY,
    DATA_SOURCE_KEY,
  ]);
  const settings = new Map(rows.map((row) => [row.key, row.value]));
  const demo = settings.get(DATA_SOURCE_KEY) !== 'band';
  const source = `JOIN ${schema}.devices d ON d.id = x.device_id WHERE (substr(d.ble_id, 1, ${SIM_PREFIX.length}) = '${SIM_PREFIX}') = ${demo ? 1 : 0}`;
  const [days] = await driver.all<{ days: number; first_day: string | null; last_day: string | null }>(
    `SELECT COUNT(DISTINCT x.day) AS days, MIN(x.day) AS first_day, MAX(x.day) AS last_day FROM ${schema}.daily_metrics x ${source}`,
  );
  const [sync] = await driver.all<{ at: number | null }>(`SELECT MAX(x.last_sync_at) AS at FROM ${schema}.sync_state x ${source}`);
  const hasActivities = (await driver.all(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name = 'activities'`)).length > 0;
  const [activities] = hasActivities ? await driver.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${schema}.activities x ${source} AND x.deleted_at IS NULL`) : [];
  const bleId = settings.get(BAND_BLE_ID_KEY);
  return {
    version,
    demo,
    days: days?.days ?? 0,
    workouts: activities?.n ?? 0,
    firstDay: dayOrNull(days?.first_day),
    lastDay: dayOrNull(days?.last_day),
    lastSyncAt: unixOrNull(sync?.at),
    madeAt: unixOrNull(settings.get(BACKUP_MADE_AT_KEY)),
    installId: INSTALL_ID.test(settings.get(BACKUP_INSTALL_KEY) ?? '') ? (settings.get(BACKUP_INSTALL_KEY) ?? null) : null,
    bandBleId: bleId === undefined || bleId === '' ? null : bleId,
  };
}

/** What a database of this app holds, for the one in use as much as for a backup. */
export async function summarizeDatabase(driver: SqlDriver, schema = 'main'): Promise<BackupContents> {
  const name = checkedSchema(schema);
  return readContents(driver, name, await claimedVersion(driver, name));
}

/** Reads an attached backup without changing it. The scratch database must be empty. */
export async function inspectBackup(scratch: SqlDriver, schema: string): Promise<BackupContents> {
  const name = checkedSchema(schema);
  return asDamaged(async () => {
    await checkIntegrity(scratch, name);
    return readContents(scratch, name, await matchVersion(scratch, name));
  });
}

async function copyRows(target: SqlDriver, schema: string, onProgress: (done: number, total: number) => void): Promise<void> {
  await target.exec('PRAGMA foreign_keys = OFF');
  await target.transaction(async (tx) => {
    const tables = await tx.all<{ name: string }>("SELECT name FROM main.sqlite_master WHERE type = 'table' AND substr(name, 1, 7) <> 'sqlite_' ORDER BY name");
    for (const [index, { name }] of tables.entries()) {
      onProgress(index, tables.length);
      const columns = (await columnsOf(tx, 'main', name)).map((column) => quoted(column.name)).join(', ');
      await tx.run(`INSERT INTO main.${quoted(name)} (${columns}) SELECT ${columns} FROM ${schema}.${quoted(name)}`);
    }
    const sequences = await tx.all(`SELECT name FROM ${schema}.sqlite_master WHERE name = 'sqlite_sequence'`);
    if (sequences.length > 0) {
      await tx.exec('DELETE FROM main.sqlite_sequence');
      await tx.run(
        `INSERT INTO main.sqlite_sequence (name, seq) SELECT s.name, s.seq FROM ${schema}.sqlite_sequence s
         WHERE s.name IN (SELECT m.name FROM main.sqlite_master m WHERE m.type = 'table')`,
      );
    }
    if ((await tx.all('PRAGMA main.foreign_key_check')).length > 0) throw new BackupError('damaged');
    onProgress(tables.length, tables.length);
  });
  await target.exec('PRAGMA foreign_keys = ON');
}

function isBadData(error: unknown): boolean {
  return !(error instanceof BackupError) && /constraint|malformed|not a database/i.test(messageOf(error));
}

/**
 * Fills an empty database from an attached backup. The tables come from this app's own migrations and only rows are
 * copied, so nothing in the file's schema is ever run.
 */
export async function copyBackup(target: SqlDriver, schema: string, version: number, onProgress: (done: number, total: number) => void = () => undefined): Promise<void> {
  const name = checkedSchema(schema);
  if (!Number.isInteger(version) || version < 1 || version > SCHEMA_VERSION) throw new BackupError('not-openhoop');
  await migrate(target, version);
  try {
    await copyRows(target, name, onProgress);
  } catch (error) {
    throw isBadData(error) ? new BackupError('damaged', { cause: error }) : error;
  }
  await migrate(target);
  await checkIntegrity(target, 'main');
}

/** Writes when the copy was made and by which install, so a restore can tell this phone from another. */
export async function markBackup(driver: SqlDriver, schema: string, madeAtS: number, installId: string): Promise<void> {
  if (!INSTALL_ID.test(installId)) throw new Error('Invalid install id');
  const sql = `INSERT INTO ${checkedSchema(schema)}.settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
  await driver.run(sql, [BACKUP_MADE_AT_KEY, String(madeAtS)]);
  await driver.run(sql, [BACKUP_INSTALL_KEY, installId]);
}

/** The same band has another Bluetooth id on another phone; its history stays with the row it already has. */
export async function rebindDevice(driver: SqlDriver, deviceId: number, bleId: string): Promise<boolean> {
  if (bleId === '') return false;
  const result = await driver.run('UPDATE devices SET ble_id = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM devices WHERE ble_id = ?)', [bleId, deviceId, bleId]);
  return result.changes === 1;
}

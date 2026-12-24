import { SCHEMA_VERSION, openStore, type SqlDriver, type SqlValue } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FIRST_DATABASE, STAGING_DATABASE, type DatabaseFolder } from '@/data/backup/databaseFiles';
import type { RestoreHost } from '@/data/backup/restore';

export const OLD_BAND = 'AA:00:00:00:00:01';
export const NEW_BAND = 'AA:00:00:00:00:02';

export class Crash extends Error {
  constructor(step: number) {
    super(`crash at step ${step}`);
    this.name = 'Crash';
  }
}

/** 'crash' kills the process: nothing after it runs, not even clean-up. 'error' is one failing call in a process that goes on. */
export interface Fault {
  kind: 'crash' | 'error';
  step: number;
  message?: string;
}

class FaultPoint {
  steps = 0;
  dead = false;
  log: string[] = [];

  constructor(private readonly fault: Fault | null) {}

  pass(label: string): void {
    if (this.dead) throw new Crash(this.steps);
    this.steps += 1;
    this.log.push(label);
    if (this.fault === null || this.steps !== this.fault.step) return;
    if (this.fault.kind === 'crash') {
      this.dead = true;
      throw new Crash(this.steps);
    }
    throw new Error(this.fault.message ?? `failed at ${label}`);
  }
}

function faulty(driver: SqlDriver, point: FaultPoint, label: string): SqlDriver {
  const wrap = (inner: SqlDriver): SqlDriver => ({
    async exec(sql) {
      point.pass(`${label}.exec`);
      await inner.exec(sql);
    },
    async run(sql, params) {
      point.pass(`${label}.run`);
      return inner.run(sql, params);
    },
    all<T extends Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]> {
      if (point.dead) return Promise.reject(new Crash(point.steps));
      return inner.all<T>(sql, params);
    },
    transaction: (fn) => inner.transaction((tx) => fn(wrap(tx))),
    async close() {
      point.pass(`${label}.close`);
      await inner.close();
    },
  });
  return wrap(driver);
}

export interface TestPhone {
  dir: string;
  folder: DatabaseFolder;
  host: RestoreHost;
  point: FaultPoint;
  current: SqlDriver;
  /** Ends the process: every open database is closed as the system would. */
  die(): Promise<void>;
  dispose(): Promise<void>;
}

export async function seedBand(driver: SqlDriver, bleId: string, days: readonly string[]): Promise<void> {
  await driver.run("INSERT INTO devices (id, ble_id, name, model, owner_since, serial) VALUES (1, ?, 'Band', 'MG', 1000, 'S-1')", [bleId]);
  for (const day of days) await driver.run("INSERT INTO daily_metrics (device_id, day, record) VALUES (1, ?, '{}')", [day]);
  await driver.run('INSERT INTO sync_state (device_id, last_sync_at) VALUES (1, 1700000000)');
  await driver.run("INSERT INTO settings (key, value) VALUES ('ui.dataSource', 'band'), ('band.bleId', ?)", [bleId]);
}

export function realFolder(dir: string, point: FaultPoint | null = null): DatabaseFolder {
  return {
    names: () => readdirSync(dir),
    remove: (name) => {
      point?.pass(`remove ${name}`);
      rmSync(join(dir, name), { force: true });
    },
    rename: (from, to) => {
      point?.pass('rename');
      if (existsSync(join(dir, to))) throw new Error('the new name is taken');
      renameSync(join(dir, from), join(dir, to));
    },
  };
}

/** Test files need not survive a power cut, and syncing each one to disk makes the tests slow. */
function quick(path: string): SqlDriver {
  const driver = openNodeDriver(path);
  void driver.exec('PRAGMA synchronous = OFF');
  return driver;
}

let template: Uint8Array | null = null;

async function freshDatabase(path: string): Promise<SqlDriver> {
  if (template === null) {
    const driver = quick(path);
    await openStore(driver);
    await driver.exec('PRAGMA journal_mode = DELETE');
    await driver.close();
    template = readFileSync(path);
  } else {
    writeFileSync(path, template);
  }
  return quick(path);
}

export async function makePhone(fault: Fault | null = null): Promise<TestPhone> {
  const dir = mkdtempSync(join(tmpdir(), 'openhoop-restore-'));
  const faultPoint = new FaultPoint(fault);
  const open: SqlDriver[] = [];
  const track = (driver: SqlDriver): SqlDriver => {
    open.push(driver);
    return driver;
  };
  const first = track(await freshDatabase(join(dir, FIRST_DATABASE)));
  await seedBand(first, OLD_BAND, ['2026-02-01']);
  const folder = realFolder(dir, faultPoint);
  const phone: { current: SqlDriver } = { current: first };
  const host: RestoreHost = {
    folder,
    openScratch: async () => {
      faultPoint.pass('openScratch');
      return faulty(track(openNodeDriver(':memory:')), faultPoint, 'scratch');
    },
    openStaging: async () => {
      faultPoint.pass('openStaging');
      const driver = track(quick(join(dir, STAGING_DATABASE)));
      await driver.exec('PRAGMA journal_mode = DELETE');
      return faulty(driver, faultPoint, 'staging');
    },
    storeKey: async () => faultPoint.pass('storeKey'),
    quiesce: async () => faultPoint.pass('quiesce'),
    closeCurrent: async () => {
      faultPoint.pass('closeCurrent');
      await phone.current.close();
    },
    reopenCurrent: async () => {
      faultPoint.pass('reopenCurrent');
      phone.current = track(quick(join(dir, FIRST_DATABASE)));
    },
    restart: async () => faultPoint.pass('restart'),
  };
  const die = async (): Promise<void> => {
    for (const driver of open.splice(0)) await driver.close().catch(() => undefined);
  };
  return {
    dir,
    folder,
    host,
    point: faultPoint,
    get current() {
      return phone.current;
    },
    die,
    dispose: async () => {
      await die();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** A database file of its own, as an export leaves it. */
export async function makeBackup(dir: string, options: { name?: string; userVersion?: number; days?: readonly string[]; bleId?: string } = {}): Promise<string> {
  const path = join(dir, options.name ?? 'picked');
  const driver = await freshDatabase(path);
  await seedBand(driver, options.bleId ?? NEW_BAND, options.days ?? ['2026-01-10', '2026-01-11', '2026-01-12']);
  await driver.exec(`PRAGMA user_version = ${options.userVersion ?? SCHEMA_VERSION}`);
  await driver.exec('PRAGMA journal_mode = DELETE');
  await driver.close();
  return path;
}

export async function bandOf(driver: SqlDriver): Promise<string | null> {
  const rows = await driver.all<{ value: string }>("SELECT value FROM settings WHERE key = 'band.bleId'");
  return rows[0]?.value ?? null;
}

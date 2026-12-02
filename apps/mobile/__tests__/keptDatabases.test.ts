import { SCHEMA_VERSION, openStore } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openNewest, type DatabaseFolder } from '@/data/backup/databaseFiles';
import {
  KEEP_KEY,
  MAX_KEPT,
  keepAside,
  keptOn,
  parseKeep,
  planKeeping,
  removeAllKept,
  removeKept,
  serializeKeep,
  settleAfterOpen,
  type KeepItem,
  type KeptShelf,
} from '@/data/backup/keptDatabases';
import { restoreFrom } from '@/data/backup/restore';

import { Crash, makeBackup, makePhone, realFolder, type TestPhone } from './support/restoreHost';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

const DAY = '2027-01-15';
const WAL = Buffer.from('a log that belongs to the old database');
const SHM = Buffer.from('its index');

interface TestShelf extends KeptShelf {
  dir: string;
  taken: string[];
  /** After a crash nothing in the same process runs any more. */
  dead(): boolean;
}

/** A shelf whose n-th move ends the process ('crash') or fails once ('error'). */
function shelfAt(databaseDir: string, dir: string, fault: { kind: 'crash' | 'error'; at: number } | null = null): TestShelf {
  let moves = 0;
  let dead = false;
  const taken: string[] = [];
  return {
    dir,
    taken,
    dead: () => dead,
    names: () => (existsSync(dir) ? readdirSync(dir) : []),
    bytes: (name) => statSync(join(dir, name)).size,
    remove: (name) => rmSync(join(dir, name), { force: true }),
    take: async (from, as) => {
      if (dead) throw new Crash(moves);
      moves += 1;
      if (fault !== null && moves === fault.at) {
        if (fault.kind === 'crash') dead = true;
        throw fault.kind === 'crash' ? new Crash(moves) : new Error('the disk said no');
      }
      mkdirSync(dir, { recursive: true });
      if (existsSync(join(dir, as))) throw new Error('The kept name is taken');
      renameSync(join(databaseDir, from), join(dir, as));
      taken.push(as);
    },
  };
}

const dirs: string[] = [];
const phones: TestPhone[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'openhoop-kept-'));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const phone of phones.splice(0)) await phone.dispose();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('planning what to keep', () => {
  it('names every database by today, one after the other on the same day', () => {
    expect(planKeeping(['openhoop.db', 'openhoop.db-wal', 'openhoop-staging.db'], [], DAY)).toEqual([{ from: 'openhoop.db', as: 'openhoop-kept-2027-01-15.db' }]);
    expect(planKeeping(['openhoop.db'], ['openhoop-kept-2027-01-15.db', 'openhoop-kept-2027-01-15.db-wal'], DAY)).toEqual([
      { from: 'openhoop.db', as: 'openhoop-kept-2027-01-15-2.db' },
    ]);
    expect(planKeeping(['openhoop.db', 'openhoop-r1.db'], [], DAY)).toEqual([
      { from: 'openhoop-r1.db', as: 'openhoop-kept-2027-01-15.db' },
      { from: 'openhoop.db', as: 'openhoop-kept-2027-01-15-2.db' },
    ]);
  });

  it(`keeps at most ${MAX_KEPT}`, () => {
    expect(planKeeping(['openhoop.db'], ['openhoop-kept-2026-11-01.db'], DAY)).toHaveLength(1);
    expect(planKeeping(['openhoop.db'], ['openhoop-kept-2026-11-01.db', 'openhoop-kept-2026-12-01.db'], DAY)).toBeNull();
    expect(planKeeping(['openhoop.db', 'openhoop-r1.db'], ['openhoop-kept-2026-11-01.db'], DAY)).toBeNull();
    expect(planKeeping(['openhoop.db'], ['openhoop-kept-2026-11-01.db-wal', 'stray.txt'], DAY)).toHaveLength(1);
  });

  it('refuses a day that is not a date', () => {
    expect(planKeeping(['openhoop.db'], [], '../x')).toBeNull();
  });

  it('reads back only plans that name a database and a kept name', () => {
    const plan: KeepItem[] = [{ from: 'openhoop.db', as: 'openhoop-kept-2027-01-15.db' }];
    expect(parseKeep(serializeKeep(plan))).toEqual(plan);
    expect(parseKeep('')).toEqual([]);
    expect(parseKeep(null)).toEqual([]);
    expect(parseKeep('../../secret>openhoop-kept-2027-01-15.db;openhoop.db>../escape.db;openhoop.db>a>b')).toEqual([]);
  });
});

describe('the kept list', () => {
  it('lists kept databases newest first with the size of their logs, and nothing else', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'openhoop-kept-2026-11-01.db'), Buffer.alloc(100));
    writeFileSync(join(dir, 'openhoop-kept-2026-12-01.db'), Buffer.alloc(200));
    writeFileSync(join(dir, 'openhoop-kept-2026-12-01.db-wal'), Buffer.alloc(50));
    writeFileSync(join(dir, 'stray.txt'), 'x');
    expect(keptOn(shelfAt(tempDir(), dir))).toEqual([
      { name: 'openhoop-kept-2026-12-01.db', day: '2026-12-01', bytes: 250 },
      { name: 'openhoop-kept-2026-11-01.db', day: '2026-11-01', bytes: 100 },
    ]);
  });

  it('removes one only by its kept name, with its logs', () => {
    const dir = tempDir();
    const shelf = shelfAt(tempDir(), dir);
    for (const name of ['openhoop-kept-2026-12-01.db', 'openhoop-kept-2026-12-01.db-wal', 'openhoop-kept-2026-12-01.db-shm', 'openhoop-kept-2026-11-01.db']) writeFileSync(join(dir, name), 'x');
    expect(removeKept(shelf, '../openhoop.db')).toBe(false);
    expect(removeKept(shelf, 'openhoop-kept-2026-12-01.db-wal')).toBe(false);
    expect(removeKept(shelf, 'openhoop-kept-2026-12-01.db')).toBe(true);
    expect(shelf.names()).toEqual(['openhoop-kept-2026-11-01.db']);
    removeAllKept(shelf);
    expect(shelf.names()).toEqual([]);
  });
});

describe('moving a database aside', () => {
  function oldDatabase(dir: string): void {
    writeFileSync(join(dir, 'openhoop.db'), Buffer.alloc(4_096, 1));
    writeFileSync(join(dir, 'openhoop.db-wal'), WAL);
    writeFileSync(join(dir, 'openhoop.db-shm'), SHM);
    writeFileSync(join(dir, 'openhoop-r1.db'), Buffer.alloc(4_096, 2));
  }
  const PLAN: KeepItem[] = [{ from: 'openhoop.db', as: 'openhoop-kept-2027-01-15.db' }];

  it('moves the logs first and the database last, unchanged', async () => {
    const dir = tempDir();
    oldDatabase(dir);
    const shelf = shelfAt(dir, join(dir, 'openhoop-kept'));
    expect(await keepAside(realFolder(dir), shelf, PLAN, 'openhoop-r1.db')).toEqual([]);
    expect(shelf.taken).toEqual(['openhoop-kept-2027-01-15.db-wal', 'openhoop-kept-2027-01-15.db-shm', 'openhoop-kept-2027-01-15.db']);
    expect(readFileSync(join(shelf.dir, 'openhoop-kept-2027-01-15.db-wal'))).toEqual(WAL);
    expect(readdirSync(dir).sort()).toEqual(['openhoop-kept', 'openhoop-r1.db']);
  });

  it('never moves the database in use or a newer one', async () => {
    const dir = tempDir();
    oldDatabase(dir);
    const shelf = shelfAt(dir, join(dir, 'openhoop-kept'));
    await keepAside(realFolder(dir), shelf, PLAN, 'openhoop.db');
    await keepAside(realFolder(dir), shelf, [{ from: 'openhoop-r1.db', as: 'openhoop-kept-2027-01-15.db' }], 'openhoop.db');
    expect(shelf.taken).toEqual([]);
  });

  it('leaves a database that failed to move where it is, and does not remove it with the other old ones', async () => {
    const dir = tempDir();
    oldDatabase(dir);
    writeFileSync(join(dir, 'openhoop-r1.db'), Buffer.alloc(4_096, 2));
    writeFileSync(join(dir, 'openhoop-r2.db'), Buffer.alloc(4_096, 3));
    const failing = shelfAt(dir, join(dir, 'openhoop-kept'), { kind: 'error', at: 1 });
    const settled = await settleAfterOpen(realFolder(dir), failing, 'openhoop-r2.db', PLAN, null, null, true);
    expect(settled.left).toEqual(PLAN);
    expect(readdirSync(dir).sort()).toEqual(['openhoop-r2.db', 'openhoop.db', 'openhoop.db-shm', 'openhoop.db-wal']);
    const next = await settleAfterOpen(realFolder(dir), shelfAt(dir, join(dir, 'openhoop-kept')), 'openhoop-r2.db', settled.left, null, null, true);
    expect(next.left).toEqual([]);
    expect(readdirSync(dir).sort()).toEqual(['openhoop-kept', 'openhoop-r2.db']);
  });
});

describe('a restore over a database that could not be opened', () => {
  /** A folder that stops working once the process crashed. */
  function until(folder: DatabaseFolder, shelf: TestShelf): DatabaseFolder {
    const alive = (): void => {
      if (shelf.dead()) throw new Crash(0);
    };
    return {
      names: () => (alive(), folder.names()),
      remove: (name) => (alive(), folder.remove(name)),
      rename: (from, to) => (alive(), folder.rename(from, to)),
    };
  }

  /** What the app does on a start: open the newest database, read the plan, move, then remove what may go. */
  async function start(phone: TestPhone, shelf: TestShelf): Promise<{ name: string; left: KeepItem[] }> {
    const folder = until(realFolder(phone.dir), shelf);
    const { name, opened, undone } = await openNewest(folder, async (file) => {
      const driver = openNodeDriver(join(phone.dir, file));
      await driver.all('SELECT COUNT(*) AS n FROM sqlite_master');
      return driver;
    });
    try {
      const store = await openStore(opened);
      const plan = parseKeep(await store.getSetting(KEEP_KEY));
      const { left } = await settleAfterOpen(folder, shelf, name, plan, undone, null, true);
      if (shelf.dead()) throw new Crash(0);
      if (plan.length > 0) await store.setSetting(KEEP_KEY, serializeKeep(left));
      return { name, left };
    } finally {
      await opened.close();
    }
  }

  async function restoredOverUnreadable(): Promise<{ phone: TestPhone; oldBytes: Buffer }> {
    const phone = await makePhone();
    phones.push(phone);
    const sources = tempDir();
    const source = await makeBackup(sources);
    await phone.current.close();
    const oldBytes = readFileSync(join(phone.dir, 'openhoop.db'));
    writeFileSync(join(phone.dir, 'openhoop.db-wal'), WAL);
    writeFileSync(join(phone.dir, 'openhoop.db-shm'), SHM);
    const plan = planKeeping(phone.folder.names(), [], DAY);
    if (plan === null) throw new Error('expected a plan');
    await restoreFrom(phone.host, {
      source: { path: source, key: '' },
      version: SCHEMA_VERSION,
      patch: async () => ({ set: { [KEEP_KEY]: serializeKeep(plan) }, clearPrefixes: [] }),
      onProgress: () => undefined,
      onCommitted: () => undefined,
    });
    await phone.die();
    return { phone, oldBytes };
  }

  it('keeps the old database and its logs aside on the next start instead of deleting them', async () => {
    const { phone, oldBytes } = await restoredOverUnreadable();
    const shelf = shelfAt(phone.dir, join(phone.dir, 'openhoop-kept'));
    expect(await start(phone, shelf)).toEqual({ name: 'openhoop-r1.db', left: [] });
    expect(readFileSync(join(shelf.dir, 'openhoop-kept-2027-01-15.db'))).toEqual(oldBytes);
    expect(readFileSync(join(shelf.dir, 'openhoop-kept-2027-01-15.db-wal'))).toEqual(WAL);
    expect(readFileSync(join(shelf.dir, 'openhoop-kept-2027-01-15.db-shm'))).toEqual(SHM);
    expect(readdirSync(phone.dir).filter((name) => name.startsWith('openhoop.db'))).toEqual([]);
    expect(keptOn(shelf)).toEqual([{ name: 'openhoop-kept-2027-01-15.db', day: DAY, bytes: oldBytes.length + WAL.length + SHM.length }]);
    expect(await start(phone, shelf)).toEqual({ name: 'openhoop-r1.db', left: [] });
    expect(keptOn(shelf)).toHaveLength(1);
  });

  it.each([1, 2, 3])('finishes the move on the start after a crash at move %i, and loses no file', async (at) => {
    const { phone, oldBytes } = await restoredOverUnreadable();
    const shelfDir = join(phone.dir, 'openhoop-kept');
    await expect(start(phone, shelfAt(phone.dir, shelfDir, { kind: 'crash', at }))).rejects.toBeInstanceOf(Crash);
    const shelf = shelfAt(phone.dir, shelfDir);
    expect(await start(phone, shelf)).toEqual({ name: 'openhoop-r1.db', left: [] });
    expect(readFileSync(join(shelfDir, 'openhoop-kept-2027-01-15.db'))).toEqual(oldBytes);
    expect(readFileSync(join(shelfDir, 'openhoop-kept-2027-01-15.db-wal'))).toEqual(WAL);
    expect(readFileSync(join(shelfDir, 'openhoop-kept-2027-01-15.db-shm'))).toEqual(SHM);
    expect(readdirSync(phone.dir).sort()).toEqual(['openhoop-kept', 'openhoop-r1.db']);
  });
});

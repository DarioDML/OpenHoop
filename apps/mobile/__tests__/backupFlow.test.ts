import { SCHEMA_VERSION, openStore, summarizeDatabase, type SqlDriver } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { mkdtempSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BackupFlow, backupFileName, type BackupHost, type SaveResult } from '@/data/backup/flow';
import { KEEP_KEY } from '@/data/backup/keptDatabases';
import { RESTORED_KEY } from '@/data/backup/settings';
import { MAX_DATABASE_BYTES, ZipLimitError, type SourceKind } from '@/data/backup/source';
import { IDLE_BACKUP, REPLACE_ALL_DATA, type BackupFile, type BackupState, type CopySummary, type KeptDatabase, type PickedFile } from '@/data/backup/state';
import { EXPORT_SQL } from '@/data/backup/write';
import { DatabaseKeyNotKeptError } from '@/data/databaseKey';

import { NEW_BAND, OLD_BAND, makeBackup, makePhone, type Fault, type TestPhone } from './support/restoreHost';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

const GOOD = 'correct horse battery';
const THIS_INSTALL = 'ab'.repeat(16);
const OTHER_INSTALL = 'cd'.repeat(16);
const ROOM = 10 * 1024 ** 3;

interface Bench {
  phone: TestPhone;
  flow: BackupFlow;
  states: BackupState[];
  removed: string[];
  events: string[];
  picks: (PickedFile | null | Error)[];
  noted: CopySummary[];
  free: number;
  saveResult: SaveResult | Error;
  shareError: Error | null;
  current: string | null;
  executed: string[];
  exportError: Error | null;
  unzipped: PickedFile | null | Error;
  unzipLimits: number[];
  install: string;
  /** False while the database in use could not be opened. */
  open: boolean;
  shelf: string[];
  kept: KeptDatabase[];
  keptCopies: (PickedFile | Error)[];
  publishedKept: KeptDatabase[][];
  last(): BackupState;
}

let sources: string;
const benches: Bench[] = [];

beforeEach(() => {
  sources = mkdtempSync(join(tmpdir(), 'openhoop-flow-'));
});

afterEach(async () => {
  for (const bench of benches.splice(0)) await bench.phone.dispose();
  rmSync(sources, { recursive: true, force: true });
});

function picked(path: string, kind: SourceKind = 'plain', bytes = statSync(path).size): PickedFile {
  return { name: 'openhoop.db', path, folderUri: `file://${path}-folder`, bytes, kind };
}

async function benchWith(fault: Fault | null = null): Promise<Bench> {
  const phone = await makePhone(fault);
  const events: string[] = [];
  const bench: Bench = {
    phone,
    flow: undefined as never,
    states: [],
    removed: [],
    events,
    picks: [],
    noted: [],
    free: ROOM,
    saveResult: 'saved',
    shareError: null,
    current: OLD_BAND,
    executed: [],
    exportError: null,
    unzipped: null,
    unzipLimits: [],
    install: THIS_INSTALL,
    open: true,
    shelf: [],
    kept: [],
    keptCopies: [],
    publishedKept: [],
    last: () => bench.states.at(-1) ?? IDLE_BACKUP,
  };
  const driver: SqlDriver = {
    ...phone.current,
    exec: async (sql) => {
      bench.executed.push(sql);
      if (sql !== EXPORT_SQL) return phone.current.exec(sql);
      if (bench.exportError !== null) throw bench.exportError;
      await phone.current.exec('CREATE TABLE backup.settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    },
    run: async (sql, params) => {
      bench.executed.push(sql);
      return phone.current.run(sql, params);
    },
  };
  const host: BackupHost = {
    driver: () => (bench.open ? driver : null),
    exclusive: async (task) => {
      events.push('exclusive');
      return task();
    },
    settle: async () => void events.push('settle'),
    files: {
      create: (name) => ({ path: join(sources, name), folderUri: `file://${name}-folder` }),
      bytes: (path) => statSync(path).size,
      pick: async () => {
        const next = bench.picks.shift() ?? null;
        if (next instanceof Error) throw next;
        return next;
      },
      unzip: async (_file, maxBytes) => {
        bench.unzipLimits.push(maxBytes);
        if (bench.unzipped instanceof Error) throw bench.unzipped;
        return bench.unzipped;
      },
      save: async () => {
        if (bench.saveResult instanceof Error) throw bench.saveResult;
        return bench.saveResult;
      },
      share: async () => {
        if (bench.shareError !== null) throw bench.shareError;
      },
      remove: (uri) => void bench.removed.push(uri),
      freeBytes: () => bench.free,
    },
    restore: phone.host,
    databaseBytes: async () => 1_000,
    summary: async () => summarizeDatabase(phone.current),
    currentBleId: async () => bench.current,
    installId: async () => bench.install,
    deviceKey: async () => '',
    kept: {
      list: () => bench.kept,
      shelfNames: () => bench.shelf,
      remove: (name) => {
        const before = bench.kept.length;
        bench.kept = bench.kept.filter((kept) => kept.name !== name);
        return bench.kept.length < before;
      },
      copy: async () => {
        const next = bench.keptCopies.shift();
        if (next === undefined || next instanceof Error) throw next ?? new Error('no copy');
        return next;
      },
      publish: (kept) => void bench.publishedKept.push(kept),
    },
    acceptRestoreUndone: async () => void events.push('acceptRestoreUndone'),
    noteBackup: async (copy) => void bench.noted.push(copy),
    clearRestored: async () => void events.push('clearRestored'),
    setReminder: async (on) => {
      events.push(`reminder ${on}`);
      return true;
    },
    nowS: () => 1_800_000_000,
    today: () => '2027-01-15',
    publish: (state) => void bench.states.push(state),
  };
  bench.flow = new BackupFlow(host);
  benches.push(bench);
  return bench;
}

function madeFile(bench: Bench): BackupFile {
  const { copy } = bench.last();
  if (copy.kind !== 'made') throw new Error(`expected a made copy, got ${copy.kind}`);
  return copy.file;
}

async function toConfirm(bench: Bench, path: string, kind: SourceKind = 'plain'): Promise<void> {
  bench.picks.push(picked(path, kind));
  await bench.flow.choose();
  await bench.flow.inspect(kind === 'plain' ? null : GOOD);
  expect(bench.last().restore.kind).toBe('confirm');
}

describe('making a copy', () => {
  it('makes one file with the date in its name, says what it holds and waits for it to be saved', async () => {
    const bench = await benchWith();
    await bench.flow.make(GOOD, GOOD);
    expect(bench.states.map((state) => state.copy)).toEqual([
      { kind: 'making', days: 0 },
      { kind: 'making', days: 1 },
      expect.objectContaining({ kind: 'made', saved: false }),
    ]);
    expect(madeFile(bench)).toMatchObject({ name: 'openhoop-backup-2027-01-15.ohbackup', madeAt: 1_800_000_000, contents: { days: 1, firstDay: '2026-02-01', lastDay: '2026-02-01', workouts: 0 } });
    expect(bench.noted).toEqual([]);
    expect(bench.executed.join('\n')).not.toContain(GOOD);
    expect(JSON.stringify(bench.states)).not.toContain(GOOD);
  });

  it.each([
    ['short', 'short', 'short'],
    ['simple', 'aaaaaaaaaaaaaa', 'aaaaaaaaaaaaaa'],
    ['different', GOOD, `${GOOD}!`],
  ] as const)('says the passphrase is %s and does nothing', async (problem, first, second) => {
    const bench = await benchWith();
    await bench.flow.make(first, second);
    expect(bench.states).toEqual([{ ...IDLE_BACKUP, copyProblem: problem }]);
    expect(bench.executed).toEqual([]);
  });

  it('says when the phone has no room', async () => {
    const bench = await benchWith();
    bench.free = 1_000;
    await bench.flow.make(GOOD, GOOD);
    expect(bench.last()).toMatchObject({ copy: { kind: 'idle' }, copyProblem: 'no-room' });
    expect(bench.executed).toEqual([]);
  });

  it('removes what was written when it fails', async () => {
    const bench = await benchWith();
    bench.exportError = new Error('database or disk is full');
    await bench.flow.make(GOOD, GOOD);
    expect(bench.last()).toMatchObject({ copy: { kind: 'idle' }, copyProblem: 'cannot-make' });
    expect(bench.removed).toEqual(['file://openhoop-backup-2027-01-15.ohbackup-folder']);
  });

  it('counts as the last copy only once it was saved, with what it held', async () => {
    const bench = await benchWith();
    await bench.flow.make(GOOD, GOOD);
    bench.saveResult = 'cancelled';
    await bench.flow.save();
    expect(bench.noted).toEqual([]);
    bench.saveResult = 'failed';
    await bench.flow.save();
    expect(bench.last()).toMatchObject({ copy: { kind: 'made', saved: false }, copyProblem: 'cannot-save' });
    bench.saveResult = new Error('permission revoked');
    await bench.flow.save();
    expect(bench.last().copyProblem).toBe('cannot-save');
    bench.saveResult = 'saved';
    await bench.flow.save();
    expect(bench.noted).toEqual([{ madeAt: 1_800_000_000, bytes: madeFile(bench).bytes, days: 1, firstDay: '2026-02-01', lastDay: '2026-02-01' }]);
    expect(bench.last()).toMatchObject({ copy: { kind: 'made', saved: true }, copyProblem: null });
  });

  it('can be shared, which never counts as saved since the sheet does not say where it went', async () => {
    const bench = await benchWith();
    await bench.flow.make(GOOD, GOOD);
    bench.shareError = new Error('not available');
    await bench.flow.share();
    expect(bench.last().copyProblem).toBe('cannot-share');
    expect(bench.noted).toEqual([]);
    bench.shareError = null;
    await bench.flow.share();
    expect(bench.noted).toEqual([]);
    expect(bench.last()).toMatchObject({ copy: { kind: 'made', saved: false, shared: true }, copyProblem: null });
    bench.saveResult = 'saved';
    await bench.flow.save();
    expect(bench.noted).toHaveLength(1);
    expect(bench.last()).toMatchObject({ copy: { kind: 'made', saved: true, shared: true } });
  });

  it('removes the file when the wearer is done with it, and the older one when a new one is made', async () => {
    const bench = await benchWith();
    await bench.flow.make(GOOD, GOOD);
    rmSync(madeFile(bench).path);
    await bench.flow.make(GOOD, GOOD);
    expect(bench.last().copyProblem).toBeNull();
    expect(bench.removed).toEqual(['file://openhoop-backup-2027-01-15.ohbackup-folder']);
    bench.flow.discardCopy();
    expect(bench.removed).toHaveLength(2);
    expect(bench.last().copy).toEqual({ kind: 'idle' });
  });

  it('has nothing to save before a copy was made', async () => {
    const bench = await benchWith();
    await bench.flow.save();
    await bench.flow.share();
    expect(bench.states).toEqual([]);
  });

  it('names a file safely whatever the day looks like', () => {
    expect(backupFileName('2027-01-15')).toBe('openhoop-backup-2027-01-15.ohbackup');
    expect(backupFileName('../../x')).toBe('openhoop-backup-copy.ohbackup');
  });

  it('stores the reminder choice', async () => {
    const bench = await benchWith();
    expect(await bench.flow.setReminder(true)).toBe(true);
    expect(bench.events).toEqual(['reminder true']);
  });
});

describe('restoring', () => {
  it('shows what a copy holds next to what this phone holds before it can replace anything', async () => {
    const bench = await benchWith();
    await toConfirm(bench, await makeBackup(sources));
    expect(bench.last().restore).toMatchObject({
      kind: 'confirm',
      pairAgain: true,
      contents: { days: 3, workouts: 0, firstDay: '2026-01-10', lastDay: '2026-01-12', lastSyncAt: 1_700_000_000, version: SCHEMA_VERSION },
      current: { days: 1, firstDay: '2026-02-01', lastDay: '2026-02-01', workouts: 0 },
    });
    expect(bench.phone.folder.names().filter((name) => name.endsWith('.db'))).toEqual(['openhoop.db']);
  });

  it('checks a copy without changing anything', async () => {
    const bench = await benchWith();
    const path = await makeBackup(sources);
    await toConfirm(bench, path);
    bench.flow.cancelRestore();
    expect(bench.last().restore).toEqual({ kind: 'idle' });
    expect(bench.removed).toEqual([`file://${path}-folder`]);
    expect(bench.phone.point.log).not.toContain('openStaging');
  });

  async function copyFrom(install: string | null): Promise<string> {
    const path = await makeBackup(sources, { name: `copy-${install ?? 'none'}` });
    const driver = openNodeDriver(path);
    if (install !== null) await driver.run("INSERT INTO settings (key, value) VALUES ('backup.installId', ?), ('backup.madeAt', '1799000000')", [install]);
    await driver.run("INSERT INTO settings (key, value) VALUES ('alarm.armed.1', '{}'), ('notifications.state', '{\"pending\":[]}')");
    await driver.exec('PRAGMA journal_mode = DELETE');
    await driver.close();
    return path;
  }

  async function restoredSettings(bench: Bench): Promise<Record<string, string>> {
    await bench.phone.die();
    const restored = openNodeDriver(join(bench.phone.dir, 'openhoop-r1.db'));
    const rows = await restored.all<{ key: string; value: string }>('SELECT key, value FROM settings');
    await restored.close();
    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
  }

  describe('over a database that could not be opened', () => {
    it('writes into the restored database which files to keep aside on the next start, named by date', async () => {
      const bench = await benchWith();
      await toConfirm(bench, await makeBackup(sources));
      bench.open = false;
      await bench.flow.restore(null, REPLACE_ALL_DATA);
      expect(bench.last().restore).toEqual({ kind: 'restarting' });
      expect((await restoredSettings(bench))[KEEP_KEY]).toBe('openhoop.db>openhoop-kept-2027-01-15.db');
    });

    it('refuses with a clear reason, and changes nothing, when two are already kept', async () => {
      const bench = await benchWith();
      await toConfirm(bench, await makeBackup(sources));
      bench.open = false;
      bench.shelf = ['openhoop-kept-2026-11-01.db', 'openhoop-kept-2026-12-01.db'];
      await bench.flow.restore(null, REPLACE_ALL_DATA);
      expect(bench.last()).toMatchObject({ restore: { kind: 'confirm' }, restoreProblem: 'kept-full' });
      expect(bench.phone.point.log).not.toContain('openStaging');
      expect(bench.phone.folder.names().filter((name) => name.endsWith('.db'))).toEqual(['openhoop.db']);
    });

    it('keeps nothing aside over a database that opened, even when the copy carries an old plan', async () => {
      const bench = await benchWith();
      const path = await makeBackup(sources, { name: 'with-plan' });
      const driver = openNodeDriver(path);
      await driver.run('INSERT INTO settings (key, value) VALUES (?, ?)', [KEEP_KEY, 'openhoop.db>openhoop-kept-2026-01-01.db']);
      await driver.exec('PRAGMA journal_mode = DELETE');
      await driver.close();
      await toConfirm(bench, path);
      await bench.flow.restore(null, REPLACE_ALL_DATA);
      expect((await restoredSettings(bench))[KEEP_KEY]).toBe('');
    });
  });

  describe('a kept database', () => {
    const KEPT: KeptDatabase = { name: 'openhoop-kept-2026-12-01.db', day: '2026-12-01', bytes: 4_096 };

    async function keptCopy(): Promise<PickedFile> {
      const path = await makeBackup(sources, { name: 'kept-copy', days: ['2026-11-28', '2026-11-29'] });
      return { name: KEPT.name, path, folderUri: `file://${path}-folder`, bytes: statSync(path).size, kind: 'kept' };
    }

    it('opens a copy of it with this phone key and shows the same comparison, changing nothing', async () => {
      const bench = await benchWith();
      bench.kept = [KEPT];
      bench.keptCopies.push(await keptCopy());
      await bench.flow.tryKept(KEPT.name);
      expect(bench.last().restore).toMatchObject({ kind: 'confirm', otherPhone: false, contents: { days: 2 }, current: { days: 1 } });
      expect(bench.phone.point.log).not.toContain('openStaging');
      expect(bench.kept).toEqual([KEPT]);
    });

    it('puts it back without a passphrase and leaves the kept file to the wearer', async () => {
      const bench = await benchWith();
      bench.kept = [KEPT];
      const copy = await keptCopy();
      bench.keptCopies.push(copy);
      await bench.flow.tryKept(KEPT.name);
      await bench.flow.restore(null, REPLACE_ALL_DATA);
      expect(bench.last().restore).toEqual({ kind: 'restarting' });
      expect(bench.removed).toEqual([copy.folderUri]);
      expect(bench.kept).toEqual([KEPT]);
    });

    it('says it still does not open, and nothing changed', async () => {
      const bench = await benchWith();
      bench.kept = [KEPT];
      const path = join(sources, 'broken.db');
      writeFileSync(path, Buffer.alloc(8_192, 7));
      bench.keptCopies.push({ name: KEPT.name, path, folderUri: `file://${path}-folder`, bytes: 8_192, kind: 'kept' });
      await bench.flow.tryKept(KEPT.name);
      expect(bench.last()).toMatchObject({ restore: { kind: 'chosen' }, restoreProblem: 'still-unreadable' });
      expect(bench.kept).toEqual([KEPT]);
    });

    it('says when it cannot be copied or there is no room for the copy', async () => {
      const bench = await benchWith();
      await bench.flow.tryKept('openhoop-kept-2020-01-01.db');
      expect(bench.last().restoreProblem).toBe('cannot-read');
      bench.kept = [KEPT];
      bench.keptCopies.push(new Error('gone'));
      await bench.flow.tryKept(KEPT.name);
      expect(bench.last()).toMatchObject({ restore: { kind: 'idle' }, restoreProblem: 'cannot-read' });
      bench.free = 0;
      await bench.flow.tryKept(KEPT.name);
      expect(bench.last().restoreProblem).toBe('no-room');
    });

    it('is deleted only when asked, and the list is shown again', async () => {
      const bench = await benchWith();
      bench.kept = [KEPT];
      expect(await bench.flow.deleteKept(KEPT.name)).toBe(true);
      expect(bench.publishedKept).toEqual([[]]);
      expect(await bench.flow.deleteKept(KEPT.name)).toBe(false);
    });
  });

  it('keeps the pairing and the phone state of a copy this install made of a band it already used', async () => {
    const bench = await benchWith();
    bench.current = NEW_BAND;
    await toConfirm(bench, await copyFrom(THIS_INSTALL), 'encrypted');
    expect(bench.last().restore).toMatchObject({ kind: 'confirm', pairAgain: false, otherPhone: false });
    await bench.flow.restore(GOOD, REPLACE_ALL_DATA);
    const settings = await restoredSettings(bench);
    expect(settings['alarm.armed.1']).toBe('{}');
    expect(settings['notifications.state']).toBe('{"pending":[]}');
    expect(settings['backup.installId']).toBe('');
  });

  it('treats a copy from another install as another phone, even with the same Bluetooth id', async () => {
    const bench = await benchWith();
    bench.current = NEW_BAND;
    await toConfirm(bench, await copyFrom(OTHER_INSTALL), 'encrypted');
    expect(bench.last().restore).toMatchObject({ kind: 'confirm', pairAgain: true, otherPhone: true });
    await bench.flow.restore(GOOD, REPLACE_ALL_DATA);
    const settings = await restoredSettings(bench);
    expect(settings['alarm.armed.1']).toBeUndefined();
    expect(settings['notifications.state']).toBe('');
    expect(settings['band.pairAgain']).toBe('1');
  });

  it('treats a plain export as another phone, since it cannot say where it came from', async () => {
    const bench = await benchWith();
    bench.current = NEW_BAND;
    await toConfirm(bench, await copyFrom(THIS_INSTALL));
    expect(bench.last().restore).toMatchObject({ kind: 'confirm', otherPhone: true, pairAgain: true });
  });

  it('does nothing without the confirmation step', async () => {
    const bench = await benchWith();
    await bench.flow.restore(null, REPLACE_ALL_DATA);
    expect(bench.states).toEqual([]);
    bench.picks.push(picked(await makeBackup(sources)));
    await bench.flow.choose();
    await bench.flow.restore(null, REPLACE_ALL_DATA);
    expect(bench.last().restore.kind).toBe('chosen');
    expect(bench.phone.point.log).not.toContain('rename');
  });

  it('can copy this phone first and then put the chosen copy back', async () => {
    const bench = await benchWith();
    const path = await makeBackup(sources);
    await toConfirm(bench, path);
    await bench.flow.make(GOOD, GOOD);
    await bench.flow.save();
    expect(bench.last()).toMatchObject({ copy: { kind: 'made', saved: true }, restore: { kind: 'confirm' } });
    expect(bench.removed).toEqual([]);
    await bench.flow.restore(null, REPLACE_ALL_DATA);
    expect(bench.last().restore).toEqual({ kind: 'restarting' });
  });

  it('replaces the data, removes the picked copy and restarts', async () => {
    const bench = await benchWith();
    const path = await makeBackup(sources);
    await toConfirm(bench, path);
    await bench.flow.restore(null, REPLACE_ALL_DATA);
    expect(bench.last()).toMatchObject({ restore: { kind: 'restarting' }, restoreProblem: null });
    expect(bench.events).toEqual(['settle', 'exclusive']);
    expect(bench.removed).toEqual([`file://${path}-folder`]);
    expect(bench.states.some((state) => state.restore.kind === 'restoring' && state.restore.total > 10)).toBe(true);
    await bench.phone.die();
    const restored = openNodeDriver(join(bench.phone.dir, 'openhoop-r1.db'));
    const store = await openStore(restored);
    expect(await store.getSetting(RESTORED_KEY)).toBe('{"at":1800000000,"days":3,"firstDay":"2026-01-10","lastDay":"2026-01-12"}');
    expect(await store.getSetting('band.pairAgain')).toBe('1');
    await restored.close();
  });

  it('tells the wearer to open the app again when it cannot restart itself', async () => {
    const bench = await benchWith();
    bench.phone.host.restart = async () => {
      throw new Error('no activity');
    };
    await toConfirm(bench, await makeBackup(sources));
    await bench.flow.restore(null, REPLACE_ALL_DATA);
    expect(bench.last().restore.kind).toBe('restart-needed');
  });

  it('goes back to the confirmation when it fails, with the old data in use', async () => {
    const bench = await benchWith({ kind: 'error', step: 60, message: 'database or disk is full' });
    const path = await makeBackup(sources);
    await toConfirm(bench, path);
    await bench.flow.restore(null, REPLACE_ALL_DATA);
    expect(bench.last()).toMatchObject({ restore: { kind: 'confirm' }, restoreProblem: 'restore-failed' });
    expect(bench.phone.folder.names()).toContain('openhoop.db');
    expect(bench.phone.folder.names()).not.toContain('openhoop-staging.db');
    expect(bench.removed).toEqual([]);
  });

  it('says so when the phone did not keep the key of the data in use', async () => {
    const bench = await benchWith();
    await toConfirm(bench, await makeBackup(sources));
    bench.phone.host.storeKey = () => Promise.reject(new DatabaseKeyNotKeptError());
    await bench.flow.restore(null, REPLACE_ALL_DATA);
    expect(bench.last()).toMatchObject({ restore: { kind: 'confirm' }, restoreProblem: 'key-not-kept' });
  });

  it('checks the room before it starts', async () => {
    const bench = await benchWith();
    await toConfirm(bench, await makeBackup(sources));
    bench.free = 1_000;
    await bench.flow.restore(null, REPLACE_ALL_DATA);
    expect(bench.last()).toMatchObject({ restore: { kind: 'confirm' }, restoreProblem: 'no-room' });
    expect(bench.phone.point.log).not.toContain('openStaging');
  });

  it('asks for the passphrase of an encrypted file, and again when it does not open', async () => {
    const bench = await benchWith();
    const noise = join(sources, 'noise');
    writeFileSync(noise, Uint8Array.from({ length: 8192 }, (_, i) => (i * 37 + 11) & 0xff));
    bench.picks.push(picked(noise, 'encrypted'));
    await bench.flow.choose();
    expect(bench.last().restore).toMatchObject({ kind: 'chosen', needsPassphrase: true });
    await bench.flow.inspect(null);
    expect(bench.last()).toMatchObject({ restore: { kind: 'chosen' }, restoreProblem: 'wrong-passphrase' });
    await bench.flow.inspect(GOOD);
    expect(bench.last()).toMatchObject({ restore: { kind: 'chosen', needsPassphrase: true }, restoreProblem: 'wrong-passphrase' });
    expect(bench.phone.folder.names().filter((name) => name.endsWith('.db'))).toEqual(['openhoop.db']);
  });

  it('refuses a copy from a newer app, a damaged one and a file of another app', async () => {
    const bench = await benchWith();
    const newer = await makeBackup(sources, { name: 'newer', userVersion: SCHEMA_VERSION + 1 });
    bench.picks.push(picked(newer));
    await bench.flow.choose();
    await bench.flow.inspect(null);
    expect(bench.last()).toMatchObject({ restore: { kind: 'chosen' }, restoreProblem: 'too-new' });

    const cut = await makeBackup(sources, { name: 'cut' });
    truncateSync(cut, Math.floor(statSync(cut).size / 2));
    bench.picks.push(picked(cut));
    await bench.flow.choose();
    await bench.flow.inspect(null);
    expect(bench.last().restoreProblem).toBe('damaged');

    const other = join(sources, 'other');
    const driver = openNodeDriver(other);
    await driver.exec('CREATE TABLE notes (id INTEGER); PRAGMA journal_mode = DELETE');
    await driver.close();
    bench.picks.push(picked(other));
    await bench.flow.choose();
    await bench.flow.inspect(null);
    expect(bench.last().restoreProblem).toBe('not-a-backup');
  });

  it('takes a plain export that says version 0', async () => {
    const bench = await benchWith();
    await toConfirm(bench, await makeBackup(sources, { userVersion: 0 }));
    await bench.flow.restore(null, REPLACE_ALL_DATA);
    expect(bench.last().restore.kind).toBe('restarting');
  });

  it('refuses a file that is neither a database nor an export', async () => {
    const bench = await benchWith();
    const path = join(sources, 'photo.jpg');
    writeFileSync(path, 'not a database');
    bench.picks.push(picked(path, 'other'));
    await bench.flow.choose();
    expect(bench.last()).toMatchObject({ restore: { kind: 'idle' }, restoreProblem: 'not-a-backup' });
    expect(bench.removed).toEqual([`file://${path}-folder`]);
  });

  it('reads the database inside an export zip', async () => {
    const bench = await benchWith();
    const inside = await makeBackup(sources);
    const zip = join(sources, 'export.zip');
    writeFileSync(zip, 'zip');
    bench.picks.push(picked(zip, 'zip'));
    bench.unzipped = picked(inside);
    await bench.flow.choose();
    expect(bench.last().restore).toMatchObject({ kind: 'chosen', needsPassphrase: false });

    bench.picks.push(picked(zip, 'zip'));
    bench.unzipped = null;
    await bench.flow.choose();
    expect(bench.last()).toMatchObject({ restore: { kind: 'idle' }, restoreProblem: 'not-a-backup' });

    bench.picks.push(picked(zip, 'zip'));
    bench.unzipped = new Error('broken zip');
    await bench.flow.choose();
    expect(bench.last()).toMatchObject({ restore: { kind: 'idle' }, restoreProblem: 'cannot-read' });

    bench.free = 1_000;
    bench.picks.push(picked(zip, 'zip'));
    await bench.flow.choose();
    expect(bench.last()).toMatchObject({ restore: { kind: 'idle' }, restoreProblem: 'no-room' });
  });

  it('lets a zip inflate only into the room the phone has, and says so when it runs out', async () => {
    const bench = await benchWith();
    const zip = join(sources, 'export.zip');
    writeFileSync(zip, 'zip');
    bench.free = 500 * 1024 ** 2;
    bench.unzipped = new ZipLimitError();
    bench.picks.push(picked(zip, 'zip'));
    await bench.flow.choose();
    expect(bench.unzipLimits).toEqual([500 * 1024 ** 2 - 64 * 1024 ** 2]);
    expect(bench.last()).toMatchObject({ restore: { kind: 'idle' }, restoreProblem: 'no-room' });
    expect(bench.removed).toEqual([`file://${zip}-folder`]);

    bench.free = MAX_DATABASE_BYTES * 2;
    bench.picks.push(picked(zip, 'zip'));
    await bench.flow.choose();
    expect(bench.unzipLimits.at(-1)).toBe(MAX_DATABASE_BYTES);
    expect(bench.last()).toMatchObject({ restore: { kind: 'idle' }, restoreProblem: 'not-a-backup' });
  });

  it('keeps what was chosen when the next choice is cancelled or fails', async () => {
    const bench = await benchWith();
    await toConfirm(bench, await makeBackup(sources));
    bench.picks.push(null);
    await bench.flow.choose();
    expect(bench.last()).toMatchObject({ restore: { kind: 'confirm' }, restoreProblem: null });
    bench.picks.push(new Error('no permission'));
    await bench.flow.choose();
    expect(bench.last()).toMatchObject({ restore: { kind: 'confirm' }, restoreProblem: 'cannot-read' });
  });

  it('forgets the read note of a finished restore, and gives up on one that would not open only when asked', async () => {
    const bench = await benchWith();
    await bench.flow.clearRestored();
    await bench.flow.acceptRestoreUndone();
    expect(bench.events).toEqual(['clearRestored', 'acceptRestoreUndone']);
  });
});

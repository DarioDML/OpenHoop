import { BackupError, SCHEMA_VERSION, bindStore, openStore, type SqlDriver } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { adoptRestoredBand } from '@/data/backup/bandIdentity';
import { FIRST_DATABASE, STAGING_DATABASE, commitStaging, openNewest, removeOthers } from '@/data/backup/databaseFiles';
import { hasRoomFor, inspectSource, restoreFrom, stageRestore, type RestorePlan } from '@/data/backup/restore';

import { NEW_BAND, OLD_BAND, bandOf, makeBackup, makePhone, realFolder, type Fault, type TestPhone } from './support/restoreHost';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

jest.setTimeout(120_000);

let sources: string;
let phones: TestPhone[] = [];

beforeEach(() => {
  sources = mkdtempSync(join(tmpdir(), 'openhoop-picked-'));
});

afterEach(async () => {
  for (const phone of phones.splice(0)) await phone.dispose();
  rmSync(sources, { recursive: true, force: true });
});

async function phoneWith(fault: Fault | null = null): Promise<TestPhone> {
  const phone = await makePhone(fault);
  phones.push(phone);
  return phone;
}

function planFor(path: string, patch: Record<string, string> = {}): RestorePlan {
  return { source: { path, key: '' }, version: SCHEMA_VERSION, patch: async () => patch, onProgress: () => undefined, onCommitted: () => undefined };
}

interface AfterRestart {
  name: string;
  band: string | null;
  undone: boolean;
  days: number;
  files: string[];
}

/** What the next start of the app finds. */
async function restarted(phone: TestPhone): Promise<AfterRestart> {
  const folder = realFolder(phone.dir);
  const { name, opened, undone } = await openNewest(folder, async (file): Promise<SqlDriver> => {
    const driver = openNodeDriver(join(phone.dir, file));
    try {
      await openStore(driver);
      return driver;
    } catch (error) {
      await driver.close();
      throw error;
    }
  });
  removeOthers(folder, name);
  const band = await bandOf(opened);
  const rows = await opened.all<{ n: number }>('SELECT COUNT(*) AS n FROM daily_metrics');
  const integrity = await opened.all<{ integrity_check: string }>('PRAGMA integrity_check');
  expect(integrity).toEqual([{ integrity_check: 'ok' }]);
  await opened.close();
  return { name, band, undone, days: rows[0]?.n ?? 0, files: folder.names().filter((file) => file.endsWith('.db')) };
}

/** Every step, except that only one in five of the many rows and tables written to the staging file. */
function stepsToTry(log: readonly string[]): number[] {
  return log.flatMap((label, i) => (/^staging\.(run|exec)$/.test(label) && i % 5 !== 0 ? [] : [i + 1]));
}

const OLD = { name: FIRST_DATABASE, band: OLD_BAND, days: 1, files: [FIRST_DATABASE] };
const NEW = { name: 'openhoop-r1.db', band: NEW_BAND, days: 3, files: ['openhoop-r1.db'] };

describe('a restore', () => {
  it('replaces the database, restarts the app and leaves one database', async () => {
    const phone = await phoneWith();
    const path = await makeBackup(sources);
    const contents = await inspectSource(phone.host, { path, key: '' });
    expect(contents).toMatchObject({ days: 3, firstDay: '2026-01-10', lastDay: '2026-01-12', lastSyncAt: 1_700_000_000, bandBleId: NEW_BAND });
    const progress: number[] = [];
    let committedBeforeClose = false;
    const outcome = await restoreFrom(phone.host, {
      ...planFor(path, { 'backup.restored': '{"at":5,"days":3}' }),
      version: contents.version,
      onProgress: (done) => progress.push(done),
      onCommitted: () => {
        committedBeforeClose = !phone.point.log.includes('closeCurrent') && phone.point.log.includes('rename');
      },
    });
    expect(outcome).toBe('restarting');
    expect(committedBeforeClose).toBe(true);
    expect(progress[0]).toBe(0);
    expect(progress.length).toBeGreaterThan(10);
    expect(phone.point.log.slice(-3)).toEqual(['rename', 'closeCurrent', 'restart']);
    await phone.die();
    expect(await restarted(phone)).toMatchObject({ ...NEW, undone: false });
  });

  it('leaves the old database usable until the moment it restarts', async () => {
    const phone = await phoneWith();
    await stageRestore(phone.host, planFor(await makeBackup(sources)));
    expect(await bandOf(phone.current)).toBe(OLD_BAND);
    await phone.current.run("INSERT INTO settings (key, value) VALUES ('still', 'works')");
    await phone.die();
    expect(await restarted(phone)).toMatchObject(OLD);
  });

  it('gives each later restore a newer name', async () => {
    const phone = await phoneWith();
    await restoreFrom(phone.host, planFor(await makeBackup(sources)));
    await phone.die();
    expect(await restarted(phone)).toMatchObject(NEW);
    const second = await makeBackup(sources, { name: 'second', bleId: OLD_BAND, days: ['2026-03-01', '2026-03-02'] });
    await stageRestore(phone.host, planFor(second));
    expect(commitStaging(phone.folder)).toBe('openhoop-r2.db');
    expect(await restarted(phone)).toMatchObject({ name: 'openhoop-r2.db', band: OLD_BAND, days: 2, files: ['openhoop-r2.db'] });
  });

  it('takes an old plain export that says version 0', async () => {
    const phone = await phoneWith();
    const path = await makeBackup(sources, { userVersion: 0 });
    const contents = await inspectSource(phone.host, { path, key: '' });
    expect(contents.version).toBe(SCHEMA_VERSION);
    await restoreFrom(phone.host, { ...planFor(path), version: contents.version });
    await phone.die();
    expect(await restarted(phone)).toMatchObject(NEW);
  });

  it('still counts as done when the app cannot restart itself', async () => {
    const phone = await phoneWith();
    phone.host.restart = async () => {
      throw new Error('no activity');
    };
    expect(await restoreFrom(phone.host, planFor(await makeBackup(sources)))).toBe('restart-needed');
    await phone.die();
    expect(await restarted(phone)).toMatchObject(NEW);
  });

  it('does not swap in a database that is still open', async () => {
    const phone = await phoneWith();
    await stageRestore(phone.host, planFor(await makeBackup(sources)));
    const driver = openNodeDriver(join(phone.dir, STAGING_DATABASE));
    await driver.run("INSERT INTO settings (key, value) VALUES ('open', '1')");
    expect(() => commitStaging(phone.folder)).toThrow('not closed');
    await driver.close();
    expect(commitStaging(phone.folder)).toBe('openhoop-r1.db');
  });

  it('refuses to swap when nothing was staged', async () => {
    const phone = await phoneWith();
    expect(() => commitStaging(phone.folder)).toThrow('no restored database');
  });
});

describe('a restore that is cut off', () => {
  it('leaves the old or the new database after a crash at every step', async () => {
    const path = await makeBackup(sources);
    const complete = await phoneWith();
    await restoreFrom(complete.host, planFor(path));
    const steps = stepsToTry(complete.point.log);
    const renameStep = complete.point.log.indexOf('rename') + 1;
    expect(complete.point.steps).toBeGreaterThan(50);
    const seen = new Set<string>();
    for (const step of steps) {
      const phone = await phoneWith({ kind: 'crash', step });
      await restoreFrom(phone.host, planFor(path)).catch(() => undefined);
      await phone.die();
      const found = await restarted(phone);
      expect({ step, ...found }).toMatchObject({ step, undone: false, ...(step <= renameStep ? OLD : NEW) });
      seen.add(found.name);
      await phone.dispose();
      phones = phones.filter((item) => item !== phone);
    }
    expect([...seen].sort()).toEqual([FIRST_DATABASE, 'openhoop-r1.db'].sort());
  });

  it('keeps the old database in use when the disk is full at any step', async () => {
    const path = await makeBackup(sources);
    const complete = await phoneWith();
    await restoreFrom(complete.host, planFor(path));
    const renameStep = complete.point.log.indexOf('rename') + 1;
    for (const step of stepsToTry(complete.point.log)) {
      const phone = await phoneWith({ kind: 'error', step, message: 'database or disk is full' });
      const outcome = await restoreFrom(phone.host, planFor(path)).then(
        (done) => done,
        (error: unknown) => {
          expect(error).not.toBeInstanceOf(BackupError);
          return 'failed';
        },
      );
      if (step <= renameStep) {
        expect({ step, outcome }).toEqual({ step, outcome: 'failed' });
        expect(await bandOf(phone.current)).toBe(OLD_BAND);
        await phone.die();
        expect(await restarted(phone)).toMatchObject(OLD);
      } else {
        expect(outcome).not.toBe('failed');
        await phone.die();
        expect(await restarted(phone)).toMatchObject(NEW);
      }
      await phone.dispose();
      phones = phones.filter((item) => item !== phone);
    }
  });

  it('goes back to the database from before when the restored one cannot be opened', async () => {
    const phone = await phoneWith();
    await restoreFrom(phone.host, planFor(await makeBackup(sources)));
    await phone.die();
    const opened: string[] = [];
    const result = await openNewest(realFolder(phone.dir), async (name) => {
      opened.push(name);
      if (name !== FIRST_DATABASE) throw new Error('file is not a database');
      return name;
    });
    expect(opened).toEqual(['openhoop-r1.db', FIRST_DATABASE]);
    expect(result).toEqual({ name: FIRST_DATABASE, opened: FIRST_DATABASE, undone: true });
  });

  it('reports a damaged backup and changes nothing', async () => {
    const phone = await phoneWith();
    const path = await makeBackup(sources);
    const driver = openNodeDriver(path);
    await driver.exec("PRAGMA ignore_check_constraints = ON; UPDATE devices SET model = 'other'");
    await driver.exec('PRAGMA journal_mode = DELETE');
    await driver.close();
    await expect(restoreFrom(phone.host, planFor(path))).rejects.toMatchObject({ problem: 'damaged' });
    expect(phone.folder.names()).not.toContain(STAGING_DATABASE);
    await phone.die();
    expect(await restarted(phone)).toMatchObject(OLD);
  });
});

describe('pairing the band after a restore on another phone', () => {
  it('moves the restored history to the new Bluetooth id in one step', async () => {
    const phone = await phoneWith();
    const store = bindStore(phone.current);
    const row = await adoptRestoredBand(store, { bleId: 'new-phone-id', serial: 'S-1', model: 'MG' });
    expect(row).toMatchObject({ id: 1, bleId: 'new-phone-id', ownerSince: 1000 });
    expect(await store.getSetting('band.bleId')).toBe('new-phone-id');
    expect((await store.listDevices()).map((device) => device.bleId)).toEqual(['new-phone-id']);
    expect(await phone.current.all('SELECT COUNT(*) AS n FROM daily_metrics WHERE device_id = 1')).toEqual([{ n: 1 }]);
  });

  it('leaves everything as it is for another band', async () => {
    const phone = await phoneWith();
    const store = bindStore(phone.current);
    expect(await adoptRestoredBand(store, { bleId: 'other', serial: 'S-9', model: 'MG' })).toBeNull();
    expect(await store.getSetting('band.bleId')).toBe(OLD_BAND);
    expect((await store.listDevices()).map((device) => device.bleId)).toEqual([OLD_BAND]);
  });
});

describe('hasRoomFor', () => {
  it('asks for the size of the copy and a little more', () => {
    expect(hasRoomFor(1_000, 1_000)).toBe(false);
    expect(hasRoomFor(1_000, 1_000 + 64 * 1024 ** 2)).toBe(true);
  });
});

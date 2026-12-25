import { BACKUP_INSTALL_KEY, BACKUP_MADE_AT_KEY, BAND_BLE_ID_KEY, DATA_SOURCE_KEY, type BackupContents, type DeviceRow, type SqlDriver, type SqlValue } from '@openhoop/core';
import { strToU8, zipSync } from 'fflate';

import { needsPairingAgain, ownerSinceAfter, restoredRowFor, PAIR_AGAIN_KEY } from '@/data/backup/bandIdentity';
import {
  FIRST_DATABASE,
  STAGING_DATABASE,
  failureKind,
  newestFirst,
  nextDatabase,
  openNewest,
  parseUndone,
  removeNewer,
  removeOlder,
  removeStaging,
  serializeUndone,
  settleGenerations,
  type DatabaseFolder,
} from '@/data/backup/databaseFiles';
import { MAX_PASSPHRASE, MIN_PASSPHRASE, cleanPassphrase, newPassphraseProblem, openablePassphrase, passphraseProblem, passphraseStrength } from '@/data/backup/passphrase';
import { DONATION_FOLDER_KEY, LAST_COPY_KEY, REMINDER_KEY, RESTORED_KEY, parseCopySummary, parseReminder, parseRestoredNote, phoneBoundSettings, serializeCopySummary } from '@/data/backup/settings';
import { HEADER_BYTES, PAGE_BYTES, ZipLimitError, extractDatabase, sourceKind } from '@/data/backup/source';
import { copyAgeDays, copyReminderDue, daysOnlyHere, loadBackupFacts } from '@/data/backup/view';
import { SYNC_LOG_KEY } from '@/data/backgroundSync/log';
import { BACKGROUND_SYNC_KEY } from '@/data/backgroundSync/policy';
import { USER_DATA_KEY, defaultUserData, parseUserData, serializeUserData } from '@/data/userData';
import { ARMED_ALARM_PREFIX, armedAlarmKey } from '@/data/alarm';
import { NOTIFICATION_STATE_KEY, SYNC_BATTERY_PREFIX } from '@/data/notificationState';
import { COPY_REMINDER_DAYS } from '@/lib/notificationPlan';
import { DETACH_SQL, EXPORT_SQL, writeBackup } from '@/data/backup/write';
import { HEALTH_CONNECT_STATE_KEY, defaultHealthConnectState, parseHealthConnectState, serializeHealthConnectState } from '@/data/healthConnectState';
import { SETTING_KEYS } from '@/data/settingsCodec';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

describe('passphrase rules', () => {
  it('asks for enough characters and says when there are too many', () => {
    expect(passphraseProblem('')).toBe('short');
    expect(passphraseProblem('abcdefghijk')).toBe('short');
    expect(passphraseProblem('abcdefghijkl')).toBeNull();
    expect(passphraseProblem(`${'ab cd ef gh '.repeat(20)}`)).toBe('long');
    expect(MIN_PASSPHRASE).toBe(12);
    expect(Array.from('abcdefgh'.repeat(16)).length).toBe(MAX_PASSPHRASE);
    expect(passphraseProblem('abcdefgh'.repeat(16))).toBeNull();
  });

  it('counts characters, not code units', () => {
    expect(passphraseProblem('🙂🌊🔒🍋🧭')).toBe('short');
    expect(passphraseProblem('🙂🌊🔒🍋🧭🙂🌊🔒🍋🧭🙂🌊')).toBeNull();
  });

  it('ignores spaces around it and does not count them', () => {
    expect(passphraseProblem('   abcdefghijk   ')).toBe('short');
    expect(cleanPassphrase('  correct horse  ')).toBe('correct horse');
  });

  it('writes an accented letter the same way on every phone', () => {
    const composed = 'café café café';
    const decomposed = 'café café café';
    expect(cleanPassphrase(decomposed)).toBe(cleanPassphrase(composed));
    expect(newPassphraseProblem(decomposed, composed)).toBeNull();
  });

  it('refuses a passphrase with almost no different characters', () => {
    expect(passphraseProblem('aaaaaaaaaaaaaaaa')).toBe('simple');
    expect(passphraseProblem('abAB abAB abAB')).toBe('simple');
  });

  it('refuses characters that cannot be typed again and ready-made keys', () => {
    expect(passphraseProblem('abcdef\u0000ghijkl')).toBe('characters');
    expect(passphraseProblem('abcdef\nghijkl')).toBe('characters');
    expect(passphraseProblem('abcdef\ud800ghijkl')).toBe('characters');
    expect(passphraseProblem(`x'${'0123456789abcdef'.repeat(4)}'`)).toBe('characters');
    expect(passphraseProblem(`X'${'0123456789ABCDEF'.repeat(6)}'`)).toBe('characters');
    expect(passphraseProblem(`x'${'0123456789abcdef'.repeat(3)}'`)).toBeNull();
  });

  it('takes quotes, backslashes and other scripts as they are', () => {
    for (const text of [`it's "quoted" -- ok`, "'; DROP TABLE devices; --", 'back\\slash \\" here', 'wachtwoord met ünïcödé', 'пароль из слов', '合言葉はとても長いです！ん']) {
      expect(passphraseProblem(text)).toBeNull();
      expect(cleanPassphrase(text)).toBe(text.normalize('NFC'));
    }
  });

  it('asks for the same text twice', () => {
    expect(newPassphraseProblem('correct horse battery', 'correct horse batterz')).toBe('different');
    expect(newPassphraseProblem('short', 'other')).toBe('short');
    expect(newPassphraseProblem('correct horse battery', ' correct horse battery ')).toBeNull();
  });

  it('rates strength for a meter of four steps', () => {
    expect(passphraseStrength('short')).toBe(0);
    expect(passphraseStrength('aaaaaaaaaaaaaaaa')).toBe(1);
    expect(passphraseStrength('abcdefghijkl')).toBe(2);
    expect(passphraseStrength('tulip river canyon')).toBe(3);
    expect(passphraseStrength('one two three four')).toBe(3);
    expect(passphraseStrength('abcdefghijklmn')).toBe(2);
    expect(passphraseStrength('harbour lemon quiet tractor')).toBe(4);
    expect(passphraseStrength('owl elm fig ash yew')).toBe(4);
  });

  it('lets any passphrase open a file that was made elsewhere', () => {
    expect(openablePassphrase('abc')).toBe('abc');
    expect(openablePassphrase('   ')).toBeNull();
    expect(openablePassphrase('a\u0000b')).toBeNull();
    expect(openablePassphrase('a'.repeat(MAX_PASSPHRASE + 1))).toBeNull();
  });
});

interface Call {
  sql: string;
  params: SqlValue[];
}

function recordingDriver(calls: Call[], rows: (sql: string) => Record<string, SqlValue>[] = () => []): SqlDriver {
  const driver: SqlDriver = {
    exec: async (sql) => void calls.push({ sql, params: [] }),
    run: async (sql, params = []) => {
      calls.push({ sql, params });
      return { changes: 1, lastInsertRowid: 1 };
    },
    all: async <T extends Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): Promise<T[]> => {
      calls.push({ sql, params });
      return rows(sql) as T[];
    },
    transaction: (fn) => fn(driver),
    close: async () => undefined,
  };
  return driver;
}

const INSTALL = 'ab'.repeat(16);

const PASSPHRASES = [`it's "quoted" -- ok`, "'; DROP TABLE devices; --", 'back\\slash \\" here', 'ünïcödé wachtwoord', '合言葉はとても長いです！ん', 'percent %s $1 ? :name'];

describe('writeBackup', () => {
  it.each(PASSPHRASES)('binds the passphrase %j and never puts it in the SQL', async (passphrase) => {
    const calls: Call[] = [];
    await writeBackup(
      recordingDriver(calls, (sql) => (sql.includes('user_version') ? [{ user_version: 19 }] : [])),
      "/data/user/0/app's cache/backup.ohbackup",
      passphrase,
      1_800_000_000,
      INSTALL,
    );
    expect(calls.map((call) => call.sql)).toEqual([
      'ATTACH DATABASE ? AS backup KEY ?',
      'SELECT COUNT(*) AS n FROM backup.sqlite_master',
      EXPORT_SQL,
      'PRAGMA main.user_version',
      'PRAGMA backup.user_version = 19',
      'INSERT INTO backup.settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      'INSERT INTO backup.settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      DETACH_SQL,
      'ATTACH DATABASE ? AS backup KEY ?',
      'SELECT COUNT(*) AS n FROM backup.sqlite_master',
      'PRAGMA backup.cipher_integrity_check',
      DETACH_SQL,
    ]);
    const attaches = calls.filter((call) => call.sql.startsWith('ATTACH'));
    for (const call of attaches) expect(call.params).toEqual(["/data/user/0/app's cache/backup.ohbackup", passphrase]);
    for (const call of calls) expect(call.sql).not.toContain(passphrase);
    expect(EXPORT_SQL).toBe("SELECT sqlcipher_export('backup')");
  });

  it('detaches again when the copy fails', async () => {
    const calls: Call[] = [];
    const driver = recordingDriver(calls);
    const failing: SqlDriver = {
      ...driver,
      exec: async (sql) => {
        await driver.exec(sql);
        if (sql === EXPORT_SQL) throw new Error('database or disk is full');
      },
    };
    await expect(writeBackup(failing, '/x', 'correct horse battery', 1, INSTALL)).rejects.toThrow('full');
    expect(calls.at(-1)?.sql).toBe(DETACH_SQL);
  });

  it('refuses a copy that does not read back', async () => {
    const driver = recordingDriver([], (sql) => (sql.includes('user_version') ? [{ user_version: 19 }] : sql.includes('cipher_integrity_check') ? [{ cipher_integrity_check: 'page 3 is damaged' }] : []));
    await expect(writeBackup(driver, '/x', 'correct horse battery', 1, INSTALL)).rejects.toThrow('read back');
  });

  it('never writes one without a passphrase, which would not be encrypted', async () => {
    const calls: Call[] = [];
    await expect(writeBackup(recordingDriver(calls), '/x', '', 1, INSTALL)).rejects.toThrow('passphrase');
    expect(calls).toEqual([]);
  });
});

describe('database files', () => {
  it('puts the newest restore first and knows no other file', () => {
    expect(newestFirst(['openhoop-r2.db', 'openhoop.db', 'openhoop-r10.db', 'openhoop-r2.db-wal', STAGING_DATABASE, 'other.db', 'openhoop-r0.db', 'openhoop-r01.db'])).toEqual([
      'openhoop-r10.db',
      'openhoop-r2.db',
      FIRST_DATABASE,
    ]);
    expect(nextDatabase([])).toBe('openhoop-r1.db');
    expect(nextDatabase([FIRST_DATABASE])).toBe('openhoop-r1.db');
    expect(nextDatabase([FIRST_DATABASE, 'openhoop-r9.db'])).toBe('openhoop-r10.db');
  });

  function memoryFolder(names: string[], stuck: readonly string[] = []): DatabaseFolder & { left: () => string[] } {
    return {
      names: () => [...names],
      remove: (name) => {
        if (stuck.includes(name)) throw new Error('in use');
        names.splice(names.indexOf(name), 1);
      },
      rename: () => undefined,
      left: () => [...names].sort(),
    };
  }

  it('opens the first database on a new phone', async () => {
    const folder = memoryFolder([]);
    expect(await openNewest(folder, async (name) => name)).toEqual({ name: FIRST_DATABASE, opened: FIRST_DATABASE, undone: null });
  });

  it('never falls back behind a database from a newer app', async () => {
    const newer = Object.assign(new Error('newer'), { name: 'DatabaseTooNewError', found: 99, supported: 19 });
    const opened: string[] = [];
    const run = openNewest(memoryFolder([FIRST_DATABASE, 'openhoop-r1.db']), async (name) => {
      opened.push(name);
      throw newer;
    });
    await expect(run).rejects.toBe(newer);
    expect(opened).toEqual(['openhoop-r1.db']);
  });

  it('reports the newest failure when none can be opened', async () => {
    const run = openNewest(memoryFolder([FIRST_DATABASE, 'openhoop-r1.db']), async (name) => {
      throw new Error(`cannot open ${name}`);
    });
    await expect(run).rejects.toThrow('cannot open openhoop-r1.db');
  });

  it('removes older generations with their side files, never a newer one, and keeps going when one is stuck', () => {
    const names = [FIRST_DATABASE, `${FIRST_DATABASE}-wal`, `${FIRST_DATABASE}-shm`, 'openhoop-r1.db', 'openhoop-r1.db-wal', 'openhoop-r2.db', STAGING_DATABASE, `${STAGING_DATABASE}-journal`, 'keep.txt'];
    const folder = memoryFolder(names);
    removeOlder(folder, 'openhoop-r1.db', true);
    expect(folder.left()).toEqual(['keep.txt', 'openhoop-r1.db', 'openhoop-r1.db-wal', 'openhoop-r2.db']);
    const stuck = memoryFolder([FIRST_DATABASE, STAGING_DATABASE, 'openhoop-r1.db'], [FIRST_DATABASE]);
    removeOlder(stuck, 'openhoop-r1.db', true);
    expect(stuck.left()).toEqual([FIRST_DATABASE, 'openhoop-r1.db'].sort());
    const building = memoryFolder([FIRST_DATABASE, STAGING_DATABASE, 'openhoop-r1.db']);
    removeOlder(building, 'openhoop-r1.db', false);
    expect(building.left()).toEqual([STAGING_DATABASE, 'openhoop-r1.db'].sort());
  });

  it('removes a newer generation only when asked', () => {
    const folder = memoryFolder([FIRST_DATABASE, 'openhoop-r1.db', 'openhoop-r1.db-wal', 'openhoop-r2.db']);
    removeNewer(folder, FIRST_DATABASE);
    expect(folder.left()).toEqual([FIRST_DATABASE]);
  });

  it('falls back to the older database and says which restore waits and why', async () => {
    const result = await openNewest(memoryFolder([FIRST_DATABASE, 'openhoop-r1.db']), async (name) => {
      if (name === 'openhoop-r1.db') throw new Error('database or disk is full');
      return name;
    });
    expect(result).toEqual({ name: FIRST_DATABASE, opened: FIRST_DATABASE, undone: { name: 'openhoop-r1.db', reason: 'full' } });
  });

  it('keeps a restore that failed once to open, and gives up on it only when it fails the same way again', () => {
    const undone = { name: 'openhoop-r1.db', reason: 'io' };
    const folder = memoryFolder([FIRST_DATABASE, 'openhoop-r1.db']);
    expect(settleGenerations(folder, FIRST_DATABASE, undone, null, true)).toEqual(undone);
    expect(folder.left()).toEqual(['openhoop-r1.db', FIRST_DATABASE]);
    expect(settleGenerations(folder, FIRST_DATABASE, undone, { name: 'openhoop-r1.db', reason: 'full' }, true)).toEqual(undone);
    expect(folder.left()).toEqual(['openhoop-r1.db', FIRST_DATABASE]);
    expect(settleGenerations(folder, FIRST_DATABASE, undone, undone, true)).toBeNull();
    expect(folder.left()).toEqual([FIRST_DATABASE]);
  });

  it('sorts open failures and reads its own note back', () => {
    expect([new Error('database or disk is full'), new Error('file is not a database'), new Error('disk I/O error'), new Error('boom'), 'x'].map(failureKind)).toEqual(['full', 'unreadable', 'io', 'other', 'other']);
    const undone = { name: 'openhoop-r12.db', reason: 'unreadable' };
    expect(parseUndone(serializeUndone(undone))).toEqual(undone);
    expect(serializeUndone(null)).toBe('');
    for (const raw of [null, '', 'openhoop.db:full', 'openhoop-r1.db:weird', '../x.db:full']) expect(parseUndone(raw)).toBeNull();
  });

  it('removes only the staging database on request', () => {
    const folder = memoryFolder([FIRST_DATABASE, STAGING_DATABASE, `${STAGING_DATABASE}-wal`]);
    removeStaging(folder);
    expect(folder.left()).toEqual([FIRST_DATABASE]);
  });
});

function header(text: string): Uint8Array {
  const out = new Uint8Array(HEADER_BYTES);
  out.set(strToU8(text, true).slice(0, HEADER_BYTES));
  return out;
}

describe('sourceKind', () => {
  it('tells a plain database, a zip, an encrypted backup and other files apart', () => {
    expect(sourceKind(header('SQLite format 3\u0000'), PAGE_BYTES)).toBe('plain');
    expect(sourceKind(Uint8Array.of(0x50, 0x4b, 3, 4, ...new Uint8Array(12)), 1_000)).toBe('zip');
    expect(sourceKind(Uint8Array.from({ length: 16 }, (_, i) => i * 13 + 1), PAGE_BYTES * 3)).toBe('encrypted');
  });

  it('sees that an encrypted file was cut short or is too small', () => {
    const random = Uint8Array.from({ length: 16 }, (_, i) => i * 13 + 1);
    expect(sourceKind(random, PAGE_BYTES * 3 - 1)).toBe('other');
    expect(sourceKind(random, 0)).toBe('other');
    expect(sourceKind(random.slice(0, 5), 5)).toBe('other');
  });
});

function byteSource(bytes: Uint8Array, chunk = 1_000): { read(length: number): Promise<Uint8Array> } {
  let offset = 0;
  return {
    read: async (length) => {
      const out = bytes.slice(offset, offset + Math.min(length, chunk));
      offset += out.length;
      return out;
    },
  };
}

async function extracted(zip: Uint8Array, maxBytes?: number): Promise<{ found: boolean; bytes: Uint8Array }> {
  const parts: Uint8Array[] = [];
  const found = await extractDatabase(byteSource(zip), { write: async (bytes) => void parts.push(bytes.slice()) }, maxBytes);
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return { found, bytes: out };
}

describe('extractDatabase', () => {
  const database = Uint8Array.from({ length: 50_000 }, (_, i) => (i * 31) & 0xff);

  it.each([0, 6] as const)('finds the database among the other files of an export (level %i)', async (level) => {
    const zip = zipSync({ 'devices.csv': [strToU8('a,b\n1,2\n'), { level: 1 }], 'openhoop.db': [database, { level }], 'notifications.json': strToU8('{}') });
    const result = await extracted(zip);
    expect(result.found).toBe(true);
    expect(Buffer.from(result.bytes).equals(Buffer.from(database))).toBe(true);
  });

  it('finds nothing in a zip without one and refuses a zip that is cut short', async () => {
    expect((await extracted(zipSync({ 'other.db': database, 'folder/openhoop.db': database }))).found).toBe(false);
    const zip = zipSync({ 'openhoop.db': [database, { level: 0 }] });
    await expect(extracted(zip.slice(0, 20_000))).rejects.toThrow('invalid zip data');
  });

  it('stops at a size no database of this app has', async () => {
    await expect(extracted(zipSync({ 'openhoop.db': [database, { level: 6 }] }), 10_000)).rejects.toThrow('too large');
  });

  it('stops a zip that inflates far beyond its size without writing past the limit or holding it all', async () => {
    const bomb = zipSync({ 'openhoop.db': [new Uint8Array(20 * 1024 * 1024), { level: 9 }] });
    expect(bomb.length).toBeLessThan(100_000);
    const limit = 1024 * 1024;
    let written = 0;
    let largest = 0;
    const run = extractDatabase(byteSource(bomb, 32 * 1024), {
      write: async (bytes) => {
        written += bytes.length;
        largest = Math.max(largest, bytes.length);
      },
    }, limit);
    await expect(run).rejects.toThrow(ZipLimitError);
    expect(written).toBeLessThanOrEqual(limit);
    expect(largest).toBeLessThanOrEqual(limit);
  });
});

function deviceRow(id: number, change: Partial<DeviceRow>): DeviceRow {
  return { id, bleId: `id-${id}`, name: null, model: null, firmware: null, serial: null, ownerSince: null, configSnapshot: null, ...change };
}

describe('the band after a restore', () => {
  it('needs pairing again unless this phone already used that id', () => {
    expect(needsPairingAgain('a', 'a')).toBe(false);
    expect(needsPairingAgain('b', 'a')).toBe(true);
    expect(needsPairingAgain(null, 'a')).toBe(true);
    expect(needsPairingAgain('a', null)).toBe(false);
  });

  it('recognises the same band by its serial number', () => {
    const rows = [deviceRow(1, { serial: 'S-1' }), deviceRow(2, { serial: 'S-2' })];
    expect(restoredRowFor(rows, { bleId: 'new', serial: 'S-2', model: null }, 'id-1')?.id).toBe(2);
  });

  it('keeps another band apart', () => {
    const rows = [deviceRow(1, { serial: 'S-1', model: 'MG' })];
    expect(restoredRowFor(rows, { bleId: 'new', serial: 'S-9', model: 'MG' }, 'id-1')).toBeNull();
  });

  it('falls back to the last paired band only when a serial number is unknown and the model fits', () => {
    const rows = [deviceRow(1, { serial: null, model: 'MG' }), deviceRow(2, { serial: null, model: 'MG' })];
    expect(restoredRowFor(rows, { bleId: 'new', serial: 'S-1', model: 'MG' }, 'id-1')?.id).toBe(1);
    expect(restoredRowFor(rows, { bleId: 'new', serial: null, model: null }, 'id-2')?.id).toBe(2);
    expect(restoredRowFor(rows, { bleId: 'new', serial: null, model: '5.0' }, 'id-1')).toBeNull();
    expect(restoredRowFor(rows, { bleId: 'new', serial: null, model: 'MG' }, null)).toBeNull();
  });

  it('never gives the demo band a real id', () => {
    const rows = [deviceRow(1, { bleId: 'sim:1', serial: 'S-1' })];
    expect(restoredRowFor(rows, { bleId: 'new', serial: 'S-1', model: null }, 'sim:1')).toBeNull();
  });

  it('keeps the earlier start date', () => {
    expect(ownerSinceAfter(500, 100)).toBe(100);
    expect(ownerSinceAfter(100, 500)).toBe(100);
    expect(ownerSinceAfter(null, 100)).toBe(100);
    expect(ownerSinceAfter(100, null)).toBe(100);
    expect(ownerSinceAfter(null, null)).toBeNull();
  });
});

describe('settings that belong to one phone', () => {
  const contents: BackupContents = { version: 19, demo: false, days: 12, workouts: 3, firstDay: '2026-01-01', lastDay: '2026-01-12', lastSyncAt: 5, madeAt: 1_799_000_000, installId: INSTALL, bandBleId: 'x' };
  const facts = { at: 1_800_000_000, contents };

  it('marks the restore, keeps the copy it came from as the last copy and drops what only one phone may use', async () => {
    expect(await phoneBoundSettings(async () => null, { ...facts, pairAgain: true, otherPhone: false })).toEqual({
      set: {
        [RESTORED_KEY]: '{"at":1800000000,"days":12,"firstDay":"2026-01-01","lastDay":"2026-01-12"}',
        [LAST_COPY_KEY]: '{"madeAt":1799000000,"bytes":null,"days":12,"firstDay":"2026-01-01","lastDay":"2026-01-12"}',
        [PAIR_AGAIN_KEY]: '1',
        [DONATION_FOLDER_KEY]: '',
        [BACKUP_MADE_AT_KEY]: '',
        [BACKUP_INSTALL_KEY]: '',
        [BACKGROUND_SYNC_KEY]: '',
        [SYNC_LOG_KEY]: '',
      },
      clearPrefixes: [],
    });
    const plain = await phoneBoundSettings(async () => null, { ...facts, contents: { ...contents, madeAt: null }, pairAgain: false, otherPhone: true });
    expect(plain.set[LAST_COPY_KEY]).toBe('');
  });

  it('on another phone resets the health export, the notification plan and the armed alarms, and leaves them on the same one', async () => {
    const state = { ...defaultHealthConnectState(), afterBandSync: true, heartRateCursorS: 1_700_000_000, heartRateRewrite: true, lastSync: { at: 5, results: {} } };
    const read = async (): Promise<string> => serializeHealthConnectState(state);
    const other = await phoneBoundSettings(read, { ...facts, pairAgain: false, otherPhone: true });
    expect(parseHealthConnectState(other.set[HEALTH_CONNECT_STATE_KEY] ?? null)).toEqual({ ...state, heartRateCursorS: null, heartRateRewrite: false, lastSync: null });
    expect(other.set[NOTIFICATION_STATE_KEY]).toBe('');
    expect(other.clearPrefixes).toEqual([ARMED_ALARM_PREFIX, SYNC_BATTERY_PREFIX]);
    expect(armedAlarmKey(3).startsWith(ARMED_ALARM_PREFIX)).toBe(true);
    const same = await phoneBoundSettings(read, { ...facts, pairAgain: false, otherPhone: false });
    expect(same.set[HEALTH_CONNECT_STATE_KEY]).toBeUndefined();
    expect(same.set[NOTIFICATION_STATE_KEY]).toBeUndefined();
    expect(same.clearPrefixes).toEqual([]);
    expect(same.set[PAIR_AGAIN_KEY]).toBe('');
  });

  it('switches background sync off on another phone, where Android has not been asked for it', async () => {
    const stored = serializeUserData({ ...defaultUserData(), name: 'Sam', backgroundSync: true });
    const read = async (key: string): Promise<string | null> => (key === USER_DATA_KEY ? stored : null);
    const other = await phoneBoundSettings(read, { ...facts, pairAgain: false, otherPhone: true });
    expect(parseUserData(other.set[USER_DATA_KEY] ?? null)).toMatchObject({ name: 'Sam', backgroundSync: false });
    const same = await phoneBoundSettings(read, { ...facts, pairAgain: false, otherPhone: false });
    expect(same.set[USER_DATA_KEY]).toBeUndefined();
  });

  it.each(['{"name":"Sam"', '[]', 'null'])('leaves user data it cannot read (%s) for the next start, which sets it aside', async (stored) => {
    const read = async (key: string): Promise<string | null> => (key === USER_DATA_KEY ? stored : null);
    const other = await phoneBoundSettings(read, { ...facts, pairAgain: false, otherPhone: true });
    expect(other.set[USER_DATA_KEY]).toBeUndefined();
  });

  it('reads its own notes back and ignores anything else', () => {
    expect(parseRestoredNote('{"at":5,"days":2,"firstDay":"2026-01-01","lastDay":"bad"}')).toEqual({ at: 5, days: 2, firstDay: '2026-01-01', lastDay: null });
    for (const raw of [null, '', 'x', '[]', '{"at":"5","days":2}', '{"at":5}', '{"at":-1,"days":2}']) expect(parseRestoredNote(raw)).toBeNull();
    const copy = { madeAt: 1_800_000_000, bytes: 4096, days: 3, firstDay: '2026-01-01', lastDay: '2026-01-03' };
    expect(parseCopySummary(serializeCopySummary(copy))).toEqual(copy);
    expect(parseCopySummary('{"madeAt":5,"days":1,"bytes":-1}')).toEqual({ madeAt: 5, bytes: null, days: 1, firstDay: null, lastDay: null });
    for (const raw of [null, '', 'x', '{"madeAt":0,"days":1}', '{"madeAt":5}', '{"madeAt":1.5,"days":1}']) expect(parseCopySummary(raw)).toBeNull();
    expect([parseReminder('1'), parseReminder('0'), parseReminder(null), parseReminder('yes')]).toEqual([true, false, null, null]);
  });

  it('loads what a screen shows', async () => {
    const values: Record<string, string> = {
      [LAST_COPY_KEY]: '{"madeAt":1800000000,"bytes":10,"days":2,"firstDay":"2026-01-01","lastDay":"2026-01-02"}',
      [PAIR_AGAIN_KEY]: '1',
      [RESTORED_KEY]: '{"at":5,"days":2}',
      [REMINDER_KEY]: '1',
    };
    expect(await loadBackupFacts({ getSetting: async (key) => values[key] ?? null })).toEqual({
      lastCopy: { madeAt: 1_800_000_000, bytes: 10, days: 2, firstDay: '2026-01-01', lastDay: '2026-01-02' },
      pairAgain: true,
      restored: { at: 5, days: 2, firstDay: null, lastDay: null },
      reminder: true,
    });
    expect(await loadBackupFacts({ getSetting: async () => null })).toEqual({ lastCopy: null, pairAgain: false, restored: null, reminder: null });
  });

  it('works out the age of the last copy and the days only this phone holds', () => {
    const DAY = 86_400;
    expect(copyAgeDays(null, 10 * DAY)).toBeNull();
    expect(copyAgeDays(DAY, 15 * DAY - 1)).toBe(13);
    expect(copyAgeDays(5 * DAY, DAY)).toBe(0);
    expect(daysOnlyHere(['2026-01-01', '2026-01-02', '2026-01-03'], '2026-01-02')).toBe(1);
    expect(daysOnlyHere(['2026-01-01'], null)).toBe(1);
  });

  it('reminds once there is a copy a month old, unless the wearer turned it off', () => {
    const DAY = 86_400;
    const now = 100 * DAY;
    expect(copyReminderDue(null, null, now)).toBe(false);
    expect(copyReminderDue(true, null, now)).toBe(false);
    expect(copyReminderDue(null, now - COPY_REMINDER_DAYS * DAY, now)).toBe(true);
    expect(copyReminderDue(false, now - COPY_REMINDER_DAYS * DAY, now)).toBe(false);
    expect(copyReminderDue(true, now - (COPY_REMINDER_DAYS - 1) * DAY, now)).toBe(false);
    expect(copyReminderDue(true, now - COPY_REMINDER_DAYS * DAY, now)).toBe(true);
  });

  it('reads the same settings as the app writes', () => {
    expect(BAND_BLE_ID_KEY).toBe(SETTING_KEYS.bandBleId);
    expect(DATA_SOURCE_KEY).toBe(SETTING_KEYS.dataSource);
  });
});

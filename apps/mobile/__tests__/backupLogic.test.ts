import { BAND_BLE_ID_KEY, DATA_SOURCE_KEY, type BackupContents, type DeviceRow, type SqlDriver, type SqlValue } from '@openhoop/core';
import { strToU8, zipSync } from 'fflate';

import { needsPairingAgain, ownerSinceAfter, restoredRowFor, PAIR_AGAIN_KEY } from '@/data/backup/bandIdentity';
import { FIRST_DATABASE, STAGING_DATABASE, newestFirst, nextDatabase, openNewest, removeOthers, removeStaging, type DatabaseFolder } from '@/data/backup/databaseFiles';
import { MAX_PASSPHRASE, MIN_PASSPHRASE, cleanPassphrase, newPassphraseProblem, openablePassphrase, passphraseProblem, passphraseStrength } from '@/data/backup/passphrase';
import { SYNC_LOG_KEY } from '@/data/backgroundSync/log';
import { BACKGROUND_SYNC_KEY } from '@/data/backgroundSync/policy';
import { DONATION_FOLDER_KEY, LAST_COPY_KEY, REMINDER_KEY, RESTORED_KEY, parseCopySummary, parseReminder, parseRestoredNote, phoneBoundSettings, serializeCopySummary } from '@/data/backup/settings';
import { HEADER_BYTES, PAGE_BYTES, extractDatabase, sourceKind } from '@/data/backup/source';
import { COPY_REMINDER_DAYS, copyAgeDays, copyReminderDue, daysOnlyHere, loadBackupFacts } from '@/data/backup/view';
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

const PASSPHRASES = [`it's "quoted" -- ok`, "'; DROP TABLE devices; --", 'back\\slash \\" here', 'ünïcödé wachtwoord', '合言葉はとても長いです！ん', 'percent %s $1 ? :name'];

describe('writeBackup', () => {
  it.each(PASSPHRASES)('binds the passphrase %j and never puts it in the SQL', async (passphrase) => {
    const calls: Call[] = [];
    await writeBackup(
      recordingDriver(calls, (sql) => (sql.includes('user_version') ? [{ user_version: 19 }] : [])),
      "/data/user/0/app's cache/backup.ohbackup",
      passphrase,
      1_800_000_000,
    );
    expect(calls.map((call) => call.sql)).toEqual([
      'ATTACH DATABASE ? AS backup KEY ?',
      'SELECT COUNT(*) AS n FROM backup.sqlite_master',
      EXPORT_SQL,
      'PRAGMA main.user_version',
      'PRAGMA backup.user_version = 19',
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
    await expect(writeBackup(failing, '/x', 'correct horse battery', 1)).rejects.toThrow('full');
    expect(calls.at(-1)?.sql).toBe(DETACH_SQL);
  });

  it('refuses a copy that does not read back', async () => {
    const driver = recordingDriver([], (sql) => (sql.includes('user_version') ? [{ user_version: 19 }] : sql.includes('cipher_integrity_check') ? [{ cipher_integrity_check: 'page 3 is damaged' }] : []));
    await expect(writeBackup(driver, '/x', 'correct horse battery', 1)).rejects.toThrow('read back');
  });

  it('never writes one without a passphrase, which would not be encrypted', async () => {
    const calls: Call[] = [];
    await expect(writeBackup(recordingDriver(calls), '/x', '', 1)).rejects.toThrow('passphrase');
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
    expect(await openNewest(folder, async (name) => name)).toEqual({ name: FIRST_DATABASE, opened: FIRST_DATABASE, undone: false });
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

  it('removes the others with their side files and keeps going when one is stuck', () => {
    const names = [FIRST_DATABASE, `${FIRST_DATABASE}-wal`, `${FIRST_DATABASE}-shm`, 'openhoop-r1.db', 'openhoop-r1.db-wal', STAGING_DATABASE, `${STAGING_DATABASE}-journal`, 'keep.txt'];
    const folder = memoryFolder(names);
    removeOthers(folder, 'openhoop-r1.db');
    expect(folder.left()).toEqual(['keep.txt', 'openhoop-r1.db', 'openhoop-r1.db-wal']);
    const stuck = memoryFolder([FIRST_DATABASE, STAGING_DATABASE, 'openhoop-r1.db'], [STAGING_DATABASE]);
    removeOthers(stuck, 'openhoop-r1.db');
    expect(stuck.left()).toEqual([STAGING_DATABASE, 'openhoop-r1.db'].sort());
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
  const contents: BackupContents = { version: 19, demo: false, days: 12, workouts: 3, firstDay: '2026-01-01', lastDay: '2026-01-12', lastSyncAt: 5, madeAt: 1_799_000_000, bandBleId: 'x' };
  const facts = { at: 1_800_000_000, contents };

  it('marks the restore, keeps the copy it came from as the last copy and drops the folder this phone gave access to', async () => {
    expect(await phoneBoundSettings(async () => null, { ...facts, pairAgain: true })).toEqual({
      [RESTORED_KEY]: '{"at":1800000000,"days":12,"firstDay":"2026-01-01","lastDay":"2026-01-12"}',
      [LAST_COPY_KEY]: '{"madeAt":1799000000,"bytes":null,"days":12,"firstDay":"2026-01-01","lastDay":"2026-01-12"}',
      [PAIR_AGAIN_KEY]: '1',
      [DONATION_FOLDER_KEY]: '',
      [BACKGROUND_SYNC_KEY]: '',
      [SYNC_LOG_KEY]: '',
    });
    const plain = await phoneBoundSettings(async () => null, { ...facts, contents: { ...contents, madeAt: null }, pairAgain: false });
    expect(plain[LAST_COPY_KEY]).toBe('');
  });

  it('starts the health export again on another phone and leaves it alone on the same one', async () => {
    const state = { ...defaultHealthConnectState(), afterBandSync: true, heartRateCursorS: 1_700_000_000, heartRateRewrite: true, lastSync: { at: 5, results: {} } };
    const read = async (): Promise<string> => serializeHealthConnectState(state);
    const other = await phoneBoundSettings(read, { ...facts, pairAgain: true });
    expect(parseHealthConnectState(other[HEALTH_CONNECT_STATE_KEY] ?? null)).toEqual({ ...state, heartRateCursorS: null, heartRateRewrite: false, lastSync: null });
    const same = await phoneBoundSettings(read, { ...facts, pairAgain: false });
    expect(same[HEALTH_CONNECT_STATE_KEY]).toBeUndefined();
    expect(same[PAIR_AGAIN_KEY]).toBe('');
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

  it('reminds only when switched on, there is data, and the last copy is a month old or missing', () => {
    const DAY = 86_400;
    const now = 100 * DAY;
    expect(copyReminderDue(null, null, true, now)).toBe(false);
    expect(copyReminderDue(false, null, true, now)).toBe(false);
    expect(copyReminderDue(true, null, false, now)).toBe(false);
    expect(copyReminderDue(true, null, true, now)).toBe(true);
    expect(copyReminderDue(true, now - (COPY_REMINDER_DAYS - 1) * DAY, true, now)).toBe(false);
    expect(copyReminderDue(true, now - COPY_REMINDER_DAYS * DAY, true, now)).toBe(true);
  });

  it('reads the same settings as the app writes', () => {
    expect(BAND_BLE_ID_KEY).toBe(SETTING_KEYS.bandBleId);
    expect(DATA_SOURCE_KEY).toBe(SETTING_KEYS.dataSource);
  });
});

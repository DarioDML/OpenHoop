import { DatabaseKeyError, loadOrCreateDatabaseKey, storeDatabaseKey, type DatabaseKeyHost } from '@/data/databaseKey';
import { keyToHex } from '@/data/keyHex';
import { storageProblemOf } from '@/data/storageProblem';

const STORED = 'ab'.repeat(32);
const FRESH = new Uint8Array(32).fill(7);

function host(stored: string | null, hasDatabase: boolean): DatabaseKeyHost & { written: string[] } {
  const written: string[] = [];
  return {
    written,
    read: async () => stored,
    write: async (hex) => {
      written.push(hex);
    },
    random: () => FRESH,
    hasDatabase: () => hasDatabase,
  };
}

describe('the database key', () => {
  it('is read back and never written again', async () => {
    const phone = host(STORED, true);
    expect(keyToHex(await loadOrCreateDatabaseKey(phone))).toBe(STORED);
    expect(phone.written).toEqual([]);
  });

  it('is made and stored on a fresh install', async () => {
    const phone = host(null, false);
    expect(await loadOrCreateDatabaseKey(phone)).toEqual(FRESH);
    expect(phone.written).toEqual([keyToHex(FRESH)]);
  });

  it.each([
    ['missing', null],
    ['empty', ''],
    ['cut short', STORED.slice(0, 60)],
    ['too long', `${STORED}ab`],
    ['in capitals', STORED.toUpperCase()],
    ['not hex', 'z'.repeat(64)],
  ])('that is %s is not replaced while a database needs it', async (_name, stored) => {
    const phone = host(stored, true);
    const failure: unknown = await loadOrCreateDatabaseKey(phone).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(DatabaseKeyError);
    expect(storageProblemOf(failure)).toEqual({ kind: 'unavailable' });
    expect(phone.written).toEqual([]);
  });

  it('does not repeat the damaged key in the error', async () => {
    const failure: unknown = await loadOrCreateDatabaseKey(host('secret-part', true)).catch((error: unknown) => error);
    expect(String(failure)).not.toContain('secret-part');
  });

  it('that is damaged is replaced when there is no database to lose', async () => {
    const phone = host('abc', false);
    expect(await loadOrCreateDatabaseKey(phone)).toEqual(FRESH);
    expect(phone.written).toEqual([keyToHex(FRESH)]);
  });

  it('is used again when the database is gone', async () => {
    const phone = host(STORED, false);
    expect(keyToHex(await loadOrCreateDatabaseKey(phone))).toBe(STORED);
    expect(phone.written).toEqual([]);
  });

  it.each([true, false])('is not replaced when the key store fails (database present: %s)', async (hasDatabase) => {
    const phone = { ...host(STORED, hasDatabase), read: () => Promise.reject(new Error('key store busy')) };
    await expect(loadOrCreateDatabaseKey(phone)).rejects.toThrow('key store busy');
    expect(phone.written).toEqual([]);
  });

  it('is not used when it could not be stored', async () => {
    const phone = { ...host(null, false), write: () => Promise.reject(new Error('key store full')) };
    await expect(loadOrCreateDatabaseKey(phone)).rejects.toThrow('key store full');
  });
});

describe('storing the key of a restored database', () => {
  it('replaces nothing when the old value cannot be set aside', async () => {
    const phone = { ...host('abc', true), setAside: () => Promise.reject(new Error('key store full')) };
    await expect(storeDatabaseKey(phone, FRESH)).rejects.toThrow('key store full');
    expect(phone.written).toEqual([]);
  });

  it('fails when the key store does not give the key back', async () => {
    const phone = { ...host(null, true), setAside: () => Promise.resolve() };
    await expect(storeDatabaseKey(phone, FRESH)).rejects.toBeInstanceOf(DatabaseKeyError);
  });
});

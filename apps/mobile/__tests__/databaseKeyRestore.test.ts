import { SCHEMA_VERSION } from '@openhoop/core';
import type * as CoreNodeModule from '@openhoop/core/node';
import * as mockFs from 'node:fs';
import { tmpdir } from 'node:os';
import * as mockPath from 'node:path';

import type * as AppStoreModule from '@/data/appStore';
import type * as BackupHostModule from '@/data/backup/host';
import type { RestorePlan } from '@/data/backup/restore';
import type * as RestoreModule from '@/data/backup/restore';

import { NEW_BAND, OLD_BAND, bandOf, makeBackup, seedBand } from './support/restoreHost';

const KEY_ITEM = 'openhoop.database.key';
const REPLACED_ITEM = 'openhoop.database.key.replaced';
const DAMAGED = 'ab'.repeat(20);

const mockKeys = new Map<string, string>();
const mockKeyStore = { reads: 0, writes: 0, silent: false, broken: false };
const mockPhone = { dir: '', nextKey: 1 };
const mockOpen = new Set<{ close(): Promise<void> }>();

type MockPart = string | { uri: string };

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));
jest.mock('expo-sqlite', () => ({ defaultDatabaseDirectory: '/databases' }));
jest.mock('expo-sharing', () => ({}));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo', () => ({ ...jest.requireActual<object>('expo'), reloadAppAsync: async () => undefined }));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(mockPhone.nextKey++) }));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItemAsync: async (item: string) => {
    mockKeyStore.reads += 1;
    return mockKeyStore.silent ? null : (mockKeys.get(item) ?? null);
  },
  setItemAsync: async (item: string, value: string) => {
    mockKeyStore.writes += 1;
    if (mockKeyStore.broken) throw new Error('key store full');
    mockKeys.set(item, value);
  },
  deleteItemAsync: async (item: string) => void mockKeys.delete(item),
}));
jest.mock('expo-file-system', () => {
  const uriOf = (parts: MockPart[]): string => parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
  const onDisk = (uri: string): string => mockPath.join(mockPhone.dir, uri.replace(/^file:\/\/\/databases\/?/, ''));
  class MockFile {
    readonly uri: string;
    constructor(...parts: MockPart[]) {
      this.uri = uriOf(parts);
    }
    get name(): string {
      return this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }
    get exists(): boolean {
      return mockFs.existsSync(onDisk(this.uri));
    }
    delete(): void {
      mockFs.rmSync(onDisk(this.uri));
    }
    rename(name: string): void {
      mockFs.renameSync(onDisk(this.uri), mockPath.join(mockPhone.dir, name));
    }
    async move(to: { uri: string }): Promise<void> {
      mockFs.renameSync(onDisk(this.uri), onDisk(to.uri));
    }
  }
  class MockDirectory {
    readonly uri: string;
    constructor(...parts: MockPart[]) {
      this.uri = uriOf(parts);
    }
    get exists(): boolean {
      return mockFs.existsSync(onDisk(this.uri));
    }
    create(): void {
      mockFs.mkdirSync(onDisk(this.uri), { recursive: true });
    }
    list(): (MockFile | MockDirectory)[] {
      return mockFs.readdirSync(onDisk(this.uri), { withFileTypes: true }).map((entry) => (entry.isDirectory() ? new MockDirectory(this, entry.name) : new MockFile(this, entry.name)));
    }
  }
  return { File: MockFile, Directory: MockDirectory, Paths: { cache: { uri: 'file:///cache' } }, FileMode: {} };
});
/** A new file takes the key it is opened with; any other key is refused, as SQLCipher does. */
jest.mock('@/data/expoSqliteDriver', () => {
  const { openNodeDriver } = jest.requireActual<typeof CoreNodeModule>('@openhoop/core/node');
  return {
    openMemoryDriver: async () => openNodeDriver(':memory:'),
    openExpoDriver: async (name: string, key: Uint8Array, journal = 'WAL') => {
      const path = mockPath.join(mockPhone.dir, name);
      const lock = key.reduce((sum, byte) => (sum * 31 + byte) % 0x7fffffff, 1);
      const isNew = !mockFs.existsSync(path);
      const driver = openNodeDriver(path);
      if (isNew) await driver.exec(`PRAGMA application_id = ${lock}`);
      const [row] = await driver.all<{ application_id: number }>('PRAGMA application_id');
      if (row?.application_id !== lock) {
        await driver.close();
        throw new Error('file is not a database');
      }
      await driver.exec(`PRAGMA journal_mode = ${journal}`);
      mockOpen.add(driver);
      return driver;
    },
  };
});

jest.setTimeout(120_000);

type AppStore = AppStoreModule.AppStore;

interface Running {
  store: typeof AppStoreModule;
  /** Restores as the app does; `during` runs while the new database is being filled. */
  restore(options?: { during?: () => void; failSwap?: boolean }): Promise<string>;
  app: AppStore | null;
}

let sources = '';
let backup = '';

const storedKey = (): string | undefined => mockKeys.get(KEY_ITEM);
const files = (): string[] => mockFs.readdirSync(mockPhone.dir).filter((name) => name.endsWith('.db'));

async function closeAll(): Promise<void> {
  for (const driver of mockOpen) await driver.close().catch(() => undefined);
  mockOpen.clear();
}

/** The app starts: nothing in memory is left of the run before. */
async function start(): Promise<Running> {
  await closeAll();
  jest.resetModules();
  const store = jest.requireActual<typeof AppStoreModule>('@/data/appStore');
  const { phoneBackupHost } = jest.requireActual<typeof BackupHostModule>('@/data/backup/host');
  const { restoreFrom } = jest.requireActual<typeof RestoreModule>('@/data/backup/restore');
  const running: Running = {
    store,
    app: await store.openAppStore().catch(() => null),
    restore: ({ during, failSwap = false } = {}) => {
      const host = phoneBackupHost({
        app: () => running.app,
        exclusive: (task) => task(),
        settle: async () => undefined,
        quiesce: async () => undefined,
        closed: () => {
          running.app = null;
        },
        reopened: (app) => {
          running.app = app;
        },
        publish: () => undefined,
      });
      const folder = host.restore.folder;
      const plan: RestorePlan = {
        source: { path: backup, key: '' },
        version: SCHEMA_VERSION,
        patch: async () => {
          during?.();
          return { set: {}, clearPrefixes: [] };
        },
        onProgress: () => undefined,
        onCommitted: () => undefined,
      };
      const rename = (): never => {
        throw new Error('disk I/O error');
      };
      return host.exclusive(() => restoreFrom(failSwap ? { ...host.restore, folder: { ...folder, rename } } : host.restore, plan));
    },
  };
  return running;
}

async function bandInUse(running: Running): Promise<string | null> {
  return running.app === null ? null : bandOf(running.app.driver);
}

function fail(): never {
  throw new Error('the restore was stopped');
}

beforeAll(async () => {
  sources = mockFs.mkdtempSync(mockPath.join(tmpdir(), 'openhoop-key-backup-'));
  backup = await makeBackup(sources);
});

afterAll(() => mockFs.rmSync(sources, { recursive: true, force: true }));

beforeEach(() => {
  mockPhone.dir = mockFs.mkdtempSync(mockPath.join(tmpdir(), 'openhoop-key-'));
  mockPhone.nextKey = 1;
  mockKeys.clear();
  Object.assign(mockKeyStore, { silent: false, broken: false });
});

afterEach(async () => {
  await closeAll();
  mockFs.rmSync(mockPhone.dir, { recursive: true, force: true });
});

async function phoneInUse(): Promise<{ running: Running; key: string }> {
  const running = await start();
  if (running.app === null) throw new Error('The first start failed');
  await seedBand(running.app.driver, OLD_BAND, []);
  return { running, key: storedKey() ?? '' };
}

const lose = (): void => void mockKeys.delete(KEY_ITEM);
const damage = (): void => void mockKeys.set(KEY_ITEM, DAMAGED);

describe('a restore while the database is open', () => {
  describe.each([
    ['lost', lose, undefined],
    ['damaged', damage, DAMAGED],
  ])('and the stored key is %s', (_name, breakKey, setAside) => {
    it('keeps the current database when it stops before the swap', async () => {
      const { running, key } = await phoneInUse();
      breakKey();
      await expect(running.restore({ during: fail })).rejects.toThrow('the restore was stopped');
      expect(await bandInUse(running)).toBe(OLD_BAND);
      expect(await bandInUse(await start())).toBe(OLD_BAND);
      expect(storedKey()).toBe(key);
      expect(mockKeys.get(REPLACED_ITEM)).toBe(setAside);
    });

    it('keeps the current database when the swap fails', async () => {
      const { running, key } = await phoneInUse();
      breakKey();
      await expect(running.restore({ failSwap: true })).rejects.toThrow('disk I/O error');
      expect(await bandInUse(running)).toBe(OLD_BAND);
      expect(await bandInUse(await start())).toBe(OLD_BAND);
      expect(storedKey()).toBe(key);
    });

    it('opens the restored database after the restart', async () => {
      const { running, key } = await phoneInUse();
      breakKey();
      expect(await running.restore()).toBe('restarting');
      expect(await bandInUse(await start())).toBe(NEW_BAND);
      expect(storedKey()).toBe(key);
      expect(mockKeys.get(REPLACED_ITEM)).toBe(setAside);
    });

    it('opens the restored database when the key broke halfway', async () => {
      const { running, key } = await phoneInUse();
      expect(await running.restore({ during: breakKey })).toBe('restarting');
      expect(await bandInUse(await start())).toBe(NEW_BAND);
      expect(storedKey()).toBe(key);
    });
  });

  it('builds the new database without touching the key store', async () => {
    const { running, key } = await phoneInUse();
    Object.assign(mockKeyStore, { reads: 0, writes: 0 });
    for (let step = 0; step < 2; step++) await (await running.store.openStagingDatabase()).close();
    expect(mockKeyStore).toMatchObject({ reads: 0, writes: 0 });
    expect(storedKey()).toBe(key);
  });

  it('does not swap when the key store gives nothing back, and the current database survives', async () => {
    const { running, key } = await phoneInUse();
    mockKeyStore.silent = true;
    await expect(running.restore()).rejects.toThrow('The stored database key is missing or cannot be read');
    expect(files()).toEqual(['openhoop.db']);
    expect(await bandInUse(running)).toBe(OLD_BAND);
    mockKeyStore.silent = false;
    expect(await bandInUse(await start())).toBe(OLD_BAND);
    expect(storedKey()).toBe(key);
  });

  it.each([
    ['cannot be written', () => void (mockKeyStore.broken = true)],
    ['gives nothing back', () => void (mockKeyStore.silent = true)],
  ])('says so when it stops and the key store %s', async (_name, breakStore) => {
    const { running, key } = await phoneInUse();
    lose();
    const stopped = await running
      .restore({
        during: () => {
          breakStore();
          fail();
        },
      })
      .catch((error: unknown) => error);
    expect(stopped).toMatchObject({ name: 'DatabaseKeyNotKeptError' });
    expect(String(stopped)).not.toContain(key);
    expect(await bandInUse(running)).toBe(OLD_BAND);
    Object.assign(mockKeyStore, { broken: false, silent: false });
    await expect(running.restore({ during: fail })).rejects.toThrow('the restore was stopped');
    expect(storedKey()).toBe(key);
    expect(await bandInUse(await start())).toBe(OLD_BAND);
  });

  it('waits for an open that is still running', async () => {
    const { key } = await phoneInUse();
    await closeAll();
    jest.resetModules();
    const store = jest.requireActual<typeof AppStoreModule>('@/data/appStore');
    const opening = store.openAppStore();
    const staging = await store.openStagingDatabase();
    await staging.close();
    expect(Buffer.from((await opening).key).toString('hex')).toBe(key);
    lose();
    expect(await store.databaseKeyForAttach()).toBe(`x'${key}'`);
    expect(storedKey()).toBeUndefined();
  });
});

describe('a restore while the database cannot be opened', () => {
  it.each([
    ['lost', lose, undefined],
    ['damaged', damage, DAMAGED],
  ])('makes one new key when the stored one is %s and keeps what was there', async (_name, breakKey, setAside) => {
    const { key } = await phoneInUse();
    breakKey();
    const running = await start();
    expect(running.app).toBeNull();
    expect(await running.restore()).toBe('restarting');
    expect(await bandInUse(await start())).toBe(NEW_BAND);
    expect(storedKey()).toMatch(/^[0-9a-f]{64}$/);
    expect(storedKey()).not.toBe(key);
    expect(mockKeys.get(REPLACED_ITEM)).toBe(setAside);
  });

  it('leaves the stored value alone when the restore stops', async () => {
    await phoneInUse();
    damage();
    const running = await start();
    await expect(running.restore({ during: fail })).rejects.toThrow('the restore was stopped');
    expect([...mockKeys]).toEqual([[KEY_ITEM, DAMAGED]]);
  });

  it('uses the stored key when that one is usable', async () => {
    const before = await phoneInUse();
    await before.running.app?.driver.exec('PRAGMA application_id = 5');
    const running = await start();
    expect(running.app).toBeNull();
    expect(await running.restore()).toBe('restarting');
    expect(await bandInUse(await start())).toBe(NEW_BAND);
    expect([...mockKeys]).toEqual([[KEY_ITEM, before.key]]);
  });
});

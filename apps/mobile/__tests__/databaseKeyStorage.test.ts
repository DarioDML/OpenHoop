import { openAppStore, openStagingDatabase, storeStagingKey } from '@/data/appStore';
import { DatabaseKeyError } from '@/data/databaseKey';

const mockFiles: string[] = [];
const mockKeys = new Map<string, string>();
const mockOpened: string[] = [];

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));
jest.mock('expo-file-system', () => {
  class MockFile {
    readonly name: string;
    constructor(name: string) {
      this.name = name;
    }
  }
  class MockDirectory {
    readonly uri = 'file:///databases';
    readonly exists = true;
    list(): MockFile[] {
      return mockFiles.map((name) => new MockFile(name));
    }
  }
  return { File: MockFile, Directory: MockDirectory, Paths: { cache: { uri: 'file:///cache' } }, FileMode: { ReadOnly: 'r', WriteOnly: 'w' } };
});
jest.mock('expo-sqlite', () => ({ defaultDatabaseDirectory: '/databases' }));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(7) }));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItemAsync: jest.fn(async (key: string) => mockKeys.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => void mockKeys.set(key, value)),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('@/data/expoSqliteDriver', () => ({
  openExpoDriver: jest.fn(async (name: string) => {
    mockOpened.push(name);
    return {};
  }),
}));

beforeEach(() => {
  mockFiles.splice(0, mockFiles.length, 'openhoop.db');
  mockKeys.clear();
  mockOpened.length = 0;
});

describe('a phone that has the database but not its key', () => {
  it('opens nothing and writes no new key', async () => {
    await expect(openAppStore()).rejects.toBeInstanceOf(DatabaseKeyError);
    expect(mockKeys.size).toBe(0);
    expect(mockOpened).toEqual([]);
  });

  it('can still put a backup back, which makes a new key', async () => {
    await openStagingDatabase();
    expect(mockKeys.size).toBe(0);
    await storeStagingKey();
    expect([...mockKeys.values()]).toEqual(['07'.repeat(32)]);
    expect(mockOpened).toEqual(['openhoop-staging.db']);
  });
});

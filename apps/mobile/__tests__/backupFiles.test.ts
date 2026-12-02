import { strToU8, zipSync } from 'fflate';

const mockFiles = new Map<string, Uint8Array>();
const mockStore = new Map<string, string>();
let mockRandom = 0;

jest.mock('expo-file-system', () => {
  const join = (parts: Array<string | { uri: string }>): string => parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  class MockFile {
    uri: string;
    name: string;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = join(parts);
      this.name = this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }
    get exists(): boolean {
      return mockFiles.has(this.uri);
    }
    get size(): number {
      return mockFiles.get(this.uri)?.length ?? 0;
    }
    create(): void {
      mockFiles.set(this.uri, new Uint8Array(0));
    }
    delete(): void {
      mockFiles.delete(this.uri);
    }
    open() {
      let offset = 0;
      const uri = this.uri;
      return {
        async readBytes(length: number): Promise<Uint8Array> {
          const all = mockFiles.get(uri) ?? new Uint8Array(0);
          const out = all.slice(offset, offset + length);
          offset += out.length;
          return out;
        },
        async writeBytes(bytes: Uint8Array): Promise<void> {
          const all = mockFiles.get(uri) ?? new Uint8Array(0);
          const next = new Uint8Array(all.length + bytes.length);
          next.set(all);
          next.set(bytes, all.length);
          mockFiles.set(uri, next);
        },
        close(): void {},
      };
    }
  }
  class MockDirectory {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = join(parts);
    }
  }
  return { File: MockFile, Directory: MockDirectory, Paths: { cache: { uri: 'file:///cache' } }, FileMode: { ReadOnly: 'r', WriteOnly: 'w' } };
});
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(), isAvailableAsync: jest.fn() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => void mockStore.set(key, value)),
}));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => Uint8Array.from({ length: n }, (_, i) => (i + mockRandom) & 0xff) }));

import { unzip } from '@/data/backup/files';
import { ZipLimitError } from '@/data/backup/source';
import type * as InstallIdModuleType from '@/data/installId';

type InstallIdModule = typeof InstallIdModuleType;

const FOLDER = 'file:///cache/openhoop-restore-1';

function picked(bytes: number) {
  return { name: 'export.zip', path: '/cache/openhoop-restore-1/picked', folderUri: FOLDER, bytes, kind: 'zip' as const };
}

beforeEach(() => {
  mockFiles.clear();
  mockStore.clear();
});

describe('unzip', () => {
  it('writes the database beside the zip and removes the zip', async () => {
    const database = strToU8(`SQLite format 3\u0000${'x'.repeat(5000)}`, true);
    mockFiles.set(`${FOLDER}/picked`, zipSync({ 'openhoop.db': [database, { level: 6 }] }));
    const inside = await unzip(picked(1), 1024 * 1024);
    expect(inside).toMatchObject({ name: 'export.zip', kind: 'plain', bytes: database.length, folderUri: FOLDER });
    expect([...mockFiles.keys()]).toEqual([`${FOLDER}/openhoop.db`]);
  });

  it('leaves nothing behind when the zip inflates past the limit', async () => {
    mockFiles.set(`${FOLDER}/picked`, zipSync({ 'openhoop.db': [new Uint8Array(8 * 1024 * 1024), { level: 9 }] }));
    await expect(unzip(picked(1), 512 * 1024)).rejects.toThrow(ZipLimitError);
    expect(mockFiles.has(`${FOLDER}/openhoop.db`)).toBe(false);
  });

  it('leaves nothing behind when the zip holds no database', async () => {
    mockFiles.set(`${FOLDER}/picked`, zipSync({ 'devices.csv': strToU8('a,b') }));
    expect(await unzip(picked(1), 1024)).toBeNull();
    expect(mockFiles.size).toBe(0);
  });
});

describe('the install id', () => {
  it('is made once, kept in secure storage and replaced when what is stored is not one', async () => {
    let installId: () => Promise<string> = async () => '';
    jest.isolateModules(() => {
      installId = jest.requireActual<InstallIdModule>('@/data/installId').installId;
    });
    mockRandom = 1;
    const first = await installId();
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(mockStore.get('openhoop.install.id')).toBe(first);
    mockRandom = 9;
    expect(await installId()).toBe(first);
  });

  it('replaces a stored value that is not an install id', async () => {
    mockStore.set('openhoop.install.id', 'not hex');
    let fresh = '';
    await jest.isolateModulesAsync(async () => {
      const { installId } = jest.requireActual<InstallIdModule>('@/data/installId');
      mockRandom = 3;
      fresh = await installId();
    });
    expect(fresh).toMatch(/^[0-9a-f]{32}$/);
    expect(mockStore.get('openhoop.install.id')).toBe(fresh);
  });
});

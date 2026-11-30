import { readFileSync } from 'fs';
import { join } from 'path';

const mockDirs = new Set<string>();
const mockDeleted: string[] = [];
let mockBroken: string | null = null;
const mockExports = jest.fn();

jest.mock('expo-file-system', () => {
  class Directory {
    readonly uri: string;
    constructor(...parts: ReadonlyArray<string | Directory>) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    get name(): string {
      return this.uri.split('/').pop() ?? '';
    }
    get exists(): boolean {
      return mockDirs.has(this.uri);
    }
    list(): Directory[] {
      return [...mockDirs].filter((uri) => uri.startsWith(`${this.uri}/`) && !uri.slice(this.uri.length + 1).includes('/')).map((uri) => new Directory(uri));
    }
    delete(): void {
      if (this.uri === mockBroken) throw new Error('locked');
      mockDirs.delete(this.uri);
      mockDeleted.push(this.uri);
    }
  }
  class File extends Directory {}
  return { Directory, File, Paths: { cache: new Directory('file:///cache'), document: new Directory('file:///documents') } };
});

jest.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: async () => undefined }));

jest.mock('@/data/exportData', () => ({ removeLeftoverExports: () => mockExports() }));

import { removeLeftoverShares } from '@/data/leftoverShares';

const SHARES = ['vital-share', 'cuff-share', 'ecg-share', 'history-samples-share', 'donation-1'].map((name) => `file:///cache/${name}`);

beforeEach(() => {
  mockDirs.clear();
  mockDeleted.length = 0;
  mockBroken = null;
  mockExports.mockReset();
  mockDirs.add('file:///cache');
});

describe('removeLeftoverShares', () => {
  it('deletes the vital export folder with every other share folder and nothing else', () => {
    for (const uri of [...SHARES, 'file:///cache/keep', 'file:///documents/keep']) mockDirs.add(uri);
    removeLeftoverShares();
    expect([...mockDeleted].sort()).toEqual([...SHARES].sort());
    expect(mockDirs.has('file:///cache/keep')).toBe(true);
    expect(mockExports).toHaveBeenCalledTimes(1);
  });

  it('still deletes the others when one folder cannot be deleted', () => {
    for (const uri of SHARES) mockDirs.add(uri);
    mockBroken = 'file:///cache/cuff-share';
    mockExports.mockImplementationOnce(() => {
      throw new Error('locked');
    });
    removeLeftoverShares();
    expect([...mockDeleted].sort()).toEqual(SHARES.filter((uri) => uri !== mockBroken).sort());
  });

  it('runs at app start and when all data is deleted', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'data', 'controller.ts'), 'utf8');
    const body = (from: string, to: string): string => source.slice(source.indexOf(from), source.indexOf(to));
    expect(body('private async startOnce()', 'this.app = await openAppStore()')).toContain('removeLeftoverShares();');
    expect(body('deleteAllData = async', 'listDonationDays = async')).toContain('removeLeftoverShares();');
  });
});

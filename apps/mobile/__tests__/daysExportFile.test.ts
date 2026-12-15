const mockDirs = new Set<string>();
const mockTexts = new Map<string, string>();
const mockSharedText = new Map<string, string | undefined>();
const mockShare = jest.fn(async (uri: string, _options: { mimeType: string }) => {
  mockSharedText.set(uri, mockTexts.get(uri));
});
let mockShareable = true;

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
    create(): void {
      mockDirs.add(this.uri);
    }
    list(): Directory[] {
      return [...mockDirs].filter((uri) => uri.startsWith(`${this.uri}/`) && !uri.slice(this.uri.length + 1).includes('/')).map((uri) => new Directory(uri));
    }
    delete(): void {
      for (const uri of [...mockDirs]) if (uri === this.uri || uri.startsWith(`${this.uri}/`)) mockDirs.delete(uri);
    }
  }
  class File extends Directory {
    async write(text: string): Promise<void> {
      await new Promise((resolve) => setTimeout(resolve, 5));
      mockTexts.set(this.uri, text);
    }
  }
  return { Directory, File, FileMode: { ReadOnly: 0, WriteOnly: 1 }, Paths: { cache: new Directory('file:///cache') } };
});

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

jest.mock('expo-sharing', () => ({ isAvailableAsync: async () => mockShareable, shareAsync: (uri: string, options: { mimeType: string }) => mockShare(uri, options) }));

import { buildDaysExport, serializeDaysExport } from '@openhoop/core/days-json';
import { AppError } from '@/data/errors';
import { DAYS_FILE_NAME, shareTextFile } from '@/data/exportData';

beforeEach(() => {
  mockDirs.clear();
  mockTexts.clear();
  mockShare.mockClear();
  mockSharedText.clear();
  mockShareable = true;
  mockDirs.add('file:///cache');
});

describe('shareTextFile', () => {
  it('writes the days file, offers it to share as JSON and removes it afterwards', async () => {
    const text = serializeDaysExport(buildDaysExport([], { generatedAt: new Date('2030-01-01T08:00:00Z'), appVersion: '9.9.9' }));
    await shareTextFile(DAYS_FILE_NAME, text, 'application/json');
    expect(mockShare).toHaveBeenCalledTimes(1);
    const [uri, options] = mockShare.mock.calls[0] ?? ['', { mimeType: '' }];
    expect(uri).toMatch(/\/openhoop_days\.json$/);
    expect(options.mimeType).toBe('application/json');
    expect(mockSharedText.get(uri)).toBe(text);
    expect(text.endsWith('}\n')).toBe(true);
    expect([...mockDirs]).toEqual(['file:///cache']);
  });

  it('writes nothing when the phone cannot share', async () => {
    mockShareable = false;
    await expect(shareTextFile(DAYS_FILE_NAME, '{}\n', 'application/json')).rejects.toBeInstanceOf(AppError);
    expect(mockTexts.size).toBe(0);
    expect(mockShare).not.toHaveBeenCalled();
  });
});

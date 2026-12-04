const mockFiles = new Map<string, boolean>();
const mockDeleted: string[] = [];
const mockDownload = jest.fn();

jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  Directory: class MockDirectory {
    mockUri: string;
    constructor(...parts: string[]) {
      this.mockUri = parts.join('/');
    }
    get exists() {
      return mockFiles.get(this.mockUri) ?? false;
    }
    create() {
      mockFiles.set(this.mockUri, true);
    }
    delete() {
      mockDeleted.push(this.mockUri);
      mockFiles.delete(this.mockUri);
    }
    get uri() {
      return this.mockUri;
    }
    toString() {
      return this.mockUri;
    }
  },
  File: class MockFile {
    mockUri: string;
    constructor(...parts: unknown[]) {
      this.mockUri = parts.map((part) => (typeof part === 'string' ? part : String(part))).join('/');
    }
    get uri() {
      return this.mockUri;
    }
    get exists() {
      return mockFiles.get(this.mockUri) ?? false;
    }
    delete() {
      mockDeleted.push(this.mockUri);
      mockFiles.delete(this.mockUri);
    }
  },
}));
jest.mock('expo-file-system/legacy', () => ({ getContentUriAsync: jest.fn() }));
jest.mock('expo-intent-launcher', () => ({ startActivityAsync: jest.fn() }));
jest.mock('expo-crypto', () => ({ CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digest: jest.fn() }));
jest.mock('@/net/download', () => ({ netDownload: (...args: unknown[]) => mockDownload(...args) }));

import { clearUpdateDownloads, nativeInstallDeps } from '@/data/apkInstallNative';

const URL_APK = 'https://github.com/DarioDML/OpenHoop/releases/download/v0.3.0/OpenHoop-android.apk';

describe('native install files', () => {
  beforeEach(() => {
    mockFiles.clear();
    mockDeleted.length = 0;
    mockDownload.mockReset();
  });

  it('removes a partly downloaded file when the download fails', async () => {
    mockDownload.mockImplementation(async (_feature: string, _url: string, target: { uri: string }) => {
      mockFiles.set(target.uri, true);
      throw new Error('connection reset');
    });
    await expect(nativeInstallDeps().download(URL_APK, () => undefined)).rejects.toThrow('connection reset');
    expect(mockDeleted.some((uri) => uri.endsWith('.apk'))).toBe(true);
    expect([...mockFiles.keys()].some((uri) => uri.endsWith('.apk'))).toBe(false);
  });

  it('gives every attempt its own file name', async () => {
    const names: string[] = [];
    mockDownload.mockImplementation(async (_feature: string, _url: string, target: { uri: string }) => {
      names.push(target.uri);
      return target;
    });
    const native = nativeInstallDeps();
    await native.download(URL_APK, () => undefined);
    await native.download(URL_APK, () => undefined);
    expect(new Set(names).size).toBe(2);
  });

  it('empties the download folder', () => {
    mockFiles.set('file:///cache/updates', true);
    clearUpdateDownloads();
    expect(mockDeleted).toContain('file:///cache/updates');
  });
});

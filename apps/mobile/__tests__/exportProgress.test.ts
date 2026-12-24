import { exportCsv, exportCsvParts, exportJsonParts, exportRowEstimate, openStore, type DeviceRow, type SqlDriver, type Store } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { strFromU8, unzipSync } from 'fflate';

import type { AppStore } from '@/data/appStore';
import { EXPORT_TABLES, ExportCancelledError, exportAll, progressReporter, type ExportStepProgress } from '@/data/exportData';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));

const mockFiles = new Map<string, Uint8Array>();
const mockDirs = new Set<string>();
const mockShared: Uint8Array[] = [];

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
      return mockDirs.has(this.uri) || mockFiles.has(this.uri);
    }
    create(): void {
      mockDirs.add(this.uri);
    }
    list(): Directory[] {
      return [...mockDirs].filter((uri) => uri.startsWith(`${this.uri}/`) && !uri.slice(this.uri.length + 1).includes('/')).map((uri) => new Directory(uri));
    }
    delete(): void {
      for (const uri of [...mockDirs]) if (uri === this.uri || uri.startsWith(`${this.uri}/`)) mockDirs.delete(uri);
      for (const uri of [...mockFiles.keys()]) if (uri === this.uri || uri.startsWith(`${this.uri}/`)) mockFiles.delete(uri);
    }
  }
  class File extends Directory {
    override create(): void {
      mockFiles.set(this.uri, new Uint8Array(0));
    }
    writeSync(bytes: Uint8Array): void {
      mockFiles.set(this.uri, bytes.slice());
    }
    open() {
      const uri = this.uri;
      let offset = 0;
      return {
        writeBytes: async (chunk: Uint8Array) => {
          const before = mockFiles.get(uri) ?? new Uint8Array(0);
          const next = new Uint8Array(before.length + chunk.length);
          next.set(before);
          next.set(chunk, before.length);
          mockFiles.set(uri, next);
        },
        readBytes: async (length: number) => {
          const chunk = (mockFiles.get(uri) ?? new Uint8Array(0)).slice(offset, offset + length);
          offset += chunk.length;
          return chunk;
        },
        close: () => undefined,
      };
    }
  }
  return { Directory, File, FileMode: { ReadOnly: 'r', WriteOnly: 'w' }, Paths: { cache: new Directory('file:///cache') } };
});

jest.mock('expo-sharing', () => ({
  isAvailableAsync: async () => true,
  shareAsync: async (uri: string) => {
    const bytes = mockFiles.get(uri);
    if (bytes === undefined) throw new Error('nothing to share');
    mockShared.push(bytes);
  },
}));

const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'sim:1', name: 'Demo', model: '5.0', firmware: '50.38.1.0', serial: 'SIM-1', ownerSince: null, configSnapshot: null };

describe('export progress', () => {
  let driver: SqlDriver;
  let store: Store;
  let app: AppStore;

  beforeEach(async () => {
    mockFiles.clear();
    mockDirs.clear();
    mockShared.length = 0;
    mockDirs.add('file:///cache');
    driver = openNodeDriver(':memory:');
    store = await openStore(driver);
    const device = await store.upsertDevice(DEVICE);
    for (let t = 1_000; t < 1_250; t++) {
      await driver.run('INSERT INTO samples_1hz (device_id, t, source, hr, rr) VALUES (?, ?, ?, ?, ?)', [device.id, t, 'history', 60 + (t % 9), '']);
    }
    await driver.run('INSERT INTO samples_1hz (device_id, t, source, hr, rr) VALUES (?, ?, ?, ?, ?)', [device.id, 1_100, 'live', 70, '']);
    app = { store, driver: driver as unknown as AppStore['driver'], databaseName: 'demo.db', key: new Uint8Array(32), restoreUndone: false };
  });

  afterEach(async () => {
    await driver.close();
  });

  const smallPages = (parts: typeof exportCsvParts): typeof exportCsvParts => (s, table, onPart, _pageRows, onRows, month) => parts(s, table, onPart, 40, onRows, month);

  it('estimates samples from each band first and last second and counts the other tables', async () => {
    expect(await exportRowEstimate(store, 'samples_1hz')).toBe(250);
    expect(await exportRowEstimate(store, 'devices')).toBe(1);
    expect(await exportRowEstimate(store, 'events')).toBe(0);
  });

  it('moves from zero to the whole and stops reporting before the share menu opens', async () => {
    const seen: (ExportStepProgress | null)[] = [];
    await exportAll(app, smallPages(exportCsvParts), {}, { content: 'csv', estimate: exportRowEstimate, onProgress: (progress) => seen.push(progress) });

    const fractions = seen.flatMap((progress) => (progress === null ? [] : [progress.fraction ?? -1]));
    expect(seen[0]).toEqual({ step: 'tables', fraction: 0 });
    expect(seen.at(-1)).toBeNull();
    expect(fractions.at(-1)).toBe(1);
    expect(fractions).toEqual([...fractions].sort((a, b) => a - b));
    expect(new Set(fractions).size).toBe(fractions.length);
    expect(fractions.length).toBeGreaterThan(5);

    const [zip] = mockShared;
    if (zip === undefined) throw new Error('no zip shared');
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual(EXPORT_TABLES.map((table) => (table === 'samples_1hz' ? 'samples_1hz_1970-01.csv' : `${table}.csv`)).sort());
    expect(strFromU8(files['samples_1hz_1970-01.csv'] ?? new Uint8Array(0))).toBe(await exportCsv(store, 'samples_1hz'));
  });

  it('writes the per-second samples as one file per month, as CSV and as JSON, and still counts to the whole', async () => {
    const march = Date.UTC(2026, 2, 1) / 1000;
    for (const t of [march - 1, march, march + 1]) await driver.run('INSERT INTO samples_1hz (device_id, t, source, hr, rr) VALUES (1, ?, ?, 61, ?)', [t, 'history', '']);
    const seen: (ExportStepProgress | null)[] = [];
    await exportAll(app, exportCsvParts, {}, { content: 'csv', estimate: async () => 1, onProgress: (progress) => seen.push(progress) });
    await exportAll(app, exportCsvParts, {}, { content: 'json', jsonFor: exportJsonParts });
    const [csv, json] = mockShared.map((zip) => unzipSync(zip));
    const samples = (files: Record<string, Uint8Array> | undefined): string[] => Object.keys(files ?? {}).filter((name) => name.startsWith('samples_1hz'));
    expect(samples(csv)).toEqual(['samples_1hz_1970-01.csv', 'samples_1hz_2026-02.csv', 'samples_1hz_2026-03.csv']);
    expect(samples(json)).toEqual(['samples_1hz_1970-01.json', 'samples_1hz_2026-02.json', 'samples_1hz_2026-03.json']);
    expect(strFromU8(csv?.['samples_1hz_2026-03.csv'] ?? new Uint8Array(0)).split('\r\n')).toHaveLength(4);
    expect(JSON.parse(strFromU8(json?.['samples_1hz_2026-02.json'] ?? new Uint8Array(0)))).toMatchObject([{ t: march - 1, hr: 61 }]);
    expect(seen.at(-2)).toEqual({ step: 'tables', fraction: 1 });
  });

  it('counts JSON rows the same way', async () => {
    const seen: (ExportStepProgress | null)[] = [];
    await exportAll(app, exportCsvParts, {}, { content: 'json', jsonFor: smallPages(exportJsonParts), estimate: exportRowEstimate, onProgress: (progress) => seen.push(progress) });
    expect(seen.at(-2)).toEqual({ step: 'tables', fraction: 1 });
  });

  it('shows no percentage when nothing estimates the rows', async () => {
    const seen: (ExportStepProgress | null)[] = [];
    await exportAll(app, exportCsvParts, {}, { content: 'csv', onProgress: (progress) => seen.push(progress) });
    expect(seen).toEqual([{ step: 'tables', fraction: null }, null]);
  });

  it('stops between parts once cancelled, shares nothing and leaves no folder behind', async () => {
    const abort = new AbortController();
    const seen: (ExportStepProgress | null)[] = [];
    const run = exportAll(app, smallPages(exportCsvParts), {}, {
      content: 'csv',
      estimate: exportRowEstimate,
      signal: abort.signal,
      onProgress: (progress) => {
        seen.push(progress);
        if ((progress?.fraction ?? 0) > 0.3) abort.abort();
      },
    });
    await expect(run).rejects.toBeInstanceOf(ExportCancelledError);
    expect(mockShared).toHaveLength(0);
    expect(seen).not.toContain(null);
    expect([...mockDirs]).toEqual(['file:///cache']);
    expect(mockFiles.size).toBe(0);
  });

  it('does not start once cancelled', async () => {
    const abort = new AbortController();
    abort.abort();
    await expect(exportAll(app, exportCsvParts, {}, { content: 'csv', signal: abort.signal })).rejects.toBeInstanceOf(ExportCancelledError);
    expect(mockShared).toHaveLength(0);
  });
});

describe('progressReporter', () => {
  it('passes a change on only when the step or the whole percentage changes', () => {
    const seen: ExportStepProgress[] = [];
    const report = progressReporter((progress) => seen.push(progress));
    for (const fraction of [0, 0.001, 0.009, 0.01, 0.015, 0.5, 0.999, 1, 1.2]) report({ step: 'tables', fraction });
    report({ step: 'database', fraction: null });
    report({ step: 'database', fraction: null });
    expect(seen).toEqual([
      { step: 'tables', fraction: 0 },
      { step: 'tables', fraction: 0.01 },
      { step: 'tables', fraction: 0.5 },
      { step: 'tables', fraction: 0.99 },
      { step: 'tables', fraction: 1 },
      { step: 'database', fraction: null },
    ]);
  });
});

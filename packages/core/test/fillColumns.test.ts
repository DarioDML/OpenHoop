import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { itemAt } from '@openhoop/protocol/guards';
import { FILL_BYTES_PER_STEP, SAMPLE_DECODER_VERSION, SAMPLE_DECODER_VERSION_KEY, fillSampleColumns, openStore, sampleFillPending } from '../src/index';
import type { DeviceRow, SampleRow, Store } from '../src/index';
import { openStrictDriver } from './strictDriver';
import { simulateDays, toFrame } from './sampleFactory';

const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA:BB:CC', name: 'MG', model: 'MG', firmware: '50.43.2.0', serial: null, ownerSince: null, configSnapshot: null };
const CHUNK = 20;
const CHUNKS = 5;

describe('fillSampleColumns', () => {
  let store: Store;
  let deviceId: number;
  let rows: SampleRow[];

  async function commitOld(id: number): Promise<void> {
    for (let from = 0; from < rows.length; from += CHUNK) {
      const part = rows.slice(from, from + CHUNK).map((row) => ({ ...row, deviceId: id }));
      await store.commitChunk(
        { deviceId: id, endToken: null, frames: part.map((row, i) => toFrame(row, i)), clockOffsetS: 0, receivedAt: 1 },
        part.map((row) => ({ ...row, auxTempC: null, hrQuality: null })),
        {
          events: [],
          console: [],
          unknownFrames: 0,
          syncState: { deviceId: id, lastEndToken: null, lastSyncAt: 1, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null },
        },
      );
    }
  }

  const stored = (id: number): Promise<SampleRow[]> => store.samplesBetween(id, 0, 2 ** 40);
  const added = (samples: readonly SampleRow[]): unknown[] => samples.map((s) => [s.t, s.auxTempC, s.hrQuality]);
  const others = (samples: readonly SampleRow[]): unknown[] => samples.map(({ auxTempC: _aux, hrQuality: _quality, ...rest }) => rest);

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
    rows = simulateDays(deviceId, { days: 1 })
      .slice(0, CHUNK * CHUNKS)
      .map((row, i) => ({ ...row, auxTempC: 30 + (i % 30) / 10, hrQuality: 200 + (i % 50) }));
    await commitOld(deviceId);
    await store.setSetting(SAMPLE_DECODER_VERSION_KEY, '4');
  });
  afterEach(async () => {
    await store.driver.close();
  });

  it('adds the new values and leaves everything else as it was', async () => {
    const before = await stored(deviceId);
    expect(before.every((s) => s.auxTempC === null && s.hrQuality === null)).toBe(true);
    expect(await fillSampleColumns(store)).toBe(true);
    const after = await stored(deviceId);
    expect(added(after)).toEqual(added(rows));
    expect(others(after)).toEqual(others(before));
    expect(await store.getSetting(SAMPLE_DECODER_VERSION_KEY)).toBe(String(SAMPLE_DECODER_VERSION));
  });

  it('works in steps and goes on where it stopped', async () => {
    for (let i = 0; i < 40; i++) await commitOld((await store.upsertDevice({ ...DEVICE, bleId: `BAND-${i}` })).id);
    let steps = 1;
    while (!(await fillSampleColumns(store, 50_000))) {
      steps++;
      expect(await store.getSetting(SAMPLE_DECODER_VERSION_KEY)).toBe('4');
    }
    expect(steps).toBeGreaterThan(5);
    for (const device of await store.listDevices()) expect(added(await stored(device.id))).toEqual(added(rows));
  });

  it.each([
    ['holds no samples', (i: number) => Array.from({ length: 10 }, (_, k) => new Uint8Array(1_240).fill((i + k) % 256)), false],
    ['is damaged', (i: number) => [Uint8Array.of(i)], true],
  ] as const)('stops for a pause as well when every chunk %s', async (_name, frames, damaged) => {
    const syncState = { deviceId, lastEndToken: null, lastSyncAt: 1, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null };
    for (let i = 0; i < 60; i++) {
      await store.commitChunk({ deviceId, endToken: null, frames: [...frames(i)], clockOffsetS: 0, receivedAt: 1 }, [], { events: [], console: [], unknownFrames: 0, syncState });
    }
    if (damaged) await store.driver.run('UPDATE raw_chunks SET frames = ? WHERE id > ?', [Uint8Array.of(0), CHUNKS]);
    let steps = 1;
    while (!(await fillSampleColumns(store, 50_000))) steps++;
    expect(steps).toBeGreaterThan(5);
    expect(added(await stored(deviceId))).toEqual(added(rows));
  });

  it('checks its budget after every chunk', async () => {
    expect(await fillSampleColumns(store, 5_000)).toBe(false);
    expect((await stored(deviceId)).filter((s) => s.auxTempC !== null)).toHaveLength(CHUNK);
  });

  it('does not bring back a second that was deleted, nor touch one that did not come from the chunk', async () => {
    const [gone, foreign] = [rows[3]?.t ?? 0, rows[4]?.t ?? 0];
    await store.driver.run('DELETE FROM samples_1hz WHERE t = ?', [gone]);
    await store.driver.run('UPDATE samples_1hz SET chunk_id = NULL WHERE t = ?', [foreign]);
    await fillSampleColumns(store);
    const after = await stored(deviceId);
    expect(after.some((s) => s.t === gone)).toBe(false);
    expect(after.find((s) => s.t === foreign)).toMatchObject({ auxTempC: null, hrQuality: null });
    expect(after.filter((s) => s.auxTempC !== null)).toHaveLength(rows.length - 2);
  });

  it('skips a damaged chunk and fills the rest', async () => {
    const [first] = await store.listChunkIds(deviceId);
    await store.driver.run('UPDATE raw_chunks SET frames = ? WHERE id = ?', [Uint8Array.of(0), first ?? 0]);
    expect(await fillSampleColumns(store)).toBe(true);
    expect((await stored(deviceId)).filter((s) => s.auxTempC === null)).toHaveLength(CHUNK);
  });

  it.each(['3', String(SAMPLE_DECODER_VERSION)])('leaves samples of version %s alone', async (version) => {
    await store.setSetting(SAMPLE_DECODER_VERSION_KEY, version);
    expect(await fillSampleColumns(store)).toBe(true);
    expect((await stored(deviceId)).every((s) => s.auxTempC === null)).toBe(true);
    expect(await store.getSetting(SAMPLE_DECODER_VERSION_KEY)).toBe(version);
  });

  it('says raw chunks are still needed until the last one is read', async () => {
    expect(await sampleFillPending(store)).toBe(true);
    expect(await fillSampleColumns(store, 1)).toBe(false);
    expect(await sampleFillPending(store)).toBe(true);
    while (!(await fillSampleColumns(store, 1)));
    expect(await sampleFillPending(store)).toBe(false);
    await store.setSetting(SAMPLE_DECODER_VERSION_KEY, '');
    expect(await sampleFillPending(store)).toBe(false);
  });

  it('does a few hours of samples per step', () => {
    const seconds = FILL_BYTES_PER_STEP / toFrame(itemAt(rows, 0), 0).length;
    expect(seconds).toBeGreaterThanOrEqual(3_600);
    expect(seconds).toBeLessThanOrEqual(86_400);
  });
});

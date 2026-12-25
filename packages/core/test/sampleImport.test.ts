import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OwnerSinceRequiredError, SAMPLE_CSV_HEADER, importSamples, isSampleCsv, loadOwedRecompute, markRecomputeOwed, openStore, parseSampleCsv } from '../src/index';
import type { DeviceRow, Store } from '../src/index';
import { openNodeDriver } from '../src/node/index';

const T0 = 1_799_990_000;
const NOW = T0 + 10_000;

const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB',
  name: 'WHOOP',
  model: 'MG',
  firmware: '50.43.2.0',
  serial: null,
  ownerSince: T0,
  configSnapshot: null,
};

function csv(...rows: string[]): string {
  return [SAMPLE_CSV_HEADER, ...rows].join('\n');
}

describe('parseSampleCsv', () => {
  it('recognises the header, also behind a byte order mark and with CRLF', () => {
    expect(isSampleCsv(csv())).toBe(true);
    expect(isSampleCsv(`${String.fromCharCode(0xfeff)}${SAMPLE_CSV_HEADER}${String.fromCharCode(13, 10)}`)).toBe(true);
    expect(isSampleCsv('Cycle start time,Cycle end time')).toBe(false);
    expect(parseSampleCsv('t,hr\n1,2', NOW)).toEqual({ rows: [], invalid: 0 });
  });

  it('reads a full row and a row with only a time', () => {
    const parsed = parseSampleCsv(csv(`${T0},61,980 1010,1200,33.25,0.125,STILL`, `${T0 + 1},,,,,,`), NOW);
    expect(parsed.invalid).toBe(0);
    expect(parsed.rows).toEqual([
      { t: T0, hr: 61, rr: [980, 1010], steps: 1200, skinTempC: 33.25, motionG: 0.125, state: 'STILL' },
      { t: T0 + 1, hr: null, rr: [], steps: null, skinTempC: null, motionG: null, state: null },
    ]);
  });

  it('skips rows with a value outside what a band can report and counts them', () => {
    const bad = [
      `${T0},400,,,,,`,
      `${T0},61,150,,,,`,
      `${T0},61,,,90,,`,
      `${T0},61,,,,-1,`,
      `${T0},61,,,,,AWAKE`,
      `${T0},61,,,,`,
      `12,61,,,,,`,
      `${NOW + 1},61,,,,,`,
      `${T0}.5,61,,,,,`,
      `${T0},6e1,,,,,`,
      `${T0},61,900 900 900 900 900 900 900,,,,`,
    ];
    const parsed = parseSampleCsv(csv(...bad, `${T0 + 5},62,,,,,WAKE`), NOW);
    expect(parsed.invalid).toBe(bad.length);
    expect(parsed.rows.map((row) => row.t)).toEqual([T0 + 5]);
  });

  it('keeps the first of two rows for the same second', () => {
    const parsed = parseSampleCsv(csv(`${T0},61,,,,,`, `${T0},99,,,,,`), NOW);
    expect(parsed).toMatchObject({ invalid: 1, rows: [{ t: T0, hr: 61 }] });
  });
});

describe('importSamples', () => {
  let store: Store;
  let deviceId: number;

  const delivered = (newestSampleT: number | null): Promise<void> =>
    store.commitChunk({ deviceId, endToken: null, frames: [], clockOffsetS: null, receivedAt: 1 }, [], {
      events: [],
      console: [],
      unknownFrames: 0,
      syncState: { deviceId, lastEndToken: null, lastSyncAt: 1, newestSampleT, readPage: null, writePage: null, trimPage: null, totalPages: null },
    }).then(() => undefined);

  beforeEach(async () => {
    store = await openStore(openNodeDriver(':memory:'));
    deviceId = (await store.upsertDevice(DEVICE)).id;
    await delivered(T0 + 5_000);
  });

  afterEach(async () => {
    await store.driver.close();
  });

  const rows = (from: number, count: number, hr: number) =>
    parseSampleCsv(csv(...Array.from({ length: count }, (_, k) => `${from + k},${hr},1000,${k},33.5,0.1,WAKE`)), NOW).rows;

  it('adds the rows as history without a chunk', async () => {
    const result = await importSamples(store, deviceId, rows(T0 + 100, 3, 70), T0 + 50_000);
    expect(result).toEqual({ added: 3, present: 0, beforeOwner: 0, afterNewest: 0, range: { from: T0 + 100, to: T0 + 102 } });
    const stored = await store.samplesBetween(deviceId, T0, T0 + 1_000);
    expect(stored).toHaveLength(3);
    expect(stored[0]).toMatchObject({ t: T0 + 100, source: 'history', hr: 70, rr: [1000], steps: 0, skinTempC: 33.5, spo2Raw: null, state: 'WAKE', motionG: 0.1, chunkId: null });
  });

  it('never replaces a second the band already delivered', async () => {
    await store.insertSamples([{ deviceId, t: T0 + 101, source: 'history', hr: 55, rr: [], steps: 9, skinTempC: 30, spo2Raw: 97, state: 'SLEEP', motionG: 0, chunkId: null }]);
    const result = await importSamples(store, deviceId, rows(T0 + 100, 3, 70), T0 + 50_000);
    expect(result).toMatchObject({ added: 2, present: 1 });
    const kept = (await store.samplesBetween(deviceId, T0 + 101, T0 + 102))[0];
    expect(kept).toMatchObject({ hr: 55, spo2Raw: 97, state: 'SLEEP' });
    expect(await importSamples(store, deviceId, rows(T0 + 100, 3, 70), T0 + 50_000)).toEqual({ added: 0, present: 3, beforeOwner: 0, afterNewest: 0, range: null });
  });

  it('leaves out rows from before the owner had the band', async () => {
    const result = await importSamples(store, deviceId, rows(T0 - 2, 4, 70), T0 + 50_000);
    expect(result).toEqual({ added: 2, present: 0, beforeOwner: 2, afterNewest: 0, range: { from: T0, to: T0 + 1 } });
  });

  it('refuses seconds newer than the newest one the band delivered, so a later sync is not shadowed', async () => {
    const result = await importSamples(store, deviceId, rows(T0 + 4_999, 4, 70), T0 + 50_000);
    expect(result).toEqual({ added: 2, present: 0, beforeOwner: 0, afterNewest: 2, range: { from: T0 + 4_999, to: T0 + 5_000 } });
  });

  it('adds nothing for a band that never synced', async () => {
    const other = await store.upsertDevice({ ...DEVICE, bleId: 'EE:FF' });
    expect(await importSamples(store, other.id, rows(T0 + 100, 2, 70), T0 + 50_000)).toEqual({ added: 0, present: 0, beforeOwner: 0, afterNewest: 2, range: null });
  });

  it('owes the days it added readings to, together with the readings or not at all', async () => {
    const twoDaysBefore = T0 + 100 - 2 * 86_400;
    const transaction = store.driver.transaction.bind(store.driver);
    await importSamples(store, deviceId, rows(T0 - 10, 5, 70), T0 + 50_000);
    expect(await loadOwedRecompute(store, deviceId)).toBeNull();

    const failing: Store = { ...store, driver: { ...store.driver, transaction: (fn, options) => transaction((tx) => fn({ ...tx, run: (sql, params) => (sql.includes('settings') ? Promise.reject(new Error('the app was closed')) : tx.run(sql, params)) }), options) } };
    await expect(importSamples(failing, deviceId, rows(T0 + 100, 3, 70), T0 + 50_000)).rejects.toThrow('the app was closed');
    expect(await store.samplesBetween(deviceId, T0, T0 + 1_000)).toEqual([]);

    await importSamples(store, deviceId, rows(T0 + 100, 3, 70), T0 + 50_000);
    expect((await loadOwedRecompute(store, deviceId))?.from).toBe(twoDaysBefore);
  });

  it('leaves earlier owed work alone when it adds nothing', async () => {
    await store.insertSamples([{ deviceId, t: T0 + 100, source: 'history', hr: 55, rr: [], steps: 9, skinTempC: 30, spo2Raw: 97, state: 'SLEEP', motionG: 0, chunkId: null }]);
    const owed = await markRecomputeOwed(store, deviceId, T0);
    await importSamples(store, deviceId, rows(T0 + 100, 1, 70), T0 + 50_000);
    expect(await loadOwedRecompute(store, deviceId)).toEqual(owed);
  });

  it('refuses a band without an owner-since date', async () => {
    const other = await store.upsertDevice({ ...DEVICE, bleId: 'CC:DD', ownerSince: null });
    await expect(importSamples(store, other.id, rows(T0, 1, 70), T0 + 50_000)).rejects.toBeInstanceOf(OwnerSinceRequiredError);
  });
});

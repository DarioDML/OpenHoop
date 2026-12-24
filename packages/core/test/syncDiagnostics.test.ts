import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openStore, syncDiagnostics } from '../src/index';
import type { DeviceRow, Store, SyncStateRow } from '../src/index';
import { openStrictDriver } from './strictDriver';

const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA', name: 'MG', model: 'MG', firmware: null, serial: null, ownerSince: 1, configSnapshot: null };
const T0 = 1_795_700_000;

describe('syncDiagnostics', () => {
  let store: Store;
  let deviceId: number;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
  });
  afterEach(async () => {
    await store.driver.close();
  });

  function state(pages: Partial<SyncStateRow>): SyncStateRow {
    return { deviceId, lastEndToken: null, lastSyncAt: T0, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null, ...pages };
  }

  async function chunk(receivedAt: number, unknownFrames: number, clockOffsetS: number | null, pages: Partial<SyncStateRow> = {}): Promise<void> {
    await store.commitChunk({ deviceId, endToken: null, frames: [Uint8Array.of(receivedAt % 251, unknownFrames)], clockOffsetS, receivedAt }, [], {
      events: [],
      console: [],
      unknownFrames,
      syncState: state(pages),
    });
  }

  it('knows nothing before the first sync', async () => {
    expect(await syncDiagnostics(store, deviceId)).toEqual({ unknownFrames: null, missingRecords: null, skippedParts: null, clockOffsetS: null, readPage: null, writePage: null, trimPage: null });
  });

  it('counts undecodable frames over the chunks of the last sync only, with its clock offset and page pointers', async () => {
    await chunk(T0, 9, 4);
    await chunk(T0 + 86_400, 2, 3);
    await chunk(T0 + 86_430, 1, -2, { readPage: 120, writePage: 180, trimPage: 40 });
    expect(await syncDiagnostics(store, deviceId)).toEqual({ unknownFrames: 3, missingRecords: null, skippedParts: null, clockOffsetS: -2, readPage: 120, writePage: 180, trimPage: 40 });
  });

  it('takes the newest clock offset the last sync has, even when the newest chunk has none', async () => {
    await chunk(T0, 0, 7);
    await chunk(T0 + 30, 0, null);
    expect((await syncDiagnostics(store, deviceId)).clockOffsetS).toBe(7);
  });

  it('counts chunks 599 s apart as one sync and 601 s apart as two', async () => {
    await chunk(T0, 5, 1);
    await chunk(T0 + 599, 2, 1);
    expect((await syncDiagnostics(store, deviceId)).unknownFrames).toBe(7);
    await chunk(T0 + 599 + 601, 1, 1);
    expect((await syncDiagnostics(store, deviceId)).unknownFrames).toBe(1);
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import { decodeFrame, encodeBiometric } from '@openhoop/protocol';
import { Session, openStore, recomputeDays, sampleFromPacket, syncHistory } from '@openhoop/core';
import type { Clock, DeviceRow, Store, SyncResult } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { NOTHING_SEEDED, SimBand, historySample, seedHistory, simulateSecond } from '../src/index';

const NOW_S = Date.UTC(2027, 2, 10, 9, 30, 0) / 1000;
const DAY_S = 86_400;
const HISTORY_DAYS = 2.4;
const PROFILE = { maxHr: 190, birthYear: null, restingHr: null };

const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'sim:11',
  name: 'WHOOP SIM',
  model: '5.0',
  firmware: '50.38.1.0',
  serial: 'SIM-11',
  ownerSince: NOW_S - 2 * DAY_S,
  configSnapshot: null,
};

const clock: Clock = {
  now: () => NOW_S * 1000,
  schedule: (ms, fn) => {
    const handle = setTimeout(fn, Math.max(1, ms));
    return () => clearTimeout(handle);
  },
};

const opened: Store[] = [];

afterEach(async () => {
  for (const store of opened.splice(0)) await store.driver.close();
});

async function freshStore(): Promise<{ store: Store; deviceId: number }> {
  const store = await openStore(openNodeDriver(':memory:'));
  opened.push(store);
  const device = await store.upsertDevice(DEVICE);
  return { store, deviceId: device.id };
}

async function connectedBand(): Promise<{ band: SimBand; session: Session }> {
  const band = new SimBand({ seed: 11, now: () => NOW_S, historyDays: HISTORY_DAYS, liveIntervalMs: 50, wireLogCap: 0 });
  const [found] = await band.scan(1000);
  if (found === undefined) throw new Error('simulated band not found');
  await band.connect(found.id);
  await band.bond();
  const session = new Session(band, { clock });
  await session.open();
  return { band, session };
}

async function sync(session: Session, store: Store, deviceId: number): Promise<SyncResult> {
  const result = await syncHistory(session, store, { deviceId });
  expect(result.stoppedBy).toBe('complete');
  return result;
}

interface Snapshot {
  samples: unknown[];
  events: unknown[];
  console: unknown[];
  days: unknown[];
  newestSampleT: number | null;
}

async function snapshot(store: Store, deviceId: number): Promise<Snapshot> {
  const samples = await store.driver.all(
    'SELECT device_id, t, source, hr, rr, steps, skin_temp_c, spo2_raw, state, motion_g, aux_temp_dc, hr_quality FROM samples_1hz ORDER BY t, source',
  );
  const events = await store.driver.all('SELECT device_id, t, event, name, payload_hex FROM events ORDER BY t, event');
  const console = await store.driver.all('SELECT device_id, t, sequence, text FROM console_log ORDER BY t, sequence');
  const days = await recomputeDays(store, { deviceId, from: 0, to: NOW_S + DAY_S, profile: PROFILE, tzOffsetS: 3_600 });
  return { samples, events, console, days, newestSampleT: (await store.getSyncState(deviceId))?.newestSampleT ?? null };
}

describe('seedHistory', () => {
  it('stores the same samples, events, console lines and days as a history sync', async () => {
    const wired = await freshStore();
    const wiredBand = await connectedBand();
    const whole = await sync(wiredBand.session, wired.store, wired.deviceId);
    await wiredBand.session.close();
    const expected = await snapshot(wired.store, wired.deviceId);

    const seeded = await freshStore();
    const { band, session } = await connectedBand();
    const progress: number[] = [];
    const result = await seedHistory(band, seeded.store, {
      deviceId: seeded.deviceId,
      keepRecords: 3_600,
      nowS: NOW_S,
      onProgress: ({ records }) => progress.push(records),
    });
    expect(result.samples).toBeGreaterThan(2 * DAY_S - 3_700);
    expect(progress.length).toBeGreaterThan(1);
    expect(progress.at(-1)).toBe(result.records);
    expect(result.records).toBe(result.samples + result.discardedBeforeOwner);
    const rest = await sync(session, seeded.store, seeded.deviceId);
    await session.close();
    expect(rest.samples).toBeGreaterThan(3_000);
    expect(rest.samples).toBeLessThan(3_700);
    expect(result.discardedBeforeOwner).toBeGreaterThan(0);
    expect(result.discardedBeforeOwner + rest.discardedBeforeOwner).toBe(whole.discardedBeforeOwner);

    const actual = await snapshot(seeded.store, seeded.deviceId);
    expect(actual.samples.length).toBe(expected.samples.length);
    expect(actual.samples).toEqual(expected.samples);
    expect(actual.events).toEqual(expected.events);
    expect(actual.console).toEqual(expected.console);
    expect(actual.newestSampleT).toBe(expected.newestSampleT);
    expect(JSON.stringify(actual.days)).toBe(JSON.stringify(expected.days));
  }, 240_000);

  it('leaves nothing for a later sync when it keeps no records, and stores nothing twice', async () => {
    const { store, deviceId } = await freshStore();
    const { band, session } = await connectedBand();
    const first = await seedHistory(band, store, { deviceId, keepRecords: 0, nowS: NOW_S });
    const again = await seedHistory(band, store, { deviceId, keepRecords: 0, nowS: NOW_S });
    expect(again.samples).toBe(0);
    const rest = await syncHistory(session, store, { deviceId });
    await session.close();
    expect(rest.samples).toBeLessThan(14);
    const count = await store.driver.all<{ n: number }>('SELECT COUNT(*) AS n FROM samples_1hz');
    expect(count[0]?.n).toBe(first.samples + rest.samples);
  }, 120_000);

  it('stops between batches once the sync is cancelled', async () => {
    const { store, deviceId } = await freshStore();
    const { band, session } = await connectedBand();
    const cancel = new AbortController();
    const totals: number[] = [];
    const result = await seedHistory(band, store, {
      deviceId,
      keepRecords: 0,
      nowS: NOW_S,
      signal: cancel.signal,
      onProgress: ({ total }) => {
        totals.push(total);
        cancel.abort();
      },
    });
    const rest = await syncHistory(session, store, { deviceId });
    await session.close();
    expect(totals).toHaveLength(1);
    expect(result.records).toBeLessThan(totals[0] ?? 0);
    expect(rest.samples).toBeGreaterThan(DAY_S);
  }, 240_000);

  it('drops empty R-R slots the way the band record decoder does', () => {
    const second = { ...simulateSecond(11, NOW_S), rrMs: [800, 0, 65_536, 900] };
    expect(historySample(1, NOW_S, second).rr).toEqual([800, 900]);
  });

  it.each([
    { name: 'a wrist temperature that the band record has no room for', change: { auxTempC: 61 } },
    { name: 'a wrist temperature below zero', change: { auxTempC: -0.1 } },
    { name: 'the warmest wrist temperature', change: { auxTempC: 60 } },
    { name: 'a wrist temperature between two steps', change: { auxTempC: 31.26 } },
    { name: 'a skin temperature between two steps', change: { skinTempC: 33.337 } },
    { name: 'a skin temperature out of range', change: { skinTempC: 45.01 } },
    { name: 'no skin contact', change: { skinTempC: 9 } },
    { name: 'large numbers', change: { heartRate: 300, stepCounter: 70_000, hrQuality: 256, spo2Byte82: 300 } },
    { name: 'broken numbers', change: { dynamicAccelG: Number.NaN, heartRate: 61.5, stepCounter: 12.5, hrQuality: 0.4, spo2Byte82: 96.7 } },
    { name: 'broken R-R intervals', change: { rrMs: [800.6, -1, 0, 70_000, 900] } },
  ])('stores what the band would send for $name', ({ change }) => {
    const second = { ...simulateSecond(11, NOW_S), ...change };
    const { rrMs, auxTempC: tempAux1C, ...rest } = second;
    const packet = decodeFrame(encodeBiometric({ recordIndex: 1, unixS: NOW_S, ...rest, rrMs, tempAux1C }));
    expect(historySample(1, NOW_S, second)).toEqual(sampleFromPacket(1, packet));
  });

  it('writes no sync state when every second is from before the owner', async () => {
    const store = await openStore(openNodeDriver(':memory:'));
    opened.push(store);
    const device = await store.upsertDevice({ ...DEVICE, ownerSince: NOW_S + DAY_S });
    const { band, session } = await connectedBand();
    await session.close();
    const result = await seedHistory(band, store, { deviceId: device.id, keepRecords: 0, nowS: NOW_S });
    expect(result.samples).toBe(0);
    expect(result.discardedBeforeOwner).toBe(result.records);
    expect(await store.getSyncState(device.id)).toBeNull();
  });

  it('stores nothing for a device without an owner date', async () => {
    const store = await openStore(openNodeDriver(':memory:'));
    opened.push(store);
    const device = await store.upsertDevice({ ...DEVICE, ownerSince: null });
    const { band, session } = await connectedBand();
    await session.close();
    expect(await seedHistory(band, store, { deviceId: device.id, keepRecords: 0, nowS: NOW_S })).toEqual(NOTHING_SEEDED);
    expect(await store.getSyncState(device.id)).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openStore, recomputeDays } from '../src/index';
import type { RecomputeOptions, SampleRow, Store } from '../src/index';
import { runHistory } from './recomputeHistory';
import { openStrictDriver } from './strictDriver';

const HOUR_S = 3_600;
const DAY_S = 24 * HOUR_S;
const MIDNIGHT_S = Date.UTC(2026, 5, 10) / 1000;

describe('a sync that starts at the first new reading', () => {
  let store: Store;
  let deviceId: number;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice({ bleId: 'sim', name: 'SIM', model: '5.0', firmware: null, serial: 'SIM', ownerSince: null, configSnapshot: null })).id;
  });
  afterEach(async () => {
    await store.driver.close();
  });

  /** Hours are counted from midnight at the start of 10 June. */
  function rows(from: number, to: number, asleep = false): SampleRow[] {
    return Array.from({ length: Math.round((to - from) * HOUR_S) }, (_, i) => ({
      deviceId, t: MIDNIGHT_S + from * HOUR_S + i, source: 'history', hr: asleep ? 52 : 80, rr: [], steps: null, skinTempC: 33.4, spo2Raw: null, state: asleep ? 'SLEEP' : 'WAKE', motionG: asleep ? 0.01 : 0.2, chunkId: null,
    }));
  }

  async function deliver(...parts: SampleRow[][]): Promise<number | null> {
    const samples = parts.flat();
    const before = (await store.getSyncState(deviceId))?.newestSampleT ?? null;
    const newest = samples.reduce((latest, r) => Math.max(latest, r.t), before ?? 0);
    await store.commitHistory(samples, { events: [], console: [], syncState: { deviceId, lastEndToken: null, lastSyncAt: 1, newestSampleT: newest, readPage: null, writePage: null, trimPage: null, totalPages: null } });
    return before;
  }

  async function calculate(newFrom: number | null, more: Partial<RecomputeOptions> = {}): Promise<string[]> {
    const days = await recomputeDays(store, {
      deviceId, from: newFrom === null ? 0 : newFrom - 2 * DAY_S, ...(newFrom === null ? {} : { newFrom }), to: Number.MAX_SAFE_INTEGER, profile: { maxHr: 190, birthYear: null, restingHr: null }, tzOffsetS: 0, ...more,
    });
    return days.map((d) => d.day);
  }

  async function stored(): Promise<string> {
    return JSON.stringify([await store.driver.all('SELECT * FROM daily_metrics ORDER BY day'), await store.driver.all('SELECT * FROM sleep_stages ORDER BY t')]);
  }

  async function expectSameAsEverything(): Promise<void> {
    const now = await stored();
    await calculate(null);
    expect(now).toBe(await stored());
  }

  async function fourDays(): Promise<void> {
    for (let day = -4; day < 0; day++) await deliver(rows(day * 24, day * 24 + 7, true), rows(day * 24 + 7, day * 24 + 24));
    await calculate(null);
  }

  it('calculates only the day that is still running', async () => {
    await fourDays();
    expect(await calculate(await deliver(rows(0, 0.5)))).toEqual(['2026-06-09', '2026-06-10']);
    expect(await calculate(await deliver(rows(0.5, 9)))).toEqual(['2026-06-10']);
    expect(await calculate(await deliver(rows(9, 10)))).toEqual(['2026-06-10']);
    await expectSameAsEverything();
  });

  it('also calculates the day before when a later sleep turns out to be the main night', async () => {
    await fourDays();
    await calculate(await deliver(rows(0, 0.5), rows(0.5, 2.5, true), rows(2.5, 5.5), rows(5.5, 6.5, true)));
    const yesterday = async (): Promise<number | undefined> => (await store.getDay(deviceId, '2026-06-09'))?.end;
    expect(await yesterday()).toBe(MIDNIGHT_S + 0.5 * HOUR_S);
    expect(await calculate(await deliver(rows(6.5, 11, true), rows(11, 12)))).toEqual(['2026-06-09', '2026-06-10']);
    expect(await yesterday()).toBe(MIDNIGHT_S + 5.5 * HOUR_S);
    await expectSameAsEverything();
  });

  const LOOKS_BACK: [string, () => Promise<Partial<RecomputeOptions>>][] = [
    ['readings that arrive late', async () => (await store.insertSamples(rows(-26, -25.9).map((r) => ({ ...r, source: 'live' as const }))), {})],
    ['a wear event that arrives late', async () => (await store.driver.run("INSERT INTO events (device_id, t, event, name, payload_hex) VALUES (?, ?, 10, 'WRIST_OFF', '')", [deviceId, MIDNIGHT_S - 20 * HOUR_S]), {})],
    ['a sleep edit that was not calculated yet', async () => (await store.saveSleepEdit({ id: null, deviceId, targetOnset: null, targetOffset: null, onset: MIDNIGHT_S - 10 * HOUR_S, offset: MIDNIGHT_S - 9 * HOUR_S, createdAt: 1, removed: false }), {})],
    ['an activity that was not calculated yet', async () => (await store.driver.run("INSERT INTO activities (device_id, source, type, start, end, created_at, updated_at) VALUES (?, 'manual', 'run', ?, ?, 1, 1)", [deviceId, MIDNIGHT_S - 10 * HOUR_S, MIDNIGHT_S - 9 * HOUR_S]), {})],
    ['another profile', async () => ({ profile: { maxHr: 180, birthYear: null, restingHr: null } })],
    ['another calculation', async () => ({ choices: { respiratory: 'resp.rsa@2' } })],
    ['another time zone', async () => ({ tzOffsetS: HOUR_S })],
  ];
  for (const [name, change] of LOOKS_BACK) {
    it(`looks back two days after ${name}`, async () => {
      await fourDays();
      const more = await change();
      expect((await calculate(await deliver(rows(0, 9)), more)).length).toBeGreaterThanOrEqual(4);
      expect(await calculate(await deliver(rows(9, 10)), more)).toEqual(['2026-06-10']);
    });
  }

  it('looks back two days after a calculation that was cut off', async () => {
    await fourDays();
    const otherwise = { deviceId, from: 0, to: Number.MAX_SAFE_INTEGER, profile: { maxHr: 180, birthYear: null, restingHr: null }, tzOffsetS: 0 };
    await expect(recomputeDays(store, otherwise, () => { throw new Error('closed'); })).rejects.toThrow('closed');
    expect((await calculate(await deliver(rows(0, 9)))).length).toBeGreaterThanOrEqual(4);
    expect(await calculate(await deliver(rows(9, 10)))).toEqual(['2026-06-10']);
  });

  it('looks back two days after the raw data of a wrong clock was cleared', async () => {
    await fourDays();
    await store.commitChunk({ deviceId, endToken: null, frames: [new Uint8Array([1])], clockOffsetS: 300, receivedAt: 1 }, rows(0, 1), {
      unknownFrames: 0, events: [], console: [], syncState: { deviceId, lastEndToken: null, lastSyncAt: 1, newestSampleT: MIDNIGHT_S + HOUR_S - 1, readPage: null, writePage: null, trimPage: null, totalPages: null },
    });
    await calculate(null);
    await store.driver.run('UPDATE samples_1hz SET chunk_id = NULL WHERE t < ?', [MIDNIGHT_S + HOUR_S]);
    await store.driver.run('DELETE FROM raw_chunks');
    expect((await calculate(await deliver(rows(1, 9)))).length).toBeGreaterThanOrEqual(3);
    expect(await calculate(await deliver(rows(9, 10)))).toEqual(['2026-06-10']);
    await expectSameAsEverything();
  });

  it('looks back two days near a change of time zone, and no longer once it lies eight days back', async () => {
    await fourDays();
    const change = MIDNIGHT_S - 30 * HOUR_S;
    await store.setSetting(`tz.timeline.${deviceId}`, JSON.stringify([[0, 0], [change, HOUR_S]]));
    await calculate(null);
    expect((await calculate(await deliver(rows(0, 9)))).length).toBeGreaterThan(2);
    expect((await calculate(await deliver(rows(9, 10)))).length).toBeGreaterThan(2);
    for (let day = 1; day <= 9; day++) await calculate(await deliver(rows(day * 24 - 14, day * 24), rows(day * 24, day * 24 + 7, true), rows(day * 24 + 7, day * 24 + 10)));
    expect(await calculate(await deliver(rows(9 * 24 + 10, 9 * 24 + 11)))).toEqual(['2026-06-19']);
    await expectSameAsEverything();
  });

  it('calculates a day that has no record yet', async () => {
    await fourDays();
    await store.driver.run("DELETE FROM daily_metrics WHERE day = '2026-06-08'");
    expect(await calculate(await deliver(rows(0, 12)))).toContain('2026-06-08');
  });

  it('calculates older readings that were stored and never calculated, when no stored day lies before the two days', async () => {
    await deliver(rows(-16, 0), rows(0, 7, true), rows(7, 9));
    await calculate(null);
    await calculate(await deliver(rows(9, 12)));
    await store.insertSamples(rows(-240, -216));
    expect(await calculate(await deliver(rows(12, 14)))).toContain('2026-05-31');
    await expectSameAsEverything();
  });

  it('looks back two days when links to a raw chunk were cleared and the chunk is still there', async () => {
    const samples = rows(-60, 12);
    await store.commitChunk({ deviceId, endToken: null, frames: [new Uint8Array([1])], clockOffsetS: 300, receivedAt: 1 }, samples, {
      unknownFrames: 0, events: [], console: [], syncState: { deviceId, lastEndToken: null, lastSyncAt: 1, newestSampleT: samples.at(-1)?.t ?? null, readPage: null, writePage: null, trimPage: null, totalPages: null },
    });
    await calculate(null);
    await store.driver.run('UPDATE samples_1hz SET chunk_id = NULL');
    await calculate(await deliver(rows(200, 204)));
    expect((await store.getDay(deviceId, '2026-06-09'))?.flags).not.toContain('clock-offset');
  });
});

// Longer runs: `runHistory(seed, steps)`. A failure names its seed and every step that led to it.
describe('random histories', () => {
  // A reading every 15 seconds makes a history five times cheaper, so most seeds do that and two keep the full rate.
  const SEEDS: [seed: number, steps: number, everyS: number][] = [[1, 7, 1], [201, 7, 1], [1, 14, 15], [2, 14, 15], [3, 14, 15], [12, 14, 15], [5, 14, 15], [6, 14, 15], [8, 14, 15], [18, 14, 15]];
  for (const [seed, steps, everyS] of SEEDS) {
    it(`stores the same bytes as looking back two days, seed ${seed}, a reading every ${everyS} s`, async () => {
      const { syncs, shortCuts } = await runHistory(seed, steps, { everyS });
      expect(syncs).toBeGreaterThan(1);
      expect(shortCuts).toBeGreaterThan(0);
    });
  }

  it('would notice a sync that only trusts the first new reading', async () => {
    await expect(runHistory(305, 2, { lookBack: 'unchecked' })).rejects.toThrow('seed 305, step 2: daily_metrics');
  });
});

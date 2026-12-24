import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadOwedRecompute, markRecomputeOwed, openStore, recomputeDays } from '@openhoop/core';
import type { DayRecord, SampleRow, Store } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { SimBand } from '@openhoop/sim';
import { parseCommandLine } from '../src/args';
import { recompute } from '../src/commands/recompute';
import { createContext } from '../src/context';
import type { Context } from '../src/context';
import { openSession, registerDevice, syncAndRecompute } from '../src/flows';

const HOUR_S = 3_600;
const TZ_S = HOUR_S;
const PROFILE = { maxHr: null, birthYear: null, restingHr: null };
const NOW = Date.UTC(2026, 2, 20, 12) / 1000;

const keyOf = (day: number): string => `2026-03-0${day + 1}`;

function night(deviceId: number, day: number): SampleRow[] {
  const start = Date.UTC(2026, 2, 1 + day) / 1000 - TZ_S - HOUR_S;
  return Array.from({ length: 9 * HOUR_S }, (_, i) => {
    const asleep = i < 8 * HOUR_S;
    return {
      deviceId,
      t: start + i,
      source: 'history',
      hr: asleep ? 52 : 80,
      rr: [],
      steps: null,
      skinTempC: 33.4,
      spo2Raw: null,
      state: asleep ? 'SLEEP' : 'WAKE',
      motionG: asleep ? 0.01 : 0.2,
      chunkId: null,
    };
  });
}

describe('recalculating days', () => {
  let store: Store;
  let deviceId: number;
  const lines: string[] = [];

  beforeEach(async () => {
    lines.length = 0;
    store = await openStore(openNodeDriver(':memory:'));
    deviceId = (await store.upsertDevice({ bleId: 'sim:7', name: 'Band', model: '5.0', firmware: null, serial: null, ownerSince: null, configSnapshot: null })).id;
  });
  afterEach(async () => {
    await store.driver.close();
  });

  function context(...argv: string[]): Context {
    const base = createContext(parseCommandLine(argv, recompute.options), { stdout: () => undefined, stderr: () => undefined });
    return { ...base, tzOffsetS: TZ_S, nowMs: () => NOW * 1000, log: (line) => void lines.push(line), store: () => Promise.resolve(store), loadProfile: () => Promise.resolve(PROFILE) };
  }

  const stored = (): Promise<DayRecord[]> => store.listDays(deviceId, '0000-01-01', '9999-12-31');
  const everyDay = (): Promise<DayRecord[]> => recomputeDays(store, { deviceId, from: 0, to: Number.MAX_SAFE_INTEGER, profile: PROFILE, tzOffsetS: TZ_S });

  it('goes on after --to, because later days build on the changed one', async () => {
    for (let day = 0; day < 6; day++) await store.insertSamples(night(deviceId, day));
    const before = await everyDay();
    const main = before[2]?.sleep.periods[0];
    if (main === undefined) throw new Error('no night');
    await store.saveSleepEdit({ id: null, deviceId, targetOnset: main.onset, targetOffset: main.offset, onset: main.onset, offset: main.offset - 3 * HOUR_S, createdAt: NOW, removed: false });

    await recompute.run(context('--from', keyOf(2), '--to', keyOf(2)));
    const after = await stored();
    await everyDay();
    expect(after).toEqual(await stored());
    expect(after[3]?.sleep.need.value).not.toBe(before[3]?.sleep.need.value);
    expect(lines.join('\n')).toContain(keyOf(5));
  });

  it('also calculates days that an interrupted run left behind', async () => {
    for (let day = 0; day < 5; day++) await store.insertSamples(night(deviceId, day));
    await everyDay();
    const right = await stored();
    for (const day of [1, 2]) await store.driver.run('DELETE FROM daily_metrics WHERE day = ?', [keyOf(day)]);
    await markRecomputeOwed(store, deviceId, right[1]?.start ?? 0);

    await recompute.run(context('--from', keyOf(4)));
    expect(await stored()).toEqual(right);
    expect(await loadOwedRecompute(store, deviceId)).toBeNull();
  });

  it('calculates every day after a sync that stopped halfway, also when the next sync brings nothing', async () => {
    const now = Math.floor(Date.now() / 1000);
    const band = new SimBand({ seed: 7, now: () => now, historyDays: 0.25, liveIntervalMs: 5 });
    const ctx = { ...context(), nowMs: () => now * 1000 };
    const [found] = await band.scan(1);
    if (found === undefined) throw new Error('no band');
    const device = await registerDevice(store, found, { model: '5.0', ownerSince: now - 10 * 24 * HOUR_S });
    await band.connect(found.id);
    await band.bond();
    const { session } = await openSession(ctx, band);
    const failing: Store = { ...store, sampleBounds: () => Promise.reject(new Error('the app was closed')) };
    const signal = new AbortController().signal;

    await expect(syncAndRecompute(ctx, failing, session, device.id, signal)).rejects.toThrow('the app was closed');
    expect(await store.listDays(device.id, '0000-01-01', '9999-12-31')).toEqual([]);
    expect(await loadOwedRecompute(store, device.id)).not.toBeNull();

    const report = await syncAndRecompute(ctx, store, session, device.id, signal);
    expect(report.sync.samples).toBe(0);
    expect(report.recomputedDays).toBeGreaterThan(0);
    expect(await loadOwedRecompute(store, device.id)).toBeNull();
    expect((await syncAndRecompute(ctx, store, session, device.id, signal)).recomputedDays).toBe(0);
    await session.close();
  });
});

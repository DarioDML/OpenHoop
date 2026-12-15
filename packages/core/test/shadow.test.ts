import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALGO, succeed } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import { ALGO_CHOICES_KEY, SLOTS, openStore, recomputeDays, shadowDays } from '../src/index';
import type { DayRecord, DeviceRow, SampleRow, ShadowOptions, Slots, Store } from '../src/index';
import { openStrictDriver } from './strictDriver';
import { TZ_S, simulateDays } from './sampleFactory';

const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: null };
const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB:CC',
  name: 'Band',
  model: '5.0',
  firmware: '50.43.2.0',
  serial: 'SN1',
  ownerSince: null,
  configSnapshot: null,
};

const FAKE: Slots = {
  ...SLOTS,
  hrv: {
    ...SLOTS.hrv,
    candidates: [{ algo: 'hrv.fake@9', run: () => succeed({ rmssd: 77, rejectedShare: null }, 1, 'hrv.fake@9') }],
    probes: [{ algo: 'hrv.fake@9', probe: 'x=1', run: () => succeed({ rmssd: 78, rejectedShare: null }, 1, 'hrv.fake@9') }],
  },
};

function span(rows: SampleRow[]): { from: number; to: number } {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) throw new Error('no rows');
  return { from: first.t, to: last.t + 1 };
}

describe('recompute with choices and the shadow pass', () => {
  let store: Store;
  let deviceId: number;
  let rows: SampleRow[];

  const opts = (extra: Partial<ShadowOptions> = {}): ShadowOptions => ({
    deviceId,
    ...span(rows),
    profile: PROFILE,
    tzOffsetS: TZ_S,
    slots: FAKE,
    ...extra,
  });

  async function stored(): Promise<DayRecord[]> {
    return store.listDays(deviceId, '0000-01-01', '9999-12-31');
  }

  async function snapshot(): Promise<string> {
    const days = await stored();
    const stages = await store.sleepStagesBetween(deviceId, 0, 4_000_000_000);
    return JSON.stringify({ days, stages });
  }

  beforeAll(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
    rows = simulateDays(deviceId, { days: 3, workoutDays: [1] });
    await store.insertSamples(rows);
  });
  afterAll(async () => {
    await store.driver.close();
  });

  it('recomputeDays reports its progress per day', async () => {
    const seen: [number, number][] = [];
    await recomputeDays(store, opts(), (done, total) => seen.push([done, total]));
    expect(seen.length).toBeGreaterThan(1);
    expect(seen[seen.length - 1]).toEqual([3, 3]);
    expect(seen.every(([done, total]) => total === 3 && done <= total)).toBe(true);
  });

  it('recompute uses the chosen version', async () => {
    await recomputeDays(store, opts({ choices: { hrv: 'hrv.fake@9' } }));
    const chosen = await stored();
    expect(chosen).toHaveLength(3);
    for (const day of chosen) expect(day.hrv).toMatchObject({ value: 77, algo: 'hrv.fake@9' });
    await recomputeDays(store, opts());
    for (const day of await stored()) {
      expect(day.hrv.algo).toBe(ALGO.hrv);
      expect(day.hrv.value).not.toBe(77);
    }
  });

  it('recompute reads algo.choices from settings when choices are not passed', async () => {
    await store.setSetting(ALGO_CHOICES_KEY, '{"hrv":"hrv.fake@9"}');
    await recomputeDays(store, opts());
    for (const day of await stored()) expect(day.hrv).toMatchObject({ value: 77, algo: 'hrv.fake@9' });
    await store.setSetting(ALGO_CHOICES_KEY, '{}');
    await recomputeDays(store, opts());
  });

  it('an unknown stored choice falls back to the current version', async () => {
    await store.setSetting(ALGO_CHOICES_KEY, '{"hrv":"hrv.gone@4"}');
    await recomputeDays(store, opts());
    for (const day of await stored()) expect(day.hrv.algo).toBe(ALGO.hrv);
    await store.setSetting(ALGO_CHOICES_KEY, '{}');
  });

  it('shadowDays writes nothing', async () => {
    await recomputeDays(store, opts());
    const before = await snapshot();
    await shadowDays(store, opts({ choices: { hrv: 'hrv.fake@9' } }));
    expect(await snapshot()).toBe(before);
  });

  it('shadowDays reports every version and probe per night', async () => {
    const days = await shadowDays(store, opts());
    expect(days).toHaveLength(3);
    for (const day of days) {
      const hrv = day.values.hrv ?? [];
      expect(hrv.map((v) => [v.algo, v.probe])).toEqual([
        [ALGO.hrv, null],
        ['hrv.fake@9', null],
        ['hrv.fake@9', 'x=1'],
      ]);
      expect(hrv[0]?.value).toBe(day.record.hrv.value);
      expect(hrv.slice(1).map((v) => v.value)).toEqual([77, 78]);
    }
  });

  it('a shadow pass for one metric runs only the alternatives of that metric and keeps the record', async () => {
    const all = await shadowDays(store, opts());
    const one = await shadowDays(store, opts({ metric: 'hrv' }));
    expect(one.map((d) => JSON.stringify(d.record))).toEqual(all.map((d) => JSON.stringify(d.record)));
    for (const day of one) expect(Object.keys(day.values)).toEqual(['hrv']);
    for (const day of all) expect(Object.keys(day.values)).toContain('stages');
  });

  it('the shadow record equals the stored record', async () => {
    await recomputeDays(store, opts());
    const days = await shadowDays(store, opts());
    expect(days.map((d) => JSON.stringify(d.record))).toEqual((await stored()).map((d) => JSON.stringify(d)));
  });

  it('each slot reports the value the record shows under the current versions', async () => {
    const days = await shadowDays(store, opts({ slots: SLOTS }));
    for (const { record, values } of days) {
      const only = (metric: keyof typeof values): number | null => {
        const list = (values[metric] ?? []).filter((v) => v.algo === SLOTS[metric].current.algo && v.probe === null);
        expect(list).toHaveLength(1);
        return list[0]?.value ?? null;
      };
      expect(only('hrv')).toBe(record.hrv.value);
      expect(only('restingHr')).toBe(record.restingHr.value);
      expect(only('respiratory')).toBe(record.respiratoryRate.value);
      expect(only('skinTemp')).toBe(record.skinTempDeviationC.value);
      expect(only('sleepScore')).toBe(record.sleep.score.value);
      expect(only('readiness')).toBe(record.readiness.value);
      expect(only('maxHr')).toBe(record.load.value);
      const totals = record.sleep.stages?.totals ?? null;
      const asleep = totals === null ? 0 : totals.light + totals.deep + totals.rem;
      expect(only('stages')).toBe(totals === null || asleep === 0 ? null : ((totals.deep + totals.rem) / asleep) * 100);
      expect(values.maxHr?.[0]?.features).toEqual({ maxHr: 190 });
      expect(values.readiness?.[0]).toMatchObject({ reason: 'needs-history', features: null });
      expect(values.readiness?.[1]?.features?.['z']).toEqual(expect.any(Number));
    }
  });

  it('every stored value carries the chosen version even when its calculation reports another id', async () => {
    const relabel: Slots = {
      ...SLOTS,
      hrv: { ...SLOTS.hrv, candidates: [{ algo: 'hrv.relabel@9', run: (i) => SLOTS.hrv.current.run(i) }] },
      restingHr: { ...SLOTS.restingHr, candidates: [{ algo: 'rhr.relabel@9', run: (i) => SLOTS.restingHr.current.run(i) }] },
      respiratory: { ...SLOTS.respiratory, candidates: [{ algo: 'resp.relabel@9', run: (i) => SLOTS.respiratory.current.run(i) }] },
      readiness: { ...SLOTS.readiness, candidates: [{ algo: 'readiness.relabel@9', run: (i) => SLOTS.readiness.current.run(i) }] },
      sleepScore: { ...SLOTS.sleepScore, candidates: [{ algo: 'sleep.relabel@9', run: (i) => SLOTS.sleepScore.current.run(i) }] },
      stages: { ...SLOTS.stages, candidates: [{ algo: 'stages.relabel@9', run: (i) => SLOTS.stages.current.run(i) }] },
    };
    const choices = { hrv: 'hrv.relabel@9', restingHr: 'rhr.relabel@9', respiratory: 'resp.relabel@9', readiness: 'readiness.relabel@9', sleepScore: 'sleep.relabel@9', stages: 'stages.relabel@9' };
    await recomputeDays(store, opts({ slots: relabel, choices }));
    for (const day of await stored()) {
      expect([day.hrv.algo, day.restingHr.algo, day.respiratoryRate.algo, day.readiness.algo, day.sleep.score.algo, day.sleep.stages?.algo]).toEqual([
        'hrv.relabel@9',
        'rhr.relabel@9',
        'resp.relabel@9',
        'readiness.relabel@9',
        'sleep.relabel@9',
        'stages.relabel@9',
      ]);
    }
    await recomputeDays(store, opts());
  });
});

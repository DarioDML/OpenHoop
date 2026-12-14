import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import { ALGO_CHOICES_KEY, DAY_RECORD_VERSION, SLOTS, calculationPreview, loadAlgoChoices, openStore, recomputeDays, saveAlgoChoice, shadowDays } from '../src/index';
import type { DayRecord, DeviceRow, RecomputeOptions, SampleRow, Store } from '../src/index';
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
const LOOSE_DAY = 1;

function span(rows: SampleRow[]): { from: number; to: number } {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) throw new Error('no rows');
  return { from: first.t, to: last.t + 1 };
}

describe('beat-quality versions', () => {
  let store: Store;
  let deviceId: number;
  let rows: SampleRow[];

  const opts = (extra: Partial<RecomputeOptions> = {}): RecomputeOptions => ({ deviceId, ...span(rows), profile: PROFILE, tzOffsetS: TZ_S, ...extra });
  const stored = (): Promise<DayRecord[]> => store.listDays(deviceId, '0000-01-01', '9999-12-31');

  beforeAll(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
    rows = simulateDays(deviceId, { days: 3, rrKeepByDay: { [LOOSE_DAY]: 0.05 } });
    await store.insertSamples(rows);
  });
  afterAll(async () => {
    await store.driver.close();
  });

  it('registers the three alternatives and the developer probes', () => {
    expect(SLOTS.hrv.candidates.map((c) => c.algo)).toEqual([CANDIDATE_ALGO.hrvV1]);
    expect(SLOTS.hrv.probes.map((p) => [p.algo, p.probe])).toEqual([
      [ALGO.hrv, 'beatShare=0.70'],
      [ALGO.hrv, 'beatShare=0.80'],
    ]);
    expect(SLOTS.restingHr.candidates.map((c) => c.algo)).toEqual([CANDIDATE_ALGO.restingHr]);
    expect(SLOTS.respiratory.candidates.map((c) => c.algo)).toEqual([CANDIDATE_ALGO.respiratory]);
    expect(SLOTS.respiratory.probes.map((p) => [p.algo, p.probe])).toEqual([[CANDIDATE_ALGO.respiratory, 'peakGate=off']]);
    expect(DAY_RECORD_VERSION).toBeGreaterThanOrEqual(11);
  });

  it('default recompute uses version 2 and stores the share of beats set aside', async () => {
    await recomputeDays(store, opts());
    const days = await stored();
    expect(days).toHaveLength(3);
    const clean = days.filter((_, i) => i !== LOOSE_DAY);
    for (const day of clean) {
      expect(day.hrv).toMatchObject({ algo: ALGO.hrv, reason: null });
      expect(day.hrvBeatsRejected).toMatchObject({ algo: ALGO.hrv, reason: null, coverage: day.hrv.coverage });
      expect(day.hrvBeatsRejected?.value).toBeGreaterThanOrEqual(0);
      expect(day.hrvBeatsRejected?.value).toBeLessThan(0.01);
    }
  });

  it('a night that fails HRV stores no share', async () => {
    await recomputeDays(store, opts());
    const loose = (await stored())[LOOSE_DAY];
    expect(loose?.hrv).toMatchObject({ value: null, reason: 'low-coverage', algo: ALGO.hrv });
    expect(loose?.hrvBeatsRejected).toEqual({ value: null, reason: 'low-coverage', coverage: null, algo: ALGO.hrv });
  });

  it('choosing hrv.rmssd5m@1 recomputes HRV with version 1', async () => {
    await saveAlgoChoice(store, 'hrv', CANDIDATE_ALGO.hrvV1);
    try {
      await recomputeDays(store, opts());
      const days = await stored();
      for (const day of days.filter((_, i) => i !== LOOSE_DAY)) {
        expect(day.hrv).toMatchObject({ algo: 'hrv.rmssd5m@1', reason: null });
        expect(day.hrv.value).toBeGreaterThan(20);
        expect(day.hrvBeatsRejected).toMatchObject({ algo: 'hrv.rmssd5m@1', reason: null });
      }
      expect(days[LOOSE_DAY]?.hrvBeatsRejected).toMatchObject({ value: null, reason: 'low-coverage', algo: 'hrv.rmssd5m@1' });
    } finally {
      await saveAlgoChoice(store, 'hrv', null);
    }
  });

  it('a stored choice of hrv.rmssd5m@2, made while it was an alternative, means the default', async () => {
    await store.setSetting(ALGO_CHOICES_KEY, '{"hrv":"hrv.rmssd5m@2"}');
    try {
      expect(await loadAlgoChoices(store)).toEqual({});
      await recomputeDays(store, opts());
      for (const day of await stored()) expect(day.hrv.algo).toBe(ALGO.hrv);
    } finally {
      await saveAlgoChoice(store, 'hrv', null);
    }
  });

  it('the shadow pass reports version 2, version 1 and both probes for HRV, two resting HR and three breathing versions', async () => {
    const days = await shadowDays(store, opts());
    const day = days[0];
    const ids = (metric: 'hrv' | 'restingHr' | 'respiratory'): (string | null)[][] => (day?.values[metric] ?? []).map((v) => [v.algo, v.probe]);
    expect(ids('hrv')).toEqual([
      [ALGO.hrv, null],
      [CANDIDATE_ALGO.hrvV1, null],
      [ALGO.hrv, 'beatShare=0.70'],
      [ALGO.hrv, 'beatShare=0.80'],
    ]);
    expect(ids('restingHr')).toEqual([
      [ALGO.restingHr, null],
      [CANDIDATE_ALGO.restingHr, null],
    ]);
    expect(ids('respiratory')).toEqual([
      [ALGO.respiratory, null],
      [CANDIDATE_ALGO.respiratory, null],
      [CANDIDATE_ALGO.respiratory, 'peakGate=off'],
    ]);
    for (const v of day?.values.hrv ?? []) expect(v.value).toBeGreaterThan(20);
    expect(day?.values.hrv?.[0]?.value).toBe(day?.record.hrv.value);
  });
});

describe('the preview of the earlier HRV calculation', () => {
  it('returns both series over 20 nights', async () => {
    const store = await openStore(openStrictDriver());
    try {
      const deviceId = (await store.upsertDevice(DEVICE)).id;
      const rows = simulateDays(deviceId, { days: 20 });
      await store.insertSamples(rows);
      const last = rows[rows.length - 1]?.t ?? 0;
      const preview = await calculationPreview(store, {
        deviceId,
        profile: PROFILE,
        tzOffsetS: TZ_S,
        metric: 'hrv',
        optionAlgo: CANDIDATE_ALGO.hrvV1,
        nowS: last + 60,
        reference: null,
      });
      expect(preview).toMatchObject({ inUseAlgo: ALGO.hrv, optionAlgo: 'hrv.rmssd5m@1' });
      expect(preview.points.filter((p) => p.inUse !== null && p.option !== null)).toHaveLength(20);
    } finally {
      await store.driver.close();
    }
  }, 240_000);
});

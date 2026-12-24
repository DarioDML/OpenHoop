import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO, DEFAULT_CALIBRATION, succeed } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import {
  PAIR_WINDOW_S,
  PREVIEW_DAYS,
  PREVIEW_SETTLED_DAYS,
  firstDiffers,
  nightsWithValue,
  recentNights,
  PREVIEW_WINDOWS,
  SLOTS,
  calculationPreview,
  openStore,
  pairedCycle,
  pairedSleep,
  previewSeries,
  recomputeDays,
  summarisePreview,
} from '../src/index';
import type { ActiveAlgos, BandOf, CandidateMetric, DeviceRow, PreviewSeries, ShadowDay, ShadowValue, Slots, Store, VendorCycle, VendorData, VendorSleep } from '../src/index';
import { blankDay, dayStartAt } from './dayFactory';
import { openStrictDriver } from './strictDriver';
import { TZ_S, simulateDays } from './sampleFactory';

const OPTION = 'readiness.fake@2';
const ACTIVE: ActiveAlgos = {
  hrv: ALGO.hrv,
  restingHr: ALGO.restingHr,
  respiratory: ALGO.respiratory,
  skinTemp: ALGO.skinTemp,
  readiness: ALGO.readiness,
  sleepScore: ALGO.sleepScore,
  maxHr: ALGO.maxHr,
  load: ALGO.load,
  stages: ALGO.stages,
};

function value(algo: string, v: number | null): ShadowValue {
  return { algo, probe: null, value: v, reason: v === null ? 'no-data' : null, features: null };
}

function shadowDay(index: number, metric: CandidateMetric, inUse: number | null, option: number | null): ShadowDay {
  const record = blankDay(index);
  return {
    day: record.day,
    start: record.start,
    end: record.end,
    record,
    active: ACTIVE,
    values: { [metric]: [value(ACTIVE[metric], inUse), value(metric === 'readiness' ? OPTION : `${metric}.fake@2`, option), { ...value(OPTION, 1), probe: 'x' }] },
  };
}

function series(points: { inUse: number | null; option: number | null }[]): PreviewSeries {
  return {
    metric: 'readiness',
    inUseAlgo: ALGO.readiness,
    optionAlgo: OPTION,
    points: points.map((p, i) => ({ day: blankDay(i).day, inUse: p.inUse, option: p.option, reference: null })),
  };
}

const readinessBand: BandOf = (values, index) => {
  const v = values[index];
  if (v === null || v === undefined) return null;
  return v >= 67 ? 'high' : v >= 34 ? 'medium' : 'low';
};

function cycle(startT: number, fields: Partial<VendorCycle> = {}): VendorCycle {
  return {
    startT,
    endT: startT + 86_400,
    tzOffsetS: 3_600,
    day: 'x',
    recoveryPct: null,
    restingHr: null,
    hrvMs: null,
    skinTempC: null,
    spo2Pct: null,
    respiratoryRate: null,
    dayStrain: null,
    ...fields,
  };
}

function sleep(onset: number, fields: Partial<VendorSleep> = {}): VendorSleep {
  return {
    onset,
    wake: onset + 8 * 3_600,
    tzOffsetS: 3_600,
    day: 'x',
    nap: false,
    performancePct: null,
    asleepMin: null,
    inBedMin: null,
    lightMin: null,
    deepMin: null,
    remMin: null,
    awakeMin: null,
    efficiencyPct: null,
    consistencyPct: null,
    respiratoryRate: null,
    ...fields,
  };
}

function vendor(cycles: VendorCycle[], sleeps: VendorSleep[] = []): VendorData {
  return { cycles, sleeps, workouts: [], journal: [] };
}

describe('calculation preview', () => {
  it('uses 30- and 90-day windows and calls a summary settled from 7 paired days', () => {
    expect(PREVIEW_DAYS).toBe(90);
    expect(PREVIEW_WINDOWS).toEqual([30, 90]);
    expect(PREVIEW_SETTLED_DAYS).toBe(7);
  });

  it('pairs inUse and option per day over the last 90 days', () => {
    const days = Array.from({ length: 95 }, (_, i) => shadowDay(i, 'readiness', 60 + (i % 5), 61 + (i % 5)));
    const out = previewSeries([...days].reverse(), 'readiness', OPTION, null);
    expect(out).toMatchObject({ metric: 'readiness', inUseAlgo: ALGO.readiness, optionAlgo: OPTION });
    expect(out.points).toHaveLength(90);
    expect(out.points[0]).toEqual({ day: days[5]?.day, inUse: 60, option: 61, reference: null });
    expect(out.points.map((p) => p.day)).toEqual(days.slice(5).map((d) => d.day));
  });

  it('summary over 30 days', () => {
    const points = Array.from({ length: 40 }, (_, i) => ({ inUse: 68, option: i >= 15 && i < 25 ? 65 : 68 }));
    const summary = summarisePreview(series(points), 30, readinessBand, 1);
    expect(summary).toMatchObject({ windowDays: 30, pairedDays: 30, state: 'ready', settled: true, bandChanges: 10 });
    expect(summary.meanDifference).toBeCloseTo(-1, 9);
    expect(summary.largest).toEqual({ day: blankDay(15).day, inUse: 68, option: 65, difference: -3 });
    expect(summary.bandMoves).toEqual([{ from: 'high', to: 'medium', days: 10 }]);
  });

  it('lists each band move, most days first', () => {
    const points = Array.from({ length: 30 }, (_, i) => (i < 3 ? { inUse: 60, option: 70 } : i < 4 ? { inUse: 20, option: 40 } : { inUse: 50, option: 51 }));
    expect(summarisePreview(series(points), 30, readinessBand, 1).bandMoves).toEqual([
      { from: 'medium', to: 'high', days: 3 },
      { from: 'low', to: 'medium', days: 1 },
    ]);
  });

  it('a band change is never shown as no visible difference', () => {
    const points = Array.from({ length: 20 }, (_, i) => (i === 7 ? { inUse: 66.8, option: 67.2 } : { inUse: 50, option: 50.3 }));
    expect(summarisePreview(series(points), 30, readinessBand, 1)).toMatchObject({ state: 'ready', bandChanges: 1 });
  });

  it('summarises from the first paired night', () => {
    const one = summarisePreview(series([{ inUse: 50, option: 53 }]), 30, readinessBand, 1);
    expect(one).toMatchObject({ pairedDays: 1, state: 'ready', settled: false, bandChanges: 0 });
    expect(one.meanDifference).toBe(3);
    expect(one.largest).toEqual({ day: blankDay(0).day, inUse: 50, option: 53, difference: 3 });
  });

  it('stays unsettled up to 6 paired nights and settles at 7', () => {
    const points = (n: number) => Array.from({ length: n }, () => ({ inUse: 50, option: 52 }));
    expect(summarisePreview(series(points(3)), 30, readinessBand, 1)).toMatchObject({ pairedDays: 3, state: 'ready', settled: false });
    expect(summarisePreview(series(points(6)), 30, readinessBand, 1).settled).toBe(false);
    expect(summarisePreview(series(points(7)), 30, readinessBand, 1)).toMatchObject({ pairedDays: 7, settled: true });
    expect(summarisePreview(series(points(12)), 30, readinessBand, 1).settled).toBe(true);
  });

  it('a band change on the first nights still rules out no difference', () => {
    const summary = summarisePreview(series([{ inUse: 66.8, option: 67.2 }]), 30, readinessBand, 1);
    expect(summary).toMatchObject({ state: 'ready', bandChanges: 1 });
  });

  it('no-difference from the first night when nothing moves', () => {
    expect(summarisePreview(series([{ inUse: 50, option: 50.2 }, { inUse: 51, option: 51.1 }]), 30, readinessBand, 1)).toMatchObject({ pairedDays: 2, state: 'no-difference', settled: false });
  });

  it('no-pairs with zero paired nights, whatever else is there', () => {
    expect(summarisePreview(series([]), 30, readinessBand, 1)).toMatchObject({ pairedDays: 0, state: 'no-pairs', meanDifference: null, largest: null });
    expect(summarisePreview(series([{ inUse: 50, option: null }, { inUse: null, option: 40 }]), 30, readinessBand, 1)).toMatchObject({ pairedDays: 0, state: 'no-pairs' });
  });

  it('lists the most recent nights, newest first, keeping nights where one side is missing', () => {
    const out = recentNights(series([{ inUse: 1, option: 2 }, { inUse: 3, option: null }, { inUse: 5, option: 6 }, { inUse: 7, option: 8 }]).points, 3);
    expect(out.map((p) => p.day)).toEqual([blankDay(3).day, blankDay(2).day, blankDay(1).day]);
    expect(out[2]).toMatchObject({ inUse: 3, option: null });
  });

  it('counts nights where the calculation in use has a value', () => {
    expect(nightsWithValue(series([{ inUse: 1, option: null }, { inUse: null, option: 2 }, { inUse: 3, option: 3 }]))).toBe(2);
  });

  it('knows when each alternative can first differ from Standard', () => {
    const slot = (metric: CandidateMetric, algo: string) => firstDiffers(SLOTS, metric, algo);
    expect(slot('readiness', CANDIDATE_ALGO.readiness)).toEqual({ kind: 'any-night' });
    expect(slot('maxHr', CANDIDATE_ALGO.maxHr)).toEqual({ kind: 'observed-max' });
    expect(slot('hrv', CANDIDATE_ALGO.hrvV1)).toEqual({ kind: 'any-night' });
    expect(slot('restingHr', CANDIDATE_ALGO.restingHr)).toEqual({ kind: 'any-night' });
    expect(slot('respiratory', CANDIDATE_ALGO.respiratory)).toEqual({ kind: 'any-night' });
    expect(slot('skinTemp', CANDIDATE_ALGO.skinTemp)).toEqual({ kind: 'any-night' });
    expect(slot('sleepScore', CANDIDATE_ALGO.sleepScore)).toEqual({ kind: 'any-night' });
    expect(slot('stages', CANDIDATE_ALGO.stagesV2)).toEqual({ kind: 'any-night' });
    expect(slot('hrv', 'unknown@1')).toEqual({ kind: 'any-night' });
  });

  it('the two earlier readiness calculations are identical up to 28 nights, and the current one starts at 7', () => {
    const night = { hrv: 40, sleepScore: 80, rhr: 55 };
    const history = (n: number) => Array.from({ length: n }, (_, i) => ({ hrv: 30 + (i % 7) * 4, sleepScore: 60 + (i % 5) * 5, rhr: 50 + (i % 4) }));
    const [v1, v2] = SLOTS.readiness.candidates;
    if (v1 === undefined || v2 === undefined) throw new Error('missing candidate');
    const score = (algo: typeof v2, n: number) => SLOTS.readiness.valueOf(algo.run({ history: history(n), ...night, calibration: DEFAULT_CALIBRATION })).value;
    for (const n of [5, 28]) expect(score(v2, n)).toBe(score(v1, n));
    expect(score(v2, 29)).not.toBe(score(v1, 29));
    expect(score(SLOTS.readiness.current, 6)).toBeNull();
    expect(score(SLOTS.readiness.current, 7)).not.toBeNull();
  });

  it('observed max heart rate is identical unless it beats the formula and no maximum is set', () => {
    const observed = SLOTS.maxHr.candidates[0];
    if (observed === undefined) throw new Error('missing candidate');
    const base = { birthYear: 1990, restingHr: null, maxHr: null };
    const formula = SLOTS.maxHr.current.run({ profile: base, year: 2026 });
    expect(observed.run({ profile: { ...base, observedMaxHr: formula - 5 }, year: 2026 })).toBe(formula);
    expect(observed.run({ profile: { ...base, observedMaxHr: formula + 5 }, year: 2026 })).toBe(formula + 5);
    expect(observed.run({ profile: { ...base, maxHr: 190, observedMaxHr: 205 }, year: 2026 })).toBe(SLOTS.maxHr.current.run({ profile: { ...base, maxHr: 190 }, year: 2026 }));
  });

  it('no-difference below the display resolution', () => {
    const points = Array.from({ length: 20 }, (_, i) => ({ inUse: 50 + i, option: 50.4 + i }));
    expect(summarisePreview(series(points), 30, readinessBand, 1)).toMatchObject({ pairedDays: 20, state: 'no-difference', bandChanges: 0, bandMoves: [] });
  });

  it('the 90-day window counts its own paired days', () => {
    const points = Array.from({ length: 90 }, (_, i) => ({ inUse: i < 50 || i >= 81 ? 68 : null, option: 60 }));
    expect(summarisePreview(series(points), 30, readinessBand, 1)).toMatchObject({ pairedDays: 9, state: 'ready', settled: true });
    expect(summarisePreview(series(points), 90, readinessBand, 1)).toMatchObject({ pairedDays: 59, state: 'ready', bandChanges: 59 });
  });

  it('the reference comes from the vendor export when given', () => {
    const day = shadowDay(0, 'hrv', 50, 52);
    const official = vendor([cycle(day.start + 600, { hrvMs: 55, skinTempC: 33.1, recoveryPct: 70, dayStrain: 9 })]);
    expect(previewSeries([day], 'hrv', 'hrv.fake@2', official).points[0]).toEqual({ day: day.day, inUse: 50, option: 52, reference: 55 });
    expect(previewSeries([day], 'hrv', 'hrv.fake@2', null).points[0]?.reference).toBeNull();
    const skin = shadowDay(0, 'skinTemp', 0.1, 0.2);
    expect(previewSeries([skin], 'skinTemp', 'skinTemp.fake@2', official).points[0]?.reference).toBeNull();
    const load = shadowDay(0, 'maxHr', 8, 9);
    expect(previewSeries([load], 'maxHr', 'maxHr.fake@2', official).points[0]?.reference).toBe(9);
  });

  it('pairs a day with the cycle starting within 3 h and the sleep that overlaps most', () => {
    const start = dayStartAt(3);
    const day = blankDay(3, {
      sleep: {
        ...blankDay(3).sleep,
        periods: [{ onset: start, offset: start + 8 * 3_600, asleepS: 7 * 3_600, inBedS: 8 * 3_600, nap: false, source: 'detected', editId: null }],
      },
    });
    expect(PAIR_WINDOW_S).toBe(3 * 3_600);
    expect(pairedCycle(day, [cycle(start + 2 * 3_600, { recoveryPct: 5 }), cycle(start - 200, { recoveryPct: 61 })])?.recoveryPct).toBe(61);
    expect(pairedCycle(day, [cycle(start + 4 * 3_600)])).toBeNull();
    expect(pairedSleep(day, [sleep(start + 12 * 3_600, { performancePct: 50 })])).toBeNull();
    expect(pairedSleep(day, [sleep(start + 12 * 3_600, { performancePct: 50 }), sleep(start - 1_800, { performancePct: 70 })])?.performancePct).toBe(70);
  });

  it('the stages reference is the deep and REM share of the paired vendor sleep', () => {
    const start = dayStartAt(3);
    const record = blankDay(3, {
      sleep: {
        ...blankDay(3).sleep,
        periods: [{ onset: start, offset: start + 8 * 3_600, asleepS: 7 * 3_600, inBedS: 8 * 3_600, nap: false, source: 'detected', editId: null }],
      },
    });
    const day: ShadowDay = { ...shadowDay(3, 'stages', 40, 45), record };
    const staged = vendor([], [sleep(start - 600, { lightMin: 240, deepMin: 90, remMin: 90 })]);
    expect(previewSeries([day], 'stages', 'stages.fake@2', staged).points[0]?.reference).toBeCloseTo(42.857, 3);
    const unstaged = vendor([], [sleep(start - 600, { lightMin: 240, deepMin: null, remMin: 90 })]);
    expect(previewSeries([day], 'stages', 'stages.fake@2', unstaged).points[0]?.reference).toBeNull();
  });

  describe('on a store', () => {
    const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: null };
    const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA', name: 'Band', model: '5.0', firmware: '1', serial: 'S', ownerSince: null, configSnapshot: null };
    const FAKE: Slots = { ...SLOTS, hrv: { ...SLOTS.hrv, candidates: [{ algo: 'hrv.fake@9', run: () => succeed({ rmssd: 77, rejectedShare: null }, 1, 'hrv.fake@9') }] } };
    let store: Store;

    beforeEach(async () => {
      store = await openStore(openStrictDriver());
    });
    afterEach(async () => {
      await store.driver.close();
    });

    it('calculationPreview writes nothing and covers the last 90 days', async () => {
      const deviceId = (await store.upsertDevice(DEVICE)).id;
      const rows = simulateDays(deviceId, { days: 3 });
      await store.insertSamples(rows);
      const last = rows[rows.length - 1]?.t ?? 0;
      const base = { deviceId, profile: PROFILE, tzOffsetS: TZ_S, slots: FAKE };
      await recomputeDays(store, { ...base, from: rows[0]?.t ?? 0, to: last + 1 });
      const before = JSON.stringify(await store.listDays(deviceId, '0000-01-01', '9999-12-31'));
      const preview = await calculationPreview(store, { ...base, metric: 'hrv', optionAlgo: 'hrv.fake@9', nowS: last + 60, reference: null });
      expect(JSON.stringify(await store.listDays(deviceId, '0000-01-01', '9999-12-31'))).toBe(before);
      expect(preview.inUseAlgo).toBe(ALGO.hrv);
      expect(preview.points).toHaveLength(3);
      for (const point of preview.points) {
        expect(point.option).toBe(77);
        expect(point.inUse).toBeGreaterThan(20);
      }
      const later = await calculationPreview(store, { ...base, metric: 'hrv', optionAlgo: 'hrv.fake@9', nowS: last + 200 * 86_400, reference: null });
      expect(later.points).toEqual([]);
    }, 60_000);

    it('leaves out readings of today that are dated later than now', async () => {
      const deviceId = (await store.upsertDevice(DEVICE)).id;
      const rows = simulateDays(deviceId, { days: 2 });
      const nowS = (rows[rows.length - 1]?.t ?? 0) - 10 * 3_600;
      const preview = (): Promise<PreviewSeries> =>
        calculationPreview(store, { deviceId, profile: PROFILE, tzOffsetS: TZ_S, metric: 'load', optionAlgo: CANDIDATE_ALGO.load, nowS, reference: null });
      await store.insertSamples(rows.filter((row) => row.t <= nowS));
      const real = await preview();
      expect(real.points).toHaveLength(2);
      await store.insertSamples(rows.filter((row) => row.t > nowS + 3_600).map((row) => ({ ...row, hr: 170 })));
      expect(await preview()).toEqual(real);
    }, 60_000);
  });
});

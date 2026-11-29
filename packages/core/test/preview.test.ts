import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ALGO, succeed } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import {
  PAIR_WINDOW_S,
  PREVIEW_DAYS,
  PREVIEW_MIN_DAYS,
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
  it('uses 30- and 90-day windows and needs 14 paired days', () => {
    expect(PREVIEW_DAYS).toBe(90);
    expect(PREVIEW_WINDOWS).toEqual([30, 90]);
    expect(PREVIEW_MIN_DAYS).toBe(14);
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
    expect(summary).toMatchObject({ windowDays: 30, pairedDays: 30, state: 'ready', neededDays: 0, bandChanges: 10 });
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

  it('not-enough below 14 paired days, with the count still needed', () => {
    const points = Array.from({ length: 30 }, (_, i) => ({ inUse: i < 9 ? 68 : null, option: 60 }));
    expect(summarisePreview(series(points), 30, readinessBand, 1)).toMatchObject({ pairedDays: 9, state: 'not-enough', neededDays: 5 });
  });

  it('no-difference below the display resolution', () => {
    const points = Array.from({ length: 20 }, (_, i) => ({ inUse: 50 + i, option: 50.4 + i }));
    expect(summarisePreview(series(points), 30, readinessBand, 1)).toMatchObject({ pairedDays: 20, state: 'no-difference', neededDays: 0, bandChanges: 0, bandMoves: [] });
  });

  it('the 90-day window counts its own paired days', () => {
    const points = Array.from({ length: 90 }, (_, i) => ({ inUse: i < 50 || i >= 81 ? 68 : null, option: 60 }));
    expect(summarisePreview(series(points), 30, readinessBand, 1)).toMatchObject({ pairedDays: 9, state: 'not-enough', neededDays: 5 });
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
  });
});

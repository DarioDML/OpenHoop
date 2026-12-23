import { describe, expect, it } from 'vitest';
import type { Profile } from '@openhoop/analytics';
import { ALGO, CANDIDATE_ALGO } from '@openhoop/analytics';
import { READINESS_BASELINE_Z, SLOTS, buildReport, compareCandidates, openStore, recomputeDays } from '../src/index';
import type { ActiveAlgos, FitRow, MetricReport, ShadowDay, ShadowValue, Slots, VendorCycle, VendorData } from '../src/index';
import { blankDay } from './dayFactory';
import { openStrictDriver } from './strictDriver';
import { TZ_S, simulateDays } from './sampleFactory';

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

const CANDIDATE = 'hrv.fake@9';
const FITTED = 'hrv.fit@1';

const FAKE: Slots = {
  ...SLOTS,
  hrv: {
    ...SLOTS.hrv,
    candidates: [{ algo: CANDIDATE, run: () => ({ ok: false, reason: 'no-data', algo: CANDIDATE }) }],
    probes: [],
    fitted: [
      {
        algo: FITTED,
        features: () => null,
        fit: (rows: readonly FitRow[]) => ({ offset: rows.reduce((sum, r) => sum + r.reference - (r.features['x'] ?? 0), 0) / rows.length }),
        predict: (features, params) => (features['x'] ?? 0) + (params['offset'] ?? 0),
      },
    ],
  },
};

function entry(algo: string, value: number | null, probe: string | null = null, features: ShadowValue['features'] = null): ShadowValue {
  return { algo, probe, value, reason: value === null ? 'no-data' : null, features };
}

function cycle(startT: number, fields: Partial<VendorCycle>): VendorCycle {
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

function vendorOf(cycles: VendorCycle[]): VendorData {
  return { cycles, sleeps: [], workouts: [], journal: [] };
}

function day(index: number, values: ShadowDay['values']): ShadowDay {
  const record = blankDay(index);
  return { day: record.day, start: record.start, end: record.end, record, active: ACTIVE, values };
}

function hrvReport(days: ShadowDay[], vendor: VendorData): MetricReport {
  const report = buildReport(days, vendor, FAKE).metrics.find((m) => m.metric === 'hrv');
  if (report === undefined) throw new Error('no hrv report');
  return report;
}

const truth = (i: number): number => 50 + 10 * Math.sin(i / 3) + (i % 4);

describe('comparison', () => {
  it('judges every version on the nights they all share', () => {
    const days = Array.from({ length: 32 }, (_, i) =>
      day(i, {
        hrv: [entry(ALGO.hrv, truth(i) + (i % 2 === 0 ? 3 : -3)), entry(CANDIDATE, i >= 30 ? null : truth(i) + 1), entry(FITTED, null, null, { x: truth(i) })],
      }),
    );
    const vendor = vendorOf(days.map((d, i) => cycle(d.start + 300, { hrvMs: truth(i) })));
    const report = hrvReport(days, vendor);
    expect(report).toMatchObject({ shared: 30, fitNights: 20, heldOutNights: 10, atBaseline: null });
    const current = report.versions.find((v) => v.kind === 'current');
    const candidate = report.versions.find((v) => v.kind === 'candidate');
    expect(current).toMatchObject({ algo: ALGO.hrv, verdict: 'current', available: 32 });
    expect(current?.heldOut?.n).toBe(10);
    expect(candidate).toMatchObject({ algo: CANDIDATE, verdict: 'no-worse', available: 30 });
    expect(candidate?.heldOut?.mae).toBeCloseTo(1, 9);
    expect(report.nights).toHaveLength(30);
    expect(report.nights.filter((n) => n.heldOut)).toHaveLength(10);
    expect(report.nights[0]?.values.slice(0, 2)).toEqual([truth(0) + 3, truth(0) + 1]);
  });

  it('fewer than 10 held-out nights gives too-few', () => {
    const days = Array.from({ length: 12 }, (_, i) => day(i, { hrv: [entry(ALGO.hrv, truth(i) + 3), entry(CANDIDATE, truth(i) + 1)] }));
    const report = hrvReport(days, vendorOf(days.map((d, i) => cycle(d.start, { hrvMs: truth(i) }))));
    expect(report.heldOutNights).toBe(4);
    expect(report.versions.find((v) => v.kind === 'candidate')?.verdict).toBe('too-few');
  });

  it('fitted versions are fitted on the fit set only', () => {
    const days = Array.from({ length: 30 }, (_, i) =>
      day(i, { hrv: [entry(ALGO.hrv, truth(i)), entry(CANDIDATE, truth(i)), entry(FITTED, null, null, { x: truth(i) })] }),
    );
    const vendor = vendorOf(days.map((d, i) => cycle(d.start, { hrvMs: truth(i) + (i < 20 ? 2 : 5) })));
    const fitted = hrvReport(days, vendor).versions.find((v) => v.kind === 'fitted');
    expect(fitted?.algo).toBe(FITTED);
    expect(fitted?.params?.['offset']).toBeCloseTo(2, 9);
    expect(fitted?.heldOut?.bias).toBeCloseTo(-3, 9);
    expect(fitted?.available).toBe(30);
  });

  it('readiness at-baseline cluster', () => {
    const z = [0.05, -0.2, 1, 0.0, 0.25, -1.5];
    const official = [70, 80, 95, 60, 90, 40];
    const days = z.map((zi, i) => day(i, { readiness: [entry(ALGO.readiness, 50 + 17 * zi, null, { z: zi })] }));
    const vendor = vendorOf(days.map((d, i) => cycle(d.start, { recoveryPct: official[i] ?? null })));
    const report = buildReport(days, vendor, SLOTS).metrics.find((m) => m.metric === 'readiness');
    expect(READINESS_BASELINE_Z).toBe(0.25);
    expect(report?.atBaseline).toEqual({ n: 4, median: 75, q1: 67.5, q3: 82.5 });
  });

  it('skin temperature compares the deviation with the official values through the same baseline rule', () => {
    const abs = [33.0, 33.2, 33.4, 33.1, 33.3, 33.6];
    const days = abs.map((_, i) => day(i, { skinTemp: [entry(ALGO.skinTemp, i < 3 ? null : 0.1 * i), entry(CANDIDATE_ALGO.skinTemp, i < 3 ? null : 0.1 * i)] }));
    const vendor = vendorOf(days.map((d, i) => cycle(d.start, { skinTempC: abs[i] ?? null })));
    const report = buildReport(days, vendor, SLOTS).metrics.find((m) => m.metric === 'skinTemp');
    expect(report?.shared).toBe(3);
    expect(report?.versions.map((v) => v.algo)).toEqual([ALGO.skinTemp, CANDIDATE_ALGO.skinTemp]);
    expect(report?.nights.map((n) => n.reference)).toEqual([
      expect.closeTo(33.1 - 33.2, 9),
      expect.closeTo(33.3 - (33.0 + 33.2 + 33.4 + 33.1) / 4, 9),
      expect.closeTo(33.6 - (33.0 + 33.2 + 33.4 + 33.1 + 33.3) / 5, 9),
    ]);
  });

  it('compareCandidates runs the shadow pass over the days of the export', async () => {
    const store = await openStore(openStrictDriver());
    try {
      const deviceId = (await store.upsertDevice({ bleId: 'AA', name: 'Band', model: '5.0', firmware: '1', serial: 'S', ownerSince: null, configSnapshot: null })).id;
      const rows = simulateDays(deviceId, { days: 3 });
      await store.insertSamples(rows);
      const profile: Profile = { maxHr: 190, birthYear: null, restingHr: null };
      const stored = await recomputeDays(store, { deviceId, from: rows[0]?.t ?? 0, to: (rows[rows.length - 1]?.t ?? 0) + 1, profile, tzOffsetS: TZ_S });
      const vendor = vendorOf(stored.map((d) => cycle(d.start + 60, { hrvMs: (d.hrv.value ?? 0) + 2 })));
      const report = await compareCandidates(store, vendor, { deviceId, profile, tzOffsetS: TZ_S });
      expect(report.from).toBe(stored[0]?.day);
      const hrv = report.metrics.find((m) => m.metric === 'hrv');
      expect(hrv?.shared).toBe(3);
      expect(hrv?.nights.map((n) => (n.values[0] ?? 0) - (n.reference ?? 0))).toEqual([expect.closeTo(-2, 9), expect.closeTo(-2, 9), expect.closeTo(-2, 9)]);
      expect(await compareCandidates(store, vendorOf([]), { deviceId, profile, tzOffsetS: TZ_S })).toEqual({ from: null, to: null, metrics: [] });
    } finally {
      await store.driver.close();
    }
  }, 60_000);
});

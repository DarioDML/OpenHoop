import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CALIBRATION,
  LOAD_MODELS,
  READINESS_NIGHTS,
  dayDose,
  doseByZone,
  explainDayDose,
  explainHrvTrend,
  explainHrvV1,
  explainHrvV2,
  explainLoadTrend,
  explainReadinessOwnRange,
  explainReadinessV1,
  explainReadinessV2,
  explainSleepBank,
  explainSleepConsistency,
  explainSleepNeed,
  explainSleepScore,
  ratioForScore,
} from '../src/index';
import type { HrvWindow, Night, ReadinessNight, Sample } from '../src/index';

const HOUR_S = 3_600;

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function nightOf(seconds: number): Night {
  return { periods: [{ onset: 0, offset: seconds - 1, asleepS: seconds, inBedS: seconds, hrMin: null, hrMean: null }], onset: 0, offset: seconds - 1, asleepS: seconds, inBedS: seconds };
}

function beats(seconds: number, seed: number, change: (s: Sample) => Sample = (s) => s): Sample[] {
  const rand = lcg(seed);
  return Array.from({ length: seconds }, (_, t) =>
    change({ t, hr: 60, rr: [1_000 + Math.round(45 * Math.sin((2 * Math.PI * t) / 4) + (rand() - 0.5) * 16)], steps: null, skinTempC: 33, spo2Raw: null, state: 'SLEEP', motionG: 0.005 }),
  );
}

function tally(windows: readonly HrvWindow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { rejected } of windows) out[rejected ?? 'accepted'] = (out[rejected ?? 'accepted'] ?? 0) + 1;
  return out;
}

describe('HRV windows', () => {
  const inHour = (s: Sample, hour: number): boolean => Math.floor(s.t / HOUR_S) === hour;

  it('keeps every window of a clean night', () => {
    const night = explainHrvV2(beats(2 * HOUR_S, 1), nightOf(2 * HOUR_S));
    expect(tally(night.windows)).toEqual({ accepted: (2 * HOUR_S - 300) / 30 + 1 });
    expect(night).toMatchObject({ outcome: { ok: true }, acceptedWindows: night.windows.length, neededWindows: 20 });
  });

  it('says why each window was left out', () => {
    const samples = beats(5 * HOUR_S, 2, (s) =>
      inHour(s, 1) ? { ...s, motionG: s.t % 10 < 2 ? 0.5 : 0.005 } : inHour(s, 3) ? { ...s, rr: s.t % 2 === 0 ? s.rr : [] , hr: null } : s,
    );
    const second = explainHrvV2(samples, nightOf(5 * HOUR_S));
    expect(second.outcome.ok).toBe(true);
    expect(Object.keys(tally(second.windows)).sort()).toEqual(['accepted', 'restless', 'too-few-beats']);
    for (const w of second.windows) if (w.start >= HOUR_S && w.end <= 2 * HOUR_S) expect(w.rejected).toBe('restless');
    const first = explainHrvV1(samples, nightOf(5 * HOUR_S));
    for (const w of first.windows) if (w.start >= 3 * HOUR_S && w.end <= 4 * HOUR_S) expect(w.rejected).toBe('no-heart-rate');
  });

  it('names lost seconds as the reason once too few are left for enough beats', () => {
    const samples = beats(2 * HOUR_S, 4).filter((s) => s.t < 3_000 || s.t >= 3_400);
    for (const [explain, needed] of [[explainHrvV1, 180], [explainHrvV2, 225]] as const) {
      const { windows } = explain(samples, nightOf(2 * HOUR_S));
      for (const w of windows) {
        expect(w.missingS).toBe(Math.max(0, Math.min(w.end, 3_400) - Math.max(w.start, 3_000)));
        expect(w.rejected === 'missing-seconds').toBe(300 - w.missingS < needed);
      }
      expect(tally(windows)['missing-seconds']).toBeGreaterThan(0);
    }
  });

  it('shows how far a night fell short', () => {
    const short = explainHrvV2(beats(600, 3), nightOf(600));
    expect(short).toMatchObject({ outcome: { ok: false, reason: 'low-coverage' }, acceptedWindows: 11, neededWindows: 20, noisyTiming: null });
    expect(explainHrvV2([], nightOf(600))).toMatchObject({ outcome: { ok: false, reason: 'no-data' }, windows: [] });
    const silent = beats(600, 3, (s) => ({ ...s, rr: [] }));
    expect(explainHrvV2(silent, nightOf(600))).toMatchObject({ outcome: { ok: false, reason: 'missing-signal' }, windows: [] });
  });
});

describe('Readiness', () => {
  const rand = lcg(4);
  const nights: ReadinessNight[] = Array.from({ length: 40 }, (_, i) => ({ hrv: i === 3 ? 0 : 40 + 30 * rand(), sleepScore: 60 + 30 * rand(), rhr: 48 + 8 * rand(), flagged: i % 10 === 9 }));
  const tonight = { hrv: 70, sleepScore: 88, rhr: 47 };

  it('counts the nights behind the baseline and the ones left out', () => {
    const { nights: counted } = explainReadinessOwnRange({ history: nights, ...tonight });
    expect(counted).toEqual({ given: 40, unusable: 1, flagged: 4, tooOld: 40 - 1 - 4 - READINESS_NIGHTS, used: READINESS_NIGHTS, needed: 7 });
  });

  it('gives each signal its usual value, spread, z and points', () => {
    const { components, outcome, spread } = explainReadinessOwnRange({ history: nights, ...tonight });
    if (!outcome.ok || components === null || spread === null) throw new Error('no score');
    const used = nights.filter((n) => n.hrv > 0 && n.flagged !== true).slice(-READINESS_NIGHTS);
    const mean = used.reduce((a, n) => a + n.rhr, 0) / used.length;
    const sd = Math.sqrt(used.reduce((a, n) => a + (n.rhr - mean) ** 2, 0) / (used.length - 1));
    expect(components.rhr).toMatchObject({ value: 47, mean, sd, weight: 0.35 });
    expect(components.rhr.z).toBeCloseTo((mean - 47) / sd, 12);
    expect(components.hrv.value).toBe(Math.log(70));
    for (const c of Object.values(components)) expect(c.z).toBeGreaterThan(0);
    expect(outcome.value.contributions).toEqual({ hrv: components.hrv.contribution, sleep: components.sleep.contribution, rhr: components.rhr.contribution });
  });

  it('shows the floor when every night was the same', () => {
    const same = Array.from({ length: 10 }, () => ({ hrv: 60, sleepScore: 80, rhr: 50 }));
    const { components, spread } = explainReadinessOwnRange({ history: same, hrv: 60, sleepScore: 80, rhr: 50 });
    expect(components).toMatchObject({ hrv: { sd: 0.05 }, sleep: { sd: 3, z: 0 }, rhr: { sd: 1, z: 0 } });
    expect(components?.hrv.z).toBeCloseTo(0, 12);
    expect(spread).toBe(0.6);
  });

  it('explains the earlier methods too', () => {
    const v1 = explainReadinessV1({ history: nights, ...tonight });
    const v2 = explainReadinessV2({ history: nights, ...tonight });
    expect(v1.nights).toMatchObject({ used: 39, flagged: 0, tooOld: 0, needed: 3 });
    expect(v2.nights).toMatchObject({ used: 28, flagged: 4 });
    for (const { components, outcome } of [v1, v2]) {
      if (!outcome.ok || components === null) throw new Error('no score');
      expect(components.hrv.weighted + components.sleep.weighted + components.rhr.weighted).toBe(outcome.value.z);
    }
    expect(explainReadinessV2({ history: nights, ...tonight, hrv: 0 })).toMatchObject({ outcome: { ok: false, reason: 'missing-signal' }, components: null });
  });
});

describe('Sleep', () => {
  it('splits the need into baseline, debt, strain and naps', () => {
    const need = explainSleepNeed({ debtMs: 1_800_000, load: 12, napMs: 1_200_000 });
    expect(need).toMatchObject({ baselineMs: DEFAULT_CALIBRATION.sleepBaselineMs, debtMs: 1_800_000, napMs: 1_200_000, load: 12 });
    expect(need.totalMs).toBe(need.baselineMs + need.debtMs + need.strainMs - need.napMs);
  });

  it('splits the score, and ratioForScore undoes it', () => {
    const { parts, outcome } = explainSleepScore({ asleepMs: 24_000_000, needMs: 30_000_000, consistency: 70 });
    if (parts === null || !outcome.ok) throw new Error('no score');
    expect(parts.ratio).toBe(0.8);
    expect(outcome.value).toBe(parts.raw);
    expect(ratioForScore(outcome.value, 70)).toBeCloseTo(0.8, 12);
    expect(explainSleepScore({ asleepMs: 0, needMs: 30_000_000, consistency: null })).toMatchObject({ outcome: { ok: false, reason: 'no-sleep' }, parts: null });
  });

  it('shows how far bed and wake times were apart', () => {
    const nights = [0, 1, 2, 3].map((i) => ({ onset: i * 86_400 + (i % 2) * 3_600, offset: i * 86_400 + 28_800, onsetTzS: 0, offsetTzS: 0 }));
    expect(explainSleepConsistency(nights)).toMatchObject({ nights, onsetDeviationMin: 30, offsetDeviationMin: 0 });
    const aHourOn = nights.map((n, i) => (i % 2 === 0 ? n : { ...n, onsetTzS: -3_600 }));
    expect(explainSleepConsistency(aHourOn)).toMatchObject({ onsetDeviationMin: 0, offsetDeviationMin: 0 });
    expect(explainSleepConsistency(nights.slice(0, 1))).toMatchObject({ outcome: { ok: false, reason: 'needs-history' }, onsetDeviationMin: null });
  });

  it('weighs the short nights of the bank by how long ago they were', () => {
    const { nights } = explainSleepBank([{ needS: 30_000, asleepS: 27_000 }, { needS: null, asleepS: 25_000 }, { needS: 30_000, asleepS: 31_000 }]);
    expect(nights).toEqual([
      { nightsAgo: 0, shortS: 3_000, weight: Math.exp(-1 / 4), contributionS: Math.exp(-1 / 4) * 3_000 },
      { nightsAgo: 2, shortS: 0, weight: Math.exp(-3 / 4), contributionS: 0 },
    ]);
  });
});

describe('Load', () => {
  const rand = lcg(6);
  const minutes = Array.from({ length: 900 }, (_, i) => (i % 50 === 0 ? null : 60 + 110 * rand() ** 3));

  it.each(LOAD_MODELS.map((m) => [m.algo, m] as const))('%s: divides the dose over the zones it came from', (_algo, model) => {
    const dose = explainDayDose(minutes, 50, 190, DEFAULT_CALIBRATION, model);
    const zones = doseByZone(minutes, 50, 190, null, DEFAULT_CALIBRATION, model);
    expect(dose).toMatchObject({ validMinutes: 882, totalMinutes: 900, neededMinutes: 600, outcome: dayDose(minutes, 50, 190, DEFAULT_CALIBRATION, model) });
    expect(zones.reduce((a, z) => a + z.minutes, 0)).toBe(882);
    expect(zones.reduce((a, z) => a + z.dose, 0)).toBeCloseTo(dose.sum, 9);
    expect(zones[4]?.dose).toBeGreaterThan(0);
  });

  it('keeps the minutes and the dose so far when they are too few', () => {
    expect(explainDayDose(minutes.slice(0, 100), 50, 190)).toMatchObject({ outcome: { ok: false, reason: 'low-coverage' }, validMinutes: 98 });
    expect(explainDayDose(minutes, 190, 190)).toMatchObject({ outcome: { ok: false, reason: 'missing-signal' }, validMinutes: 882 });
    expect(doseByZone(minutes, 190, 190).every((z) => z.minutes === 0)).toBe(true);
  });

  it('says how many measured days the trend has and needs', () => {
    const doses = Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? null : 1_000));
    expect(explainLoadTrend(doses, false)).toMatchObject({ outcome: { ok: false, reason: 'low-coverage' }, days: 30, neededDays: 28, neededMeasuredDays: 21 });
    expect(explainLoadTrend(doses.slice(0, 28), true)).toMatchObject({ outcome: { ok: false, reason: 'needs-history' }, days: 27 });
  });
});

describe('HRV trend', () => {
  it('counts the nights it compared and the ones it left out', () => {
    const nights = Array.from({ length: 50 }, (_, i) => ({ hrvMs: i % 12 === 0 ? null : 50 + (i % 5), flagged: i % 15 === 7 }));
    const trend = explainHrvTrend(nights);
    const lookBack = nights.slice(0, 43);
    expect(trend).toMatchObject({
      outcome: { ok: true },
      neededReferenceNights: 28,
      referenceNights: 28,
      flaggedNights: lookBack.filter((n) => n.flagged).length,
      emptyNights: lookBack.filter((n) => !n.flagged && n.hrvMs === null).length,
    });
    expect(trend.reference?.low).toBeCloseTo((trend.reference?.mean ?? 0) - 0.5 * (trend.reference?.sd ?? 0), 12);
  });
});

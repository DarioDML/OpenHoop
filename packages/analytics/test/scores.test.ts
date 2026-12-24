import { describe, expect, it } from 'vitest';
import {
  ALGO,
  CANDIDATE_ALGO,
  DEFAULT_CALIBRATION,
  HR_DIP_MIN_AWAKE_S,
  SLEEP_BANK_CAP_S,
  SLEEP_BANK_MIN_NIGHTS,
  SLEEP_BANK_NIGHTS,
  SLEEP_BANK_TAU_NIGHTS,
  SLEEP_EFFICIENCY_GOOD,
  READINESS_V2_NIGHTS,
  dayLoad,
  debtMs,
  detectWorkouts,
  effectiveMaxHr,
  hrrZoneFloors,
  isZoneFloors,
  awakeMeanHr,
  heartRateDip,
  READINESS_CALIBRATING_NIGHTS,
  readiness,
  readinessOwnRange,
  sleepBankS,
  readinessV2,
  sleepConsistency,
  sleepEfficiencyPct,
  sleepMeanHr,
  sleepNeedMs,
  sleepScore,
  sleepScoreRaw,
  strainNeedMs,
  zoneIndex,
  zoneSeconds,
} from '../src';
import type { Outcome, ReadinessNight, ReadinessResult, Sample } from '../src';
import { lcg, sample } from './helpers';

const T0 = 1_764_000_000;

describe('sleep need', () => {
  it('debt is half the shortfall', () => {
    expect(debtMs(30e6, 20e6)).toBe(5_000_000);
    expect(debtMs(40e6, 20e6)).toBe(7_668_000);
    expect(debtMs(20e6, 25e6)).toBe(0);
  });

  it('sleep need is baseline plus debt plus strain need minus naps', () => {
    expect(strainNeedMs(0)).toBe(0);
    expect(sleepNeedMs({ debtMs: 1_000_000, load: 0, napMs: 600_000 })).toBe(27_834_000 + 400_000);
    expect(sleepNeedMs({ debtMs: 0, load: 10, napMs: 0 })).toBeCloseTo(27_834_000 + strainNeedMs(10), 6);
  });

  it('strain need follows its curve up to Load 15, then rises 6.2 minutes per point', () => {
    const at15 = strainNeedMs(15);
    expect(at15 / 60_000).toBeCloseTo(38.3, 1);
    expect(Math.abs(strainNeedMs(15 - 1e-6) - at15)).toBeLessThan(1);
    expect(strainNeedMs(16) - at15).toBeCloseTo(372_000, 6);
    expect(strainNeedMs(21) / 60_000).toBeCloseTo(at15 / 60_000 + 37.2, 6);
    expect(strainNeedMs(21) / 60_000).toBeLessThan(80);
    expect(strainNeedMs(-3)).toBe(0);
    const steeper = { ...DEFAULT_CALIBRATION, strainNeedLinearMsPerLoad: 600_000 };
    expect(strainNeedMs(18, steeper) - strainNeedMs(15, steeper)).toBeCloseTo(1_800_000, 6);
  });
});

describe('sleep score', () => {
  it('a null consistency counts as 80; a real 0 stays 0', () => {
    const need = 30e6;
    const base = sleepScore({ asleepMs: 27e6, needMs: need, consistency: null });
    const at80 = sleepScore({ asleepMs: 27e6, needMs: need, consistency: 80 });
    const at0 = sleepScore({ asleepMs: 27e6, needMs: need, consistency: 0 });
    expect(base).toEqual(at80);
    expect(base.ok && at0.ok && base.value - at0.value).toBeCloseTo(80 * DEFAULT_CALIBRATION.sleepScoreConsistencyWeight, 9);
  });

  it('is clamped to 0-100 and gives reasons', () => {
    const tiny = sleepScore({ asleepMs: 1e6, needMs: 30e6, consistency: 50 });
    const huge = sleepScore({ asleepMs: 60e6, needMs: 30e6, consistency: 100 });
    expect(tiny).toMatchObject({ ok: true, value: 0, algo: ALGO.sleepScore });
    expect(huge.ok && huge.value).toBeLessThanOrEqual(100);
    expect(huge.ok && huge.value).toBeGreaterThan(98);
    expect(sleepScore({ asleepMs: 0, needMs: 30e6, consistency: null })).toMatchObject({ ok: false, reason: 'no-sleep' });
  });
});

describe('sleep bank', () => {
  const NEED = 8 * 3600;
  const short = (hours: number) => ({ needS: NEED, asleepS: NEED - hours * 3600 });
  const even = { needS: NEED, asleepS: NEED };

  it('weighs 14 nights with a four-night fade and a 10-hour cap', () => {
    expect(SLEEP_BANK_NIGHTS).toBe(14);
    expect(SLEEP_BANK_TAU_NIGHTS).toBe(4);
    expect(SLEEP_BANK_CAP_S).toBe(36_000);
    expect(SLEEP_BANK_MIN_NIGHTS).toBe(7);
  });

  it('14 nights each an hour short add up to about 3.4 hours', () => {
    const bank = sleepBankS(Array.from({ length: 14 }, () => short(1)));
    expect(bank).toMatchObject({ ok: true, algo: ALGO.sleepBank, coverage: 1 });
    expect(bank.ok && bank.value).toBeCloseTo(12_292, 0);
  });

  it('a short last night counts most', () => {
    const bank = sleepBankS([short(2), ...Array.from({ length: 13 }, () => even)]);
    expect(bank.ok && bank.value).toBeCloseTo(5_607, 0);
  });

  it('a short night a week back has mostly faded', () => {
    const nights = Array.from({ length: 14 }, (_, i) => (i === 6 ? short(2) : even));
    const bank = sleepBankS(nights);
    expect(bank.ok && bank.value).toBeCloseTo(1_251, 0);
  });

  it('is capped at 10 hours', () => {
    expect(sleepBankS(Array.from({ length: 14 }, () => short(3)))).toMatchObject({ ok: true, value: 36_000 });
  });

  it('surplus nights add nothing', () => {
    const surplus = { needS: NEED, asleepS: NEED + 3 * 3600 };
    const nights = [surplus, short(2), ...Array.from({ length: 12 }, () => even)];
    const bank = sleepBankS(nights);
    expect(bank.ok && bank.value).toBeCloseTo(7_200 * Math.exp(-2 / 4), 6);
    expect(sleepBankS(Array.from({ length: 14 }, () => surplus))).toMatchObject({ ok: true, value: 0 });
  });

  it('nights without a value add nothing and fewer than 7 known nights need history', () => {
    const unknown = { needS: null, asleepS: null };
    const seven = [short(1), unknown, ...Array.from({ length: 6 }, () => even)];
    expect(sleepBankS(seven)).toMatchObject({ ok: true, coverage: 7 / 14 });
    expect(sleepBankS(seven).ok && sleepBankS(seven)).toMatchObject({ value: expect.closeTo(3_600 * Math.exp(-1 / 4), 6) });
    expect(sleepBankS([short(1), ...Array.from({ length: 5 }, () => even), unknown])).toMatchObject({ ok: false, reason: 'needs-history', algo: ALGO.sleepBank });
  });

  it('only the last 14 nights count', () => {
    const nights = [...Array.from({ length: 14 }, () => even), short(5)];
    expect(sleepBankS(nights)).toMatchObject({ ok: true, value: 0 });
  });
});

describe('heart-rate dip', () => {
  const hr = (from: number, seconds: number, value: number): Sample[] => Array.from({ length: seconds }, (_, i) => sample(from + i, { hr: value }));

  it('is the drop from the awake mean in percent, a rise stays a number', () => {
    expect(heartRateDip(56, 70)).toMatchObject({ ok: true, algo: ALGO.hrDip, coverage: 1 });
    expect(heartRateDip(56, 70).ok && heartRateDip(56, 70)).toMatchObject({ value: expect.closeTo(20, 9) });
    expect(heartRateDip(63, 60)).toMatchObject({ ok: true, value: expect.closeTo(-5, 9) });
  });

  it('needs 4 hours of awake heart rate', () => {
    expect(HR_DIP_MIN_AWAKE_S).toBe(14_400);
    const day = hr(T0, 3 * 3600, 70);
    expect(awakeMeanHr(day, [], T0, T0 + 86_400)).toBeNull();
    expect(heartRateDip(56, awakeMeanHr(day, [], T0, T0 + 86_400))).toMatchObject({ ok: false, reason: 'low-coverage', algo: ALGO.hrDip });
    expect(heartRateDip(null, 70)).toMatchObject({ ok: false, reason: 'no-sleep' });
  });

  it('seconds inside a nap are not awake', () => {
    const samples = [...hr(T0, 5 * 3600, 70), ...hr(T0 + 5 * 3600, 3600, 50), ...hr(T0 + 6 * 3600, 3600, 70)];
    const nap = { start: T0 + 5 * 3600, end: T0 + 6 * 3600 };
    expect(awakeMeanHr(samples, [nap], T0, T0 + 86_400)).toBeCloseTo(70, 9);
    expect(awakeMeanHr(samples, [nap], T0 + 3600, T0 + 86_400)).toBeCloseTo(70, 9);
    expect(awakeMeanHr(samples, [nap], T0 + 2 * 3600, T0 + 86_400)).toBeCloseTo(70, 9);
    expect(awakeMeanHr(samples, [nap], T0 + 2 * 3600 + 1, T0 + 86_400)).toBeNull();
    expect(sleepMeanHr(samples, [nap])).toBeCloseTo(50, 9);
    expect(sleepMeanHr(samples, [])).toBeNull();
  });

  it('skips seconds without heart rate', () => {
    const samples = [...hr(T0, 4 * 3600, 60), ...Array.from({ length: 3600 }, (_, i) => sample(T0 + 4 * 3600 + i))];
    expect(awakeMeanHr(samples, [], T0, T0 + 86_400)).toBeCloseTo(60, 9);
  });
});

describe('sleep efficiency', () => {
  it('85 % is the good mark', () => {
    expect(SLEEP_EFFICIENCY_GOOD).toBe(85);
  });

  it('matches the app rule: asleep over in bed, stage wake caps asleep inside the window', () => {
    expect(sleepEfficiencyPct(31_860, 37_200, 0, 31_860)).toBe(86);
    expect(sleepEfficiencyPct(27_000, 28_800, 3_600, 28_800)).toBe(88);
    expect(sleepEfficiencyPct(27_000, 28_800, null, 28_800)).toBe(94);
    expect(sleepEfficiencyPct(27_000, 28_800, 40_000, 28_800)).toBe(0);
    expect(sleepEfficiencyPct(27_000, null, 0, 28_800)).toBeNull();
    expect(sleepEfficiencyPct(null, 28_800, 0, 28_800)).toBeNull();
  });
});

describe('raw sleep score', () => {
  it('is the unclamped version-1 value', () => {
    const tiny = { asleepMs: 1e6, needMs: 30e6, consistency: 50 };
    expect(sleepScoreRaw(tiny)).toBeLessThan(0);
    expect(sleepScore(tiny)).toMatchObject({ ok: true, value: 0 });
    const usual = { asleepMs: 27e6, needMs: 30e6, consistency: 70 };
    const score = sleepScore(usual);
    expect(score.ok && score.value).toBeCloseTo(sleepScoreRaw(usual) ?? Number.NaN, 9);
    expect(sleepScoreRaw({ asleepMs: 0, needMs: 30e6, consistency: null })).toBeNull();
    expect(sleepScoreRaw({ asleepMs: 27e6, needMs: 0, consistency: null })).toBeNull();
  });
});

describe('sleep consistency', () => {
  const inZone = (nights: { onset: number; offset: number }[], tzS: number) => nights.map((n) => ({ ...n, onsetTzS: tzS, offsetTzS: tzS }));
  const night = (day: number, onsetMin: number, offsetMin: number) => ({
    onset: T0 + day * 86_400 + onsetMin * 60,
    offset: T0 + day * 86_400 + offsetMin * 60,
  });

  it('identical clock times score 100; fewer than 2 nights needs history', () => {
    const base = T0 - (T0 % 86_400);
    const n = (d: number) => ({ onset: base + d * 86_400 + 3600, offset: base + d * 86_400 + 8 * 3600 });
    expect(sleepConsistency(inZone([n(0), n(1), n(2), n(3)], 0))).toMatchObject({ ok: true, value: 100, coverage: 1 });
    expect(sleepConsistency(inZone([n(0)], 0))).toMatchObject({ ok: false, reason: 'needs-history', algo: ALGO.sleepConsistency });
  });

  it('wraps around midnight and averages onset and offset deviations', () => {
    const base = T0 - (T0 % 86_400);
    const a = { onset: base - 10 * 60, offset: base + 7 * 3600 };
    const b = { onset: base + 86_400 + 10 * 60, offset: base + 86_400 + 7 * 3600 };
    const r = sleepConsistency(inZone([a, b], 0));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBeCloseTo(100 - 5 / 1.8, 9);
  });

  it('uses only the last 4 nights and honours the time zone', () => {
    const wild = night(0, 300, 900);
    const steady = [1, 2, 3, 4].map((d) => night(d, 0, 420));
    expect(sleepConsistency(inZone([wild, ...steady], 0))).toMatchObject({ ok: true, value: 100 });
    const r1 = sleepConsistency(inZone(steady, 3600));
    expect(r1).toMatchObject({ ok: true, value: 100 });
  });

  it('compares local clock times when the zone changes between and during nights', () => {
    const shifted = (day: number, onsetTzS: number, offsetTzS: number) => {
      const n = night(day, 0, 420);
      return { onset: n.onset - onsetTzS, offset: n.offset - offsetTzS, onsetTzS, offsetTzS };
    };
    const nights = [shifted(0, 3_600, 3_600), shifted(1, 3_600, 7_200), shifted(2, 7_200, 7_200), shifted(3, -28_800, -28_800)];
    expect(sleepConsistency(nights)).toMatchObject({ ok: true, value: 100 });
  });
});

describe('readiness', () => {
  const c = DEFAULT_CALIBRATION;

  it('the reference self-test case equals 100 once the strap offset is applied', () => {
    const r = readiness({ history: [], hrv: 103.2555, sleepScore: 80, rhr: 59.08321 - c.rhrOffsetBpm });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.score).toBeCloseTo(100, 9);
      expect(r.value.calibrating).toBe(true);
    }
  });

  it('readiness exposes the summed z', () => {
    const neutral = readiness({ history: [], hrv: 103.2555, sleepScore: 70, rhr: 59.08321 - c.rhrOffsetBpm });
    expect(neutral.ok && neutral.value.z).toBeCloseTo(0, 9);
    expect(neutral.ok && neutral.value.score).toBeCloseTo(100, 9);
    const half = readiness({ history: [], hrv: 51.62775, sleepScore: 70, rhr: 59.08321 - c.rhrOffsetBpm });
    expect(half.ok && half.value.z).toBeCloseTo(-0.7389, 4);
    expect(half.ok && half.value.score).toBeCloseTo(47.76, 2);
  });

  it('a strap RHR equal to the published reference reads as 4.6 bpm high', () => {
    const r = readiness({ history: [], hrv: 103.2555, sleepScore: 80, rhr: 59.08321 });
    expect(r.ok && r.value.score).toBeCloseTo(100 * Math.exp(-c.rhrWeight * c.rhrOffsetBpm), 9);
  });

  it('switches to the own mean RHR, without offset, from 4 nights of history', () => {
    const h = { hrv: 103.2555, sleepScore: 80, rhr: 60 };
    const three = readiness({ history: [h, h, h], hrv: 103.2555, sleepScore: 80, rhr: 60 });
    const four = readiness({ history: [h, h, h, h], hrv: 103.2555, sleepScore: 80, rhr: 60 });
    expect(three.ok && three.value.score).toBeCloseTo(100 * Math.exp(-c.rhrWeight * (60 + 4.6 - 59.08321)), 9);
    expect(three.ok && three.value.calibrating).toBe(false);
    expect(four.ok && four.value.score).toBeCloseTo(100, 9);
  });

  it('is calibrating with fewer than 3 nights', () => {
    const h = { hrv: 80, sleepScore: 70, rhr: 55 };
    expect(readiness({ history: [h, h], hrv: 80, sleepScore: 70, rhr: 55 })).toMatchObject({ ok: true, value: { calibrating: true } });
  });

  it('stays within 0-100 for HRV 5-300 and RHR 30-120', () => {
    const histories = [[], [{ hrv: 40, sleepScore: 60, rhr: 50 }], Array.from({ length: 6 }, () => ({ hrv: 150, sleepScore: 90, rhr: 70 }))];
    for (const history of histories) {
      for (let hrv = 5; hrv <= 300; hrv += 5) {
        for (let rhr = 30; rhr <= 120; rhr += 5) {
          for (const sleep of [0, 50, 100]) {
            const r = readiness({ history, hrv, sleepScore: sleep, rhr });
            expect(r.ok).toBe(true);
            if (r.ok) {
              expect(r.value.score).toBeGreaterThanOrEqual(0);
              expect(r.value.score).toBeLessThanOrEqual(100);
            }
          }
        }
      }
    }
  });

  it('contributions sum to score - 100 when the score is not clamped', () => {
    const rand = lcg(5);
    let checked = 0;
    for (let k = 0; k < 500; k++) {
      const history = Array.from({ length: Math.floor(rand() * 7) }, () => ({
        hrv: 30 + rand() * 120,
        sleepScore: 50 + rand() * 50,
        rhr: 45 + rand() * 25,
      }));
      const r = readiness({ history, hrv: 20 + rand() * 120, sleepScore: 40 + rand() * 60, rhr: 45 + rand() * 25 });
      if (!r.ok || r.value.score <= 0 || r.value.score >= 100) continue;
      const { hrv, sleep, rhr } = r.value.contributions;
      expect(Math.abs(hrv + sleep + rhr - (r.value.score - 100))).toBeLessThan(0.5);
      checked++;
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('a missing HRV returns a reason, not a number (Review Focus 3)', () => {
    expect(readiness({ history: [], hrv: Number.NaN, sleepScore: 80, rhr: 55 })).toEqual({
      ok: false,
      reason: 'missing-signal',
      algo: CANDIDATE_ALGO.readinessV1,
    });
    expect(readiness({ history: [], hrv: 0, sleepScore: 80, rhr: 55 }).ok).toBe(false);
  });
});

describe('readiness version 2', () => {
  const night = (hrv: number, flagged = false): ReadinessNight => ({ hrv, sleepScore: 70, rhr: 55, flagged });
  const nights = (count: number, hrv: number, flagged = false): ReadinessNight[] => Array.from({ length: count }, () => night(hrv, flagged));
  const scoreOf = (r: Outcome<ReadinessResult>): number => (r.ok ? r.value.score : Number.NaN);

  it('uses only the latest 28 qualifying nights', () => {
    const history = [...nights(12, 50), ...nights(28, 70)];
    const v1 = readiness({ history, hrv: 70, sleepScore: 70, rhr: 55 });
    const v2 = readinessV2({ history, hrv: 70, sleepScore: 70, rhr: 55 });
    expect(READINESS_V2_NIGHTS).toBe(28);
    expect(scoreOf(v1)).toBe(100);
    expect(v1.ok && 100 * Math.exp(v1.value.z)).toBeCloseTo(105.06, 1);
    expect(scoreOf(v2)).toBeCloseTo(93.89, 1);
    expect(v2.algo).toBe(CANDIDATE_ALGO.readiness);
  });

  it('tonight at 60 ms', () => {
    const history = [...nights(12, 50), ...nights(28, 70)];
    expect(scoreOf(readiness({ history, hrv: 60, sleepScore: 70, rhr: 55 }))).toBeCloseTo(89.14, 1);
    expect(scoreOf(readinessV2({ history, hrv: 60, sleepScore: 70, rhr: 55 }))).toBeCloseTo(79.66, 1);
  });

  it('flagged nights stay out of version 2 but not version 1', () => {
    const history = [...nights(28, 70), ...nights(5, 40, true)];
    const v1 = readiness({ history, hrv: 70, sleepScore: 70, rhr: 55 });
    expect(scoreOf(readinessV2({ history, hrv: 70, sleepScore: 70, rhr: 55 }))).toBeCloseTo(93.89, 1);
    expect(v1.ok && 100 * Math.exp(v1.value.z)).toBeCloseTo(102.39, 1);
  });

  it('counts qualifying nights, not calendar nights', () => {
    const history = Array.from({ length: 45 }, (_, i) => night(i % 3 === 2 ? Number.NaN : i < 2 ? 50 : 70));
    expect(history.filter((h) => Number.isFinite(h.hrv))).toHaveLength(30);
    expect(scoreOf(readinessV2({ history, hrv: 70, sleepScore: 70, rhr: 55 }))).toBeCloseTo(93.89, 1);
  });

  it('with fewer than 28 nights version 2 equals version 1', () => {
    const rand = lcg(11);
    const history = Array.from({ length: 20 }, () => ({ hrv: 30 + rand() * 90, sleepScore: 50 + rand() * 50, rhr: 45 + rand() * 20 }));
    const v1 = readiness({ history, hrv: 64, sleepScore: 76, rhr: 52 });
    const v2 = readinessV2({ history, hrv: 64, sleepScore: 76, rhr: 52 });
    expect(v2).toEqual({ ...v1, algo: CANDIDATE_ALGO.readiness });
  });

  it('calibrates and switches to the own RHR on the unflagged nights only', () => {
    const history = [night(70), night(70), ...nights(5, 70, true)];
    const v1 = readiness({ history, hrv: 70, sleepScore: 70, rhr: 55 });
    const v2 = readinessV2({ history, hrv: 70, sleepScore: 70, rhr: 55 });
    expect(v1.ok && v1.value.calibrating).toBe(false);
    expect(v2.ok && v2.value.calibrating).toBe(true);
    expect(v2.ok && v2.value.contributions.rhr).toBeLessThan(0);
  });

  it('a missing HRV tonight returns a reason with its own id', () => {
    expect(readinessV2({ history: [], hrv: Number.NaN, sleepScore: 80, rhr: 55 })).toEqual({
      ok: false,
      reason: 'missing-signal',
      algo: CANDIDATE_ALGO.readiness,
    });
  });
});

describe('readiness against the own usual nights', () => {
  const NORMAL: ReadinessNight = { hrv: 40, sleepScore: 80, rhr: 55 };
  const scoreOf = (r: Outcome<ReadinessResult>): number => (r.ok ? r.value.score : Number.NaN);

  function gaussian(rand: () => number): number {
    return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  }

  function wearer(nights: number, seed: number, usual: ReadinessNight = NORMAL): ReadinessNight[] {
    const rand = lcg(seed);
    return Array.from({ length: nights }, () => ({
      hrv: usual.hrv * Math.exp(0.15 * gaussian(rand)),
      sleepScore: usual.sleepScore + 6 * gaussian(rand),
      rhr: usual.rhr + 2 * gaussian(rand),
    }));
  }

  it('needs 7 complete nights that were not unusual', () => {
    const six = wearer(6, 1);
    const unusual = wearer(20, 2).map((n) => ({ ...n, flagged: true }));
    expect(readinessOwnRange({ history: [...unusual, ...six], ...NORMAL })).toEqual({ ok: false, reason: 'needs-history', algo: ALGO.readiness });
    expect(readinessOwnRange({ history: [...six, NORMAL], ...NORMAL }).ok).toBe(true);
    expect(READINESS_CALIBRATING_NIGHTS).toBe(7);
  });

  it('gives a usual night 50, whoever the wearer is', () => {
    for (const usual of [NORMAL, { hrv: 22, sleepScore: 70, rhr: 68 }, { hrv: 120, sleepScore: 92, rhr: 43 }]) {
      const history = wearer(28, 3, usual);
      const mean = (pick: (n: ReadinessNight) => number): number => history.reduce((a, n) => a + pick(n), 0) / history.length;
      const tonight = { hrv: Math.exp(mean((n) => Math.log(n.hrv))), sleepScore: mean((n) => n.sleepScore), rhr: mean((n) => n.rhr) };
      const r = readinessOwnRange({ history, ...tonight });
      expect(scoreOf(r)).toBeCloseTo(50, 6);
      if (r.ok) for (const points of Object.values(r.value.contributions)) expect(points).toBeCloseTo(0, 6);
    }
  });

  it('does not drift while every night is the same', () => {
    for (const n of [7, 14, 28, 60, 365]) expect(scoreOf(readinessOwnRange({ history: Array.from({ length: n }, () => NORMAL), ...NORMAL }))).toBeCloseTo(50, 9);
  });

  it('keeps about two nights in three in the medium band and rarely leaves 10 to 90', () => {
    const nights = wearer(1200, 4);
    const scores: number[] = [];
    for (let i = 28; i < nights.length; i++) {
      const tonight = nights[i];
      if (tonight !== undefined) scores.push(scoreOf(readinessOwnRange({ history: nights.slice(0, i), ...tonight })));
    }
    const share = (keep: (s: number) => boolean): number => scores.filter(keep).length / scores.length;
    expect(share((s) => s >= 34 && s < 67)).toBeGreaterThan(0.58);
    expect(share((s) => s >= 34 && s < 67)).toBeLessThan(0.76);
    expect(share((s) => s >= 67)).toBeGreaterThan(0.1);
    expect(share((s) => s < 34)).toBeGreaterThan(0.1);
    expect(share((s) => s < 10 || s > 90)).toBeLessThan(0.03);
  });

  it('rises with HRV and sleep, falls with resting heart rate, and its parts add up to the distance from 50', () => {
    const history = wearer(28, 5);
    const base = scoreOf(readinessOwnRange({ history, ...NORMAL }));
    expect(scoreOf(readinessOwnRange({ history, ...NORMAL, hrv: 50 }))).toBeGreaterThan(base);
    expect(scoreOf(readinessOwnRange({ history, ...NORMAL, sleepScore: 90 }))).toBeGreaterThan(base);
    expect(scoreOf(readinessOwnRange({ history, ...NORMAL, rhr: 60 }))).toBeLessThan(base);
    const r = readinessOwnRange({ history, hrv: 30, sleepScore: 88, rhr: 59 });
    expect(r.ok && r.value.contributions.hrv + r.value.contributions.sleep + r.value.contributions.rhr).toBeCloseTo(scoreOf(r) - 50, 9);
    expect(r.ok && r.value.contributions.hrv).toBeLessThan(0);
    expect(r.ok && r.value.contributions.sleep).toBeGreaterThan(0);
  });

  it('a wearer with almost no spread does not swing on a one-point change', () => {
    const history = Array.from({ length: 28 }, (_, i) => ({ ...NORMAL, rhr: 55 + (i % 2) * 0.1 }));
    expect(Math.abs(scoreOf(readinessOwnRange({ history, ...NORMAL, hrv: 40.4, rhr: 55.2 })) - 50)).toBeLessThan(6);
  });

  it('follows the last 28 nights', () => {
    const history = [...wearer(60, 6, { hrv: 80, sleepScore: 80, rhr: 48 }), ...wearer(28, 7)];
    expect(scoreOf(readinessOwnRange({ history, ...NORMAL }))).toBe(scoreOf(readinessOwnRange({ history: history.slice(-28), ...NORMAL })));
  });

  it('stays strictly between 0 and 100 and refuses a missing value', () => {
    const history = wearer(28, 8);
    for (const hrv of [5, 300]) for (const rhr of [30, 120]) {
      const s = scoreOf(readinessOwnRange({ history, hrv, sleepScore: 50, rhr }));
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(100);
    }
    expect(readinessOwnRange({ history, hrv: Number.NaN, sleepScore: 80, rhr: 55 })).toEqual({ ok: false, reason: 'missing-signal', algo: ALGO.readiness });
  });
});

describe('load', () => {
  it('a day with 200 valid minutes is low-coverage', () => {
    const minutes = Array.from({ length: 1440 }, (_, i) => (i < 200 ? 120 : null));
    expect(dayLoad(minutes, 57, 189)).toEqual({ ok: false, reason: 'low-coverage', algo: ALGO.load });
  });

  it('h = 94 at rest 57 and max 189 counts toward the sum', () => {
    const minutes = Array.from({ length: 1440 }, (_, i) => (i === 0 ? 94 : 60));
    const r = dayLoad(minutes, 57, 189);
    expect(r.ok && r.value).toBeCloseTo(0.78115 * Math.exp(0.065 * -6) ** 0.40855, 12);
  });

  it('maps heart-rate reserve onto the reference wearer', () => {
    const rand = lcg(4);
    const minutes = Array.from({ length: 1440 }, () => 60 + rand() * 100);
    const asRef = dayLoad(minutes, 57, 189);
    const shifted = dayLoad(minutes.map((h) => 50 + ((h - 57) * (199 - 50)) / (189 - 57)), 50, 199);
    expect(asRef.ok && shifted.ok).toBe(true);
    if (asRef.ok && shifted.ok) expect(shifted.value).toBeCloseTo(asRef.value, 9);
  });

  it('is monotonic in every minute and never exceeds 21', () => {
    const rand = lcg(9);
    const minutes = Array.from({ length: 1440 }, () => 50 + rand() * 80);
    const base = dayLoad(minutes, 55, 185);
    if (!base.ok) throw new Error('expected a load');
    for (let k = 0; k < 200; k++) {
      const i = Math.floor(rand() * minutes.length);
      const bumped = minutes.slice();
      bumped[i] = (bumped[i] ?? 0) + rand() * 40;
      const r = dayLoad(bumped, 55, 185);
      expect(r.ok && r.value).toBeGreaterThanOrEqual(base.value);
    }
    const maxed = dayLoad(Array.from({ length: 1440 }, () => 200), 55, 185);
    expect(maxed).toMatchObject({ ok: true, value: 21 });
  });
});

describe('zones and workouts', () => {
  it('zoneSeconds sums to the number of non-null seconds', () => {
    const rand = lcg(2);
    const hr = Array.from({ length: 5000 }, () => (rand() < 0.1 ? null : Math.round(30 + rand() * 180)));
    const z = zoneSeconds(hr, 58, 190);
    expect(z.reduce((a, b) => a + b, 0)).toBe(hr.filter((h) => h !== null).length);
  });

  it('places edges at 40/60/70/80/90 % of reserve', () => {
    expect(zoneSeconds([80, 100, 115, 125, 135, 145, 90], 50, 150)).toEqual([1, 2, 1, 1, 1, 1]);
  });

  it('gives the same zones from heart-rate reserve floors', () => {
    const floors = hrrZoneFloors(50, 150);
    expect(floors).toEqual([90, 110, 120, 130, 140]);
    expect(zoneSeconds([80, 100, 115, 125, 135, 145, 90], 50, 150, floors)).toEqual([1, 2, 1, 1, 1, 1]);
  });

  it('uses custom bpm floors instead of the reserve when given', () => {
    const floors = [100, 120, 140, 160, 180] as const;
    expect(zoneIndex(99, 50, 150, floors)).toBe(0);
    expect(zoneIndex(100, 50, 150, floors)).toBe(1);
    expect(zoneIndex(185, 50, 150, floors)).toBe(5);
    expect(zoneSeconds([90, 130, 150, 170, 190], 200, 100, floors)).toEqual([1, 0, 1, 1, 1, 1]);
  });

  it('accepts only five rising floors in a heart-rate range', () => {
    expect(isZoneFloors([100, 120, 140, 160, 180])).toBe(true);
    expect(isZoneFloors([100, 120, 120, 160, 180])).toBe(false);
    expect(isZoneFloors([100, 120, 140, 160])).toBe(false);
    expect(isZoneFloors([10, 120, 140, 160, 180])).toBe(false);
    expect(isZoneFloors(null)).toBe(false);
  });

  function day(segments: [number, number][]): Sample[] {
    const out: Sample[] = [];
    let t = T0;
    for (const [hr, seconds] of segments) for (let i = 0; i < seconds; i++) out.push(sample(t++, { hr }));
    return out;
  }

  it('detects 15 minutes above 50 % of reserve and bridges a 90 s dip', () => {
    const w = detectWorkouts(day([[60, 600], [160, 450], [100, 90], [160, 450], [60, 600]]), 60, 190);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ start: T0 + 600, end: T0 + 600 + 990 - 1, maxHr: 160 });
    expect(w[0]?.zoneSeconds.reduce((a, b) => a + b, 0)).toBe(990);
  });

  it('tallies workout zones with custom floors while detection keeps the reserve rule', () => {
    const samples = day([[60, 600], [160, 700], [60, 600]]);
    const reserve = detectWorkouts(samples, 60, 190);
    const custom = detectWorkouts(samples, 60, 190, [80, 100, 120, 140, 155]);
    expect(custom).toHaveLength(1);
    expect(custom[0]).toMatchObject({ start: reserve[0]?.start, end: reserve[0]?.end });
    expect(custom[0]?.zoneSeconds).toEqual([0, 0, 0, 0, 0, 700]);
    expect(reserve[0]?.zoneSeconds[5]).toBe(0);
  });

  it('splits at a 200 s dip and drops runs under 600 s', () => {
    expect(detectWorkouts(day([[60, 600], [160, 450], [100, 200], [160, 450], [60, 600]]), 60, 190)).toEqual([]);
    expect(detectWorkouts(day([[60, 100], [160, 599], [60, 100]]), 60, 190)).toEqual([]);
  });
});

describe('profile', () => {
  it('uses the set maximum, else 208 - 0.7 x age, else 190', () => {
    expect(effectiveMaxHr({ maxHr: 201, birthYear: 1990, restingHr: null }, 2026)).toBe(201);
    expect(effectiveMaxHr({ maxHr: null, birthYear: 1986, restingHr: null }, 2026)).toBeCloseTo(180, 9);
    expect(effectiveMaxHr({ maxHr: null, birthYear: null, restingHr: null }, 2026)).toBe(190);
  });
});

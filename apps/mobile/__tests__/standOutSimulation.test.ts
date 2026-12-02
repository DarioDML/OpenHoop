import { ALGO, offNight, type OffNightHistory, type OffNightValues } from '@openhoop/analytics';
import type { DayRecord, Derived } from '@openhoop/core';

import { MIN_BASELINE_NIGHTS, addDays } from '@/data/derived';
import { STAND_OUT_KEYS, standOutAt, standOutJudge } from '@/data/standOut';

import { FIRST_DAY, standOutDay } from './support/standOutDays';

const MISSING_SHARE = 0.05;
const YEAR = 365;
const LEAD_IN = 40;

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Person {
  /** How much of a value carries over to the next day. */
  carryOver: number;
  weekend: number;
  season: number;
  stepsLogSd: number;
}

const GONE: Derived = { value: null, reason: 'low-coverage', coverage: null, algo: 'x' };

function nightOf(day: DayRecord): OffNightValues {
  return { restingHr: day.restingHr.value, respiratory: day.respiratoryRate.value, skinTempC: day.skinTempC.value, hrvMs: day.hrv.value };
}

/**
 * A stable person: the five night values share a common part, each value carries over from the day before, weekends
 * differ, the year drifts slowly, steps, HRV and Load are skewed, values are rounded as stored and one in twenty is
 * missing. Unusual nights are flagged by the app's own rule, so they leave the usual as they do in the app.
 */
function stableDays(seed: number, count: number, { carryOver, weekend, season, stepsLogSd }: Person): DayRecord[] {
  const next = random(seed);
  const normal = (): number => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const round = (value: number, decimals: number): number => Number(value.toFixed(decimals));
  const state = STAND_OUT_KEYS.map(() => normal());
  const flags: OffNightHistory[] = [];
  return Array.from({ length: count }, (_, d) => {
    const common = normal();
    state.forEach((before, k) => {
      const fresh = k < 5 ? 0.5 * common + Math.sqrt(0.75) * normal() : normal();
      state[k] = carryOver * before + Math.sqrt(1 - carryOver ** 2) * fresh;
    });
    const at = (k: number): number => state[k] ?? 0;
    const restDay = d % 7 >= 5 ? weekend : 0;
    const drift = season * Math.sin((2 * Math.PI * d) / YEAR);
    const record = standOutDay(addDays(FIRST_DAY, d), {
      restingHr: round(52 + 2 * (at(0) + drift) + 0.5 * restDay, 0),
      hrv: round(60 * Math.exp(-0.12 * (at(1) + drift)), 1),
      respiratoryRate: round(14.5 + 0.5 * at(2), 1),
      skinTemp: round(33.5 + 0.3 * at(3), 2),
      spo2: round(Math.min(99, 96.5 + at(4)), 1),
      asleepH: 7.2 + 0.7 * at(5) + 0.6 * restDay,
      steps: 8000 * Math.exp(stepsLogSd * at(6) - 0.2 * restDay),
      load: Math.min(21, Math.max(0, 9 + 3 * at(7) + (next() < 0.25 ? 4 : 0))),
    });
    const gone = (): boolean => next() < MISSING_SHARE;
    const day: DayRecord = {
      ...record,
      ...(gone() ? { restingHr: GONE } : {}),
      ...(gone() ? { hrv: GONE } : {}),
      ...(gone() ? { spo2: GONE } : {}),
      ...(gone() ? { steps: null } : {}),
    };
    const tonight = nightOf(day);
    const verdict = offNight(tonight, flags);
    const flagged = verdict.ok && verdict.value.flagged;
    flags.push({ ...tonight, flagged });
    return { ...day, offNight: { algo: ALGO.offNight, reason: null, flagged, level: flagged ? 'first' : 'none', run: flagged ? 1 : 0, signals: [], checks: [] } };
  });
}

interface Shares {
  average: number;
  worst: number;
  unusualNights: number;
}

function sharesOf(people: number, from: number, days: number, person: Person): Shares {
  const shares: number[] = [];
  let unusual = 0;
  for (let p = 1; p <= people; p++) {
    const records = stableDays(p * 101, from + days + 1, person);
    const judge = standOutJudge(records);
    let found = 0;
    let judged = 0;
    for (let i = from; i < from + days; i++) {
      const state = judge.at(i);
      if (state.kind !== 'compared') continue;
      judged++;
      if (state.total > 0) found++;
    }
    shares.push(judged === 0 ? 0 : found / judged);
    unusual += records.filter((r) => r.offNight?.flagged === true).length;
  }
  return { average: shares.reduce((a, b) => a + b, 0) / shares.length, worst: Math.max(...shares), unusualNights: unusual / (people * (from + days + 1)) };
}

describe('false alarms of a stable person, with unusual nights left out as in the app', () => {
  it.each<[string, Person]>([
    ['independent days', { carryOver: 0, weekend: 0, season: 0, stepsLogSd: 0.4 }],
    ['independent days, very uneven steps', { carryOver: 0, weekend: 0, season: 0, stepsLogSd: 0.7 }],
    ['carry-over 0.3, weekends, very uneven steps', { carryOver: 0.3, weekend: 1, season: 0, stepsLogSd: 0.7 }],
    ['carry-over 0.6, weekends, a season, very uneven steps', { carryOver: 0.6, weekend: 1, season: 1, stepsLogSd: 0.7 }],
    ['carry-over 0.8, weekends, a season, very uneven steps', { carryOver: 0.8, weekend: 1, season: 1, stepsLogSd: 0.7 }],
  ])('%s: the worst of 20 people sees a finding on fewer than 1 day in 10 over a year', (_, person) => {
    const { average, worst, unusualNights } = sharesOf(20, LEAD_IN, YEAR, person);
    expect(worst).toBeLessThan(0.1);
    expect(average).toBeGreaterThan(0.005);
    expect(unusualNights).toBeGreaterThan(0.005);
  });

  it.each<[string, Person]>([
    ['independent days', { carryOver: 0, weekend: 0, season: 0, stepsLogSd: 0.7 }],
    ['carry-over 0.8 and weekends', { carryOver: 0.8, weekend: 1, season: 0, stepsLogSd: 0.7 }],
  ])('%s: on average on fewer than 1 day in 10 in the first two weeks', (_, person) => {
    expect(sharesOf(150, MIN_BASELINE_NIGHTS + 1, 12, person).average).toBeLessThan(0.1);
  });

  it('a real change in one value is still found', () => {
    const records = stableDays(7, 120, { carryOver: 0.3, weekend: 1, season: 0, stepsLogSd: 0.7 });
    records[100] = standOutDay(addDays(FIRST_DAY, 100), { restingHr: 64 });
    const state = standOutAt(records, 100);
    expect(state.kind === 'compared' ? state.items.map((i) => i.key) : []).toContain('restingHr');
  });
});

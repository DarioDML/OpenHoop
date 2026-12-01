import type { DayRecord } from '@openhoop/core';

import { MIN_BASELINE_NIGHTS, addDays, baselineAt } from '@/data/derived';
import { STAND_OUT_KEYS, STAND_OUT_LOOKBACK_DAYS, STAND_OUT_MAX_BEATS_REJECTED, standOutAt, standOutHistory, type StandOutItem, type StandOutKey, type StandOutState } from '@/data/standOut';

import { FIRST_DAY, SPREAD, USUAL, standOutDay, usualDays, type StandOutValues } from './support/standOutDays';

function items(state: StandOutState): readonly StandOutItem[] {
  if (state.kind !== 'compared') throw new Error(`expected a compared day, got ${state.kind}`);
  return state.items;
}

function compared(state: StandOutState): readonly StandOutKey[] {
  if (state.kind !== 'compared') throw new Error(`expected a compared day, got ${state.kind}`);
  return state.compared;
}

/** The judged day sits second to last, so it is complete. */
function judged(values: Partial<StandOutValues>, over: Partial<DayRecord> = {}, before: DayRecord[] = usualDays(30)): StandOutState {
  const day = addDays(before[before.length - 1]?.day ?? FIRST_DAY, 1);
  return standOutAt([...before, standOutDay(day, values, over), standOutDay(addDays(day, 1))], before.length);
}

function shifted(by: (k: number) => number): StandOutValues {
  const values = { ...USUAL };
  STAND_OUT_KEYS.forEach((key, k) => {
    values[key] = USUAL[key] + by(k) * SPREAD[key];
  });
  return values;
}

describe('what stood out on a day', () => {
  it('is nothing for an ordinary day, with every value compared', () => {
    const state = judged({});
    expect(items(state)).toEqual([]);
    expect(compared(state)).toEqual(STAND_OUT_KEYS);
  });

  it('gives the direction, the number of nights passed and the normal range', () => {
    const [item] = items(judged({ restingHr: 60 }));
    expect(item).toMatchObject({ key: 'restingHr', span: 'night', direction: 'above', value: 60, beyond: 30, of: 30 });
    expect(item?.usual.high).toBeCloseTo(52.03, 2);
  });

  it('judges against the same normal range the vital page shows', () => {
    const before = usualDays(30);
    const days = [...before, standOutDay(addDays(FIRST_DAY, 30), { hrv: 20 }), standOutDay(addDays(FIRST_DAY, 31))];
    expect(items(standOutAt(days, 30))[0]?.usual).toEqual(baselineAt(days, 30, 'hrv'));
  });

  it('leaves values inside twice their spread alone', () => {
    expect(items(judged(shifted(() => 2)))).toEqual([]);
  });

  it('orders by distance and keeps at most five', () => {
    const found = items(judged(shifted((k) => -4 - k / 4)));
    expect(found).toHaveLength(5);
    expect(found.map((f) => f.distance)).toEqual([...found.map((f) => f.distance)].sort((a, b) => b - a));
  });

  it('counts nights on the far side for a low value', () => {
    expect(items(judged({ asleepH: 4 }))[0]).toMatchObject({ key: 'asleepH', direction: 'below', beyond: 30, of: 30 });
  });
});

describe('the gate', () => {
  it('says how many nights the normal range still needs', () => {
    expect(judged({ restingHr: 90 }, {}, usualDays(1))).toEqual({ kind: 'needs-history', missing: MIN_BASELINE_NIGHTS - 1 });
    expect(judged({ restingHr: 90 }, {}, usualDays(3))).toEqual({ kind: 'needs-history', missing: 1 });
  });

  it('judges from the night the normal range appears, with a wider margin', () => {
    expect(items(judged({ restingHr: 60 }, {}, usualDays(4)))).toEqual([]);
    expect(items(judged({ restingHr: 80 }, {}, usualDays(4)))[0]?.key).toBe('restingHr');
  });

  it('names a day without values and a day with a wrong clock', () => {
    const empty = standOutDay(addDays(FIRST_DAY, 30));
    const gone = { value: null, reason: 'no-data', coverage: null, algo: 'x' };
    const without: DayRecord = { ...empty, restingHr: gone, hrv: gone, respiratoryRate: gone, skinTempC: gone, spo2: gone, load: gone, steps: null, sleep: { ...empty.sleep, asleepS: null, periods: [] } };
    expect(standOutAt([...usualDays(30), without, standOutDay(addDays(FIRST_DAY, 31))], 30)).toEqual({ kind: 'no-values', reason: 'none' });
    expect(judged({ restingHr: 90 }, { flags: ['clock-offset'] })).toEqual({ kind: 'no-values', reason: 'clock' });
    expect(standOutAt([], 0)).toEqual({ kind: 'no-values', reason: 'none' });
  });
});

describe('what is never a finding', () => {
  it('a value whose own quality gate failed', () => {
    const missing = { value: null, reason: 'low-coverage', coverage: 0.2, algo: 'hrv' };
    expect(compared(judged({}, { hrv: missing }))).not.toContain('hrv');
    const noisy = { value: STAND_OUT_MAX_BEATS_REJECTED + 0.05, reason: null, coverage: 1, algo: 'hrv' };
    expect(items(judged({ hrv: 200 }, { hrvBeatsRejected: noisy }))).toEqual([]);
    expect(compared(judged({ hrv: 200 }, { hrvBeatsRejected: noisy }))).not.toContain('hrv');
  });

  it('a night with too little signal or typed in by hand', () => {
    const day = standOutDay(FIRST_DAY);
    const thin = { ...day.sleep, asleepS: 3600, stages: { algo: 'stages', reason: 'low-coverage', coverage: 0.3, totals: null } };
    expect(compared(judged({}, { sleep: thin }))).not.toContain('asleepH');
    const typed = { ...day.sleep, asleepS: 3600, periods: day.sleep.periods.map((p) => ({ ...p, source: 'manual' as const })) };
    expect(compared(judged({}, { sleep: typed }))).not.toContain('asleepH');
  });

  it('a day with a gap: its totals are not judged and not compared with', () => {
    const state = judged({ steps: 100, load: 0 }, { flags: ['partial-day'] });
    expect(compared(state)).not.toContain('steps');
    expect(compared(state)).not.toContain('load');
    const gappy = usualDays(30).map((d, i) => (i % 2 === 0 ? { ...d, steps: 0, flags: ['partial-day'] } : d));
    const alternating = gappy.map((d, i) => (i % 4 === 1 ? { ...d, steps: 9000 } : d));
    expect(items(judged({ steps: 30_000 }, {}, alternating))[0]).toMatchObject({ key: 'steps', of: 15 });
  });

  it('a change of calculation', () => {
    const before = usualDays(30).map((d) => ({ ...d, restingHr: { ...d.restingHr, algo: 'rhr@1' } }));
    const changed = { value: 70, reason: null, coverage: 1, algo: 'rhr@2' };
    expect(compared(judged({}, { restingHr: changed }, before))).not.toContain('restingHr');
    const mixed = before.map((d, i) => (i >= 26 ? { ...d, restingHr: { ...d.restingHr, algo: 'rhr@2' } } : d));
    expect(compared(judged({}, { restingHr: { ...changed, value: 51 } }, mixed))).toContain('restingHr');
  });

  it('a change of the maximum heart rate behind Load', () => {
    const maxHr = (algo: string) => ({ value: 180, reason: null, coverage: 1, algo });
    const before = usualDays(30).map((d) => ({ ...d, loadMaxHr: maxHr('max@1') }));
    expect(compared(judged({ load: 20 }, { loadMaxHr: maxHr('max@2') }, before))).not.toContain('load');
  });

  it('a change of band', () => {
    expect(judged({ restingHr: 90 }, { deviceId: 2 })).toEqual({ kind: 'needs-history', missing: MIN_BASELINE_NIGHTS });
  });

  it('the return after a long gap', () => {
    const before = usualDays(30);
    const back = addDays(FIRST_DAY, 29 + STAND_OUT_LOOKBACK_DAYS + 1);
    const days = [...before, standOutDay(back, { restingHr: 90 }), standOutDay(addDays(back, 1))];
    expect(standOutAt(days, 30)).toEqual({ kind: 'needs-history', missing: MIN_BASELINE_NIGHTS });
  });

  it('the totals of the newest day, which is still running', () => {
    const days = [...usualDays(30), standOutDay(addDays(FIRST_DAY, 30), { steps: 100, load: 0 })];
    expect(items(standOutAt(days, 30))).toEqual([]);
    expect(compared(standOutAt(days, 30))).not.toContain('steps');
  });

  it('a night that had not ended at the last sync', () => {
    const day = standOutDay(addDays(FIRST_DAY, 30), { restingHr: 90, asleepH: 2 });
    const offset = Math.max(...day.sleep.periods.filter((p) => !p.nap).map((p) => p.offset));
    const running = { ...day, end: offset + 60 };
    expect(standOutAt([...usualDays(30), running], 30)).toEqual({ kind: 'no-values', reason: 'running' });
    expect(items(standOutAt([...usualDays(30), day], 30)).map((i) => i.key)).toContain('restingHr');
  });
});

describe('history', () => {
  it('lists earlier days with findings, newest first, and never the day itself', () => {
    const days = usualDays(60);
    days[40] = standOutDay(addDays(FIRST_DAY, 40), { restingHr: 70 });
    days[50] = standOutDay(addDays(FIRST_DAY, 50), { hrv: 10, respiratoryRate: 20 });
    expect(standOutHistory(days, addDays(FIRST_DAY, 59)).map((d) => d.day)).toEqual([addDays(FIRST_DAY, 50), addDays(FIRST_DAY, 40)]);
    expect(standOutHistory(days, addDays(FIRST_DAY, 50)).map((d) => d.day)).toEqual([addDays(FIRST_DAY, 40)]);
    expect(standOutHistory(days, addDays(FIRST_DAY, 59))[0]?.keys).toEqual(expect.arrayContaining(['hrv', 'respiratoryRate']));
  });
});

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
  carryOver: number;
  weekend: number;
  season: number;
}

/**
 * A stable person: the five night values share a common part, each value carries over from the day before, weekends
 * differ, the year drifts slowly, steps and HRV are skewed, values are rounded as stored and one in twenty is missing.
 */
function stableDays(seed: number, count: number, { carryOver, weekend, season }: Person): DayRecord[] {
  const next = random(seed);
  const normal = (): number => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const state = STAND_OUT_KEYS.map(() => normal());
  const round = (value: number, decimals: number): number => Number(value.toFixed(decimals));
  return Array.from({ length: count }, (_, d) => {
    const common = normal();
    const z = state.map((before, k) => {
      const fresh = k < 5 ? 0.5 * common + Math.sqrt(0.75) * normal() : normal();
      return carryOver * before + Math.sqrt(1 - carryOver ** 2) * fresh;
    });
    z.forEach((value, k) => {
      state[k] = value;
    });
    const at = (k: number): number => z[k] ?? 0;
    const restDay = d % 7 >= 5 ? weekend : 0;
    const drift = season * Math.sin((2 * Math.PI * d) / 365);
    const record = standOutDay(addDays(FIRST_DAY, d), {
      restingHr: round(52 + 2 * (at(0) + drift) + 0.5 * restDay, 0),
      hrv: round(60 * Math.exp(-0.12 * (at(1) + drift)), 1),
      respiratoryRate: round(14.5 + 0.5 * at(2), 1),
      skinTemp: round(33.5 + 0.3 * at(3), 2),
      spo2: round(Math.min(99, 96.5 + at(4)), 1),
      asleepH: 7.2 + 0.7 * at(5) + 0.6 * restDay,
      steps: 8000 * Math.exp(0.4 * at(6) - 0.2 * restDay),
      load: Math.min(21, Math.max(0, 9 + 3 * at(7) + (next() < 0.25 ? 4 : 0))),
    });
    const gone = { value: null, reason: 'low-coverage', coverage: null, algo: 'x' };
    return {
      ...record,
      ...(next() < 0.05 ? { restingHr: gone } : {}),
      ...(next() < 0.05 ? { hrv: gone } : {}),
      ...(next() < 0.05 ? { spo2: gone } : {}),
      ...(next() < 0.05 ? { steps: null } : {}),
    };
  });
}

function shareOfDays(people: number, count: number, from: number, person: Person): number {
  let days = 0;
  let found = 0;
  for (let seed = 1; seed <= people; seed++) {
    const records = stableDays(seed * 101, count, person);
    for (let i = from; i < count - 1; i++) {
      const state = standOutAt(records, i);
      if (state.kind !== 'compared') continue;
      days++;
      if (state.items.length > 0) found++;
    }
  }
  return found / days;
}

describe('false alarms of a stable person', () => {
  it.each<[string, Person]>([
    ['independent days', { carryOver: 0, weekend: 0, season: 0 }],
    ['days that carry over and weekends', { carryOver: 0.3, weekend: 1, season: 0 }],
    ['strong carry-over, weekends and a season', { carryOver: 0.6, weekend: 1, season: 1 }],
  ])('%s: at most one day in ten, from a full month of history', (_, person) => {
    const share = shareOfDays(12, 200, 40, person);
    expect(share).toBeLessThan(0.1);
    expect(share).toBeGreaterThan(0.01);
  });

  it.each<[string, Person]>([
    ['independent days', { carryOver: 0, weekend: 0, season: 0 }],
    ['strong carry-over and weekends', { carryOver: 0.6, weekend: 1, season: 0 }],
  ])('%s: at most one day in ten in the first two weeks', (_, person) => {
    expect(shareOfDays(150, 16, MIN_BASELINE_NIGHTS, person)).toBeLessThan(0.1);
  });

  it('still finds a real change in one value', () => {
    const records = stableDays(7, 120, { carryOver: 0.3, weekend: 1, season: 0 });
    records[100] = standOutDay(addDays(FIRST_DAY, 100), { restingHr: 64 });
    expect(items(standOutAt(records, 100)).map((i) => i.key)).toContain('restingHr');
  });
});

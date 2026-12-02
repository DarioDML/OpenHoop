import type { DayRecord } from '@openhoop/core';

import { MIN_BASELINE_NIGHTS, addDays, baselineAt } from '@/data/derived';
import {
  STAND_OUT_KEYS,
  STAND_OUT_LOOKBACK_DAYS,
  STAND_OUT_MIN_HRV_COVERAGE,
  nightStateAt,
  standOutAt,
  standOutHistory,
  standOutJudge,
  type NotComparedReason,
  type StandOutItem,
  type StandOutKey,
  type StandOutState,
} from '@/data/standOut';

import { FIRST_DAY, HOUR_S, SPREAD, USUAL, clock, standOutDay, usualDays, type Recording, type StandOutValues } from './support/standOutDays';

const NIGHT_KEYS: readonly StandOutKey[] = ['restingHr', 'hrv', 'respiratoryRate', 'skinTemp', 'spo2', 'asleepH'];
/** The first day is only there to have been recorded before the second night. */
const BEFORE = 31;
const DAY = addDays(FIRST_DAY, BEFORE);

/** The battery died at 03:00 and the band came back at 09:00. */
const CUT_AT_3: Partial<Recording> = {
  wake: 3,
  recorded: [
    [-1, 3],
    [9, 23],
  ],
};

type Compared = Extract<StandOutState, { kind: 'compared' }>;

function comparedState(state: StandOutState): Compared {
  if (state.kind !== 'compared') throw new Error(`expected a compared day, got ${state.kind}`);
  return state;
}

const items = (state: StandOutState): readonly StandOutItem[] => comparedState(state).items;
const compared = (state: StandOutState): readonly StandOutKey[] => comparedState(state).compared;

function whyNot(state: StandOutState, key: StandOutKey): NotComparedReason | null {
  return state.notCompared.find((n) => n.key === key)?.reason ?? null;
}

/** The judged day sits second to last, so it is over. */
function judged(values: Partial<StandOutValues>, over: Partial<DayRecord> = {}, before: DayRecord[] = usualDays(BEFORE), recording: Partial<Recording> = {}): StandOutState {
  const day = addDays(before[before.length - 1]?.day ?? FIRST_DAY, 1);
  return standOutAt([...before, standOutDay(day, values, over, recording), standOutDay(addDays(day, 1))], before.length);
}

function newest(values: Partial<StandOutValues>, recording: Partial<Recording>): StandOutState {
  return standOutAt([...usualDays(BEFORE), standOutDay(DAY, values, {}, recording)], BEFORE);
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
    expect(comparedState(state).values.map((v) => v.key)).toEqual(STAND_OUT_KEYS);
    expect(state.notCompared).toEqual([]);
  });

  it('gives the direction and the number of compared nights passed', () => {
    const [item] = items(judged({ restingHr: 60 }));
    expect(item).toMatchObject({ key: 'restingHr', span: 'night', direction: 'above', value: 60, beyond: 30, of: 30 });
  });

  it('leaves values inside twice their spread alone', () => {
    expect(items(judged(shifted(() => 2)))).toEqual([]);
  });

  it('keeps the furthest five, and the total of all of them', () => {
    const state = comparedState(judged(shifted((k) => -6 - k / 4)));
    expect(state.items).toHaveLength(5);
    expect(state.total).toBeGreaterThan(5);
    expect(state.items.map((f) => f.distance)).toEqual([...state.items.map((f) => f.distance)].sort((a, b) => b - a));
  });

  it('counts nights on the far side for a low value', () => {
    expect(items(judged({ asleepH: 3 }))[0]).toMatchObject({ key: 'asleepH', direction: 'below', beyond: 30, of: 30 });
  });

  it.each([56.4, 56.6, 57])('gives a resting heart rate of %f the same answer before and after the steps and Load of the day join', (restingHr) => {
    const before = usualDays(BEFORE);
    const asNewest = comparedState(standOutAt([...before, standOutDay(DAY, { restingHr }, {}, { end: 9 })], BEFORE));
    const later = comparedState(standOutAt([...before, standOutDay(DAY, { restingHr }), standOutDay(addDays(DAY, 1))], BEFORE));
    expect(asNewest.compared.length).toBeLessThan(later.compared.length);
    expect(asNewest.items.map((i) => i.key)).toEqual(later.items.map((i) => i.key));
  });

  it('finds a resting heart rate of 57 after 30 nights around 50', () => {
    expect(items(judged({ restingHr: 57 })).map((i) => i.key)).toEqual(['restingHr']);
  });

  it('does not take an ordinary busy day for a finding', () => {
    const busy = [4000, 5000, 6000, 7000, 8000, 10_000, 13_000, 18_000];
    const before = usualDays(32).map((d, i) => ({ ...d, steps: busy[i % busy.length] ?? 8000 }));
    expect(items(judged({ steps: 24_000 }, {}, before))).toEqual([]);
  });
});

describe('the range that is printed', () => {
  it('is the one of the app, also when some nights are not compared', () => {
    const before = usualDays(BEFORE).map((d, i) => (i % 3 === 0 ? standOutDay(d.day, { restingHr: 40 }, {}, CUT_AT_3) : d));
    const days = [...before, standOutDay(DAY, { restingHr: 62 }), standOutDay(addDays(DAY, 1))];
    const [item] = items(standOutAt(days, BEFORE));
    expect(item?.range).toEqual(baselineAt(days, BEFORE, 'restingHr'));
    expect(item?.of).toBe(20);
    expect(item?.range.count).toBe(30);
  });

  it('compares only with days of that range, never with older ones in their place', () => {
    const older = usualDays(30).map((d) => ({ ...d, restingHr: { ...d.restingHr, value: 90 } }));
    const recent = usualDays(30, addDays(FIRST_DAY, 30)).map((d, i) => (i % 2 === 0 ? { ...d, restingHr: { ...d.restingHr, algo: 'other' } } : d));
    const days = [...older, ...recent];
    const day = addDays(FIRST_DAY, 60);
    const algo = recent[1]?.restingHr.algo ?? '';
    const state = standOutAt([...days, standOutDay(day, {}, { restingHr: { value: 65, reason: null, coverage: 1, algo } }), standOutDay(addDays(day, 1))], 60);
    expect(items(state).find((i) => i.key === 'restingHr')).toMatchObject({ of: 15 });
  });
});

describe('the newest night', () => {
  it('is judged at the usual morning sync: up at 07:00, sync at 07:10', () => {
    const state = comparedState(newest({ restingHr: 60 }, { end: 7 + 10 / 60 }));
    expect(state.items.map((i) => i.key)).toEqual(['restingHr']);
    expect(state.compared).toEqual(NIGHT_KEYS);
    expect(state.mayStillRun).toBe(true);
  });

  it('is over for good after twenty minutes awake', () => {
    expect(nightStateAt([...usualDays(BEFORE), standOutDay(DAY, {}, {}, { end: 7 + 25 / 60 })], BEFORE)).toBe('whole');
    expect(comparedState(newest({}, { end: 7 + 25 / 60 })).mayStillRun).toBe(false);
  });

  it('waits while nothing shows that the night is over', () => {
    for (const end of [5, 7, 7 + 4 / 60]) {
      const state = newest({ restingHr: 90, asleepH: 2 }, { end, wake: Math.min(end, 7) });
      expect(state).toMatchObject({ kind: 'no-values', reason: 'running' });
      expect(whyNot(state, 'restingHr')).toBe('notOver');
      expect(whyNot(state, 'steps')).toBe('notOver');
    }
  });

  it('leaves out the totals of a day that is still running', () => {
    const state = newest({ steps: 100, load: 0 }, { end: 12 });
    expect(items(state)).toEqual([]);
    expect(compared(state)).toEqual(NIGHT_KEYS);
  });
});

describe('a night the band did not record', () => {
  it('is not judged when the battery died at 03:00', () => {
    const state = judged({ asleepH: 4, restingHr: 70 }, {}, usualDays(BEFORE), { wake: 3, recorded: [[-1, 3]] });
    expect(items(state)).toEqual([]);
    for (const key of NIGHT_KEYS) expect(whyNot(state, key)).toBe('gap');
  });

  it('is not judged either when the band came back hours later', () => {
    expect(whyNot(judged({ asleepH: 4 }, {}, usualDays(BEFORE), CUT_AT_3), 'asleepH')).toBe('gap');
  });

  it('is not judged with a long silence inside it, and is with a short one', () => {
    const silent = (minutes: number): StandOutState =>
      judged({ asleepH: 3 }, {}, usualDays(BEFORE), {
        recorded: [
          [-1, 2],
          [2 + minutes / 60, 23],
        ],
      });
    expect(whyNot(silent(60), 'asleepH')).toBe('gap');
    expect(items(silent(15)).map((i) => i.key)).toEqual(['asleepH']);
  });

  it('is not judged when the band was put on in the middle of it', () => {
    const before = usualDays(BEFORE);
    before[BEFORE - 1] = standOutDay(addDays(FIRST_DAY, BEFORE - 1), {}, {}, { recorded: [[-1, 20]] });
    expect(whyNot(judged({ asleepH: 3 }, {}, before), 'asleepH')).toBe('gap');
  });

  it('is not compared with', () => {
    const before = usualDays(BEFORE).map((d, i) => (i > 20 ? standOutDay(d.day, { asleepH: 4 }, {}, CUT_AT_3) : d));
    const state = judged({ asleepH: 3 }, {}, before);
    expect(items(state)[0]).toMatchObject({ key: 'asleepH', of: 20 });
  });

  it('says so when nothing of the day can be compared', () => {
    const state = standOutAt([...usualDays(BEFORE), standOutDay(DAY, {}, { flags: ['partial-day'] }, CUT_AT_3), standOutDay(addDays(DAY, 1))], BEFORE);
    expect(state).toMatchObject({ kind: 'no-values', reason: 'gap' });
  });

  it('is cut without any record of the minutes', () => {
    const day = standOutDay(DAY);
    const bare: DayRecord = { ...day, sleep: { ...day.sleep, stateRuns: undefined } };
    expect(nightStateAt([...usualDays(BEFORE), bare, standOutDay(addDays(DAY, 1))], BEFORE)).toBe('cut');
    expect(nightStateAt([...usualDays(BEFORE), day, standOutDay(addDays(DAY, 1))], BEFORE)).toBe('whole');
  });
});

describe('the gate', () => {
  it('says how many nights the normal range still needs', () => {
    expect(judged({ restingHr: 90 }, {}, usualDays(2))).toMatchObject({ kind: 'needs-history', missing: 2 });
    const state = judged({ restingHr: 90 }, {}, usualDays(4));
    expect(compared(state)).toEqual(['steps', 'load']);
    expect(state.notCompared.find((n) => n.key === 'restingHr')).toEqual({ key: 'restingHr', reason: 'history', missing: 1, soFar: null });
  });

  it('judges from the night the normal range appears, with a wider margin', () => {
    const early = usualDays(MIN_BASELINE_NIGHTS + 1);
    expect(items(judged({ restingHr: 60 }, {}, early))).toEqual([]);
    expect(items(judged({ restingHr: 90 }, {}, early))[0]?.key).toBe('restingHr');
  });

  it('lists a value that still needs nights, with how many', () => {
    const before = usualDays(BEFORE).map((d, i) => (i < BEFORE - 2 ? { ...d, spo2: { value: null, reason: 'no-data', coverage: null, algo: d.spo2.algo } } : d));
    expect(judged({}, {}, before).notCompared).toEqual([{ key: 'spo2', reason: 'history', missing: 2, soFar: null }]);
  });

  it('names a day without values and a day with a wrong clock', () => {
    const empty = standOutDay(DAY);
    const gone = { value: null, reason: 'no-data', coverage: null, algo: 'x' };
    const without: DayRecord = { ...empty, restingHr: gone, hrv: gone, respiratoryRate: gone, skinTempC: gone, spo2: gone, load: gone, steps: null, sleep: { ...empty.sleep, asleepS: null, periods: [] } };
    expect(standOutAt([...usualDays(BEFORE), without, standOutDay(addDays(DAY, 1))], BEFORE)).toMatchObject({ kind: 'no-values', reason: 'none' });
    expect(judged({ restingHr: 90 }, { flags: ['clock-offset'] })).toMatchObject({ kind: 'no-values', reason: 'clock' });
    expect(standOutAt([], 0)).toEqual({ kind: 'no-values', reason: 'none', notCompared: [] });
  });
});

describe('what is never a finding', () => {
  it('a value the calculation held back', () => {
    const state = judged({}, { hrv: { value: null, reason: 'low-coverage', coverage: 0.2, algo: 'hrv' } });
    expect(whyNot(state, 'hrv')).toBe('none');
  });

  it('HRV that rests on less than half of the night, whatever share of beats was set aside', () => {
    const base = standOutDay(DAY).hrv;
    const thin = judged({}, { hrv: { ...base, value: 200, coverage: STAND_OUT_MIN_HRV_COVERAGE - 0.01 } });
    expect(whyNot(thin, 'hrv')).toBe('signal');
    const manySetAside = { value: 0.4, reason: null, coverage: 0.9, algo: base.algo };
    expect(compared(judged({}, { hrv: { ...base, coverage: 0.9 }, hrvBeatsRejected: manySetAside }))).toContain('hrv');
  });

  it('a night with too little signal or typed in by hand', () => {
    const day = standOutDay(DAY);
    const thin = { ...day.sleep, asleepS: HOUR_S, stages: { algo: 'stages', reason: 'low-coverage', coverage: 0.3, totals: null } };
    expect(whyNot(judged({}, { sleep: thin }), 'asleepH')).toBe('signal');
    const typed = { ...day.sleep, asleepS: HOUR_S, periods: day.sleep.periods.map((p) => ({ ...p, source: 'manual' as const })) };
    expect(whyNot(judged({}, { sleep: typed }), 'asleepH')).toBe('typed');
  });

  it('a day with a gap: its totals are not judged and not compared with', () => {
    const state = judged({ steps: 100, load: 0 }, { flags: ['partial-day'] });
    expect(whyNot(state, 'steps')).toBe('gap');
    expect(whyNot(state, 'load')).toBe('gap');
    const gappy = usualDays(BEFORE).map((d, i) => (i % 2 === 0 ? { ...d, steps: 0, flags: ['partial-day'] } : i % 4 === 1 ? { ...d, steps: 9000 } : d));
    expect(items(judged({ steps: 60_000 }, {}, gappy))[0]).toMatchObject({ key: 'steps', of: 15 });
  });

  it('a change of calculation', () => {
    const before = usualDays(BEFORE).map((d) => ({ ...d, restingHr: { ...d.restingHr, algo: 'rhr@1' } }));
    const changed = { value: 70, reason: null, coverage: 1, algo: 'rhr@2' };
    expect(whyNot(judged({}, { restingHr: changed }, before), 'restingHr')).toBe('history');
    const mixed = before.map((d, i) => (i >= 27 ? { ...d, restingHr: { ...d.restingHr, algo: 'rhr@2' } } : d));
    expect(compared(judged({}, { restingHr: { ...changed, value: 51 } }, mixed))).toContain('restingHr');
  });

  it('a change of the maximum heart rate behind Load', () => {
    const maxHr = (algo: string) => ({ value: 180, reason: null, coverage: 1, algo });
    const before = usualDays(BEFORE).map((d) => ({ ...d, loadMaxHr: maxHr('max@1') }));
    expect(whyNot(judged({ load: 20 }, { loadMaxHr: maxHr('max@2') }, before), 'load')).toBe('history');
  });

  it('a change of band', () => {
    expect(judged({ restingHr: 90 }, { deviceId: 2 })).toMatchObject({ kind: 'needs-history', missing: MIN_BASELINE_NIGHTS });
  });

  it('the return after a long gap', () => {
    const back = addDays(FIRST_DAY, 29 + STAND_OUT_LOOKBACK_DAYS + 2);
    const days = [...usualDays(30), standOutDay(addDays(back, -1)), standOutDay(back, { restingHr: 90 }), standOutDay(addDays(back, 1))];
    expect(standOutAt(days, 31)).toMatchObject({ kind: 'needs-history' });
  });
});

describe('quiet days', () => {
  it('counts the judged days up to this one that had nothing', () => {
    const days = usualDays(BEFORE + 2);
    days[BEFORE - 3] = standOutDay(addDays(FIRST_DAY, BEFORE - 3), { restingHr: 70 });
    expect(standOutJudge(days).quiet(BEFORE, 10)).toEqual({ quiet: 9, judged: 10 });
    expect(standOutJudge(days).quiet(0)).toEqual({ quiet: 0, judged: 0 });
  });
});

describe('the newest day', () => {
  it('keeps what its steps and Load are so far', () => {
    const day = standOutDay(DAY, { steps: 4321 }, { load: { value: null, reason: null, coverage: null, algo: 'load' }, loadSoFar: 6.3 }, { end: 12 });
    const state = standOutAt([...usualDays(BEFORE), day], BEFORE);
    expect(state.notCompared).toEqual([
      { key: 'steps', reason: 'notOver', missing: 0, soFar: 4321 },
      { key: 'load', reason: 'notOver', missing: 0, soFar: 6.3 },
    ]);
  });
});

describe('history', () => {
  it('lists earlier days with findings, newest first, and never the day itself', () => {
    const days = usualDays(60);
    days[40] = standOutDay(addDays(FIRST_DAY, 40), { restingHr: 70 });
    days[50] = standOutDay(addDays(FIRST_DAY, 50), { hrv: 10, respiratoryRate: 20 });
    expect(standOutHistory(days, addDays(FIRST_DAY, 59)).map((d) => d.day)).toEqual([addDays(FIRST_DAY, 50), addDays(FIRST_DAY, 40)]);
    expect(standOutHistory(days, addDays(FIRST_DAY, 50)).map((d) => d.day)).toEqual([addDays(FIRST_DAY, 40)]);
    expect(standOutHistory(days, addDays(FIRST_DAY, 59))[0]).toMatchObject({ found: expect.arrayContaining([{ key: 'hrv', direction: 'below' }, { key: 'respiratoryRate', direction: 'above' }]), total: 2 });
  });
});

it('the synthetic days look like recorded ones', () => {
  const day = standOutDay(DAY);
  expect(day.sleep.stateRuns).toEqual([
    [clock(DAY, -1), clock(DAY, 7), 1],
    [clock(DAY, 7), clock(DAY, 23), 0],
  ]);
  expect(day.end).toBe(clock(addDays(DAY, 1), -1));
});

import { describe, expect, it } from 'vitest';
import {
  ALGO,
  OFF_NIGHT_BASELINE_NIGHTS,
  OFF_NIGHT_MIN_NIGHTS,
  OFF_NIGHT_MIN_SD,
  OFF_NIGHT_MIN_SIGNALS,
  OFF_NIGHT_QUIET_NIGHTS,
  OFF_NIGHT_Z,
  offNight,
} from '../src';
import type { OffNightHistory, OffNightResult, OffNightValues, Outcome } from '../src';

function usualNight(i: number, flagged = false): OffNightHistory {
  const high = i % 2 === 1;
  return { restingHr: high ? 52 : 50, respiratory: high ? 15 : 14, skinTempC: high ? 33.2 : 33.0, hrvMs: high ? 66 : 60, flagged };
}

const usual = (count = 28): OffNightHistory[] => Array.from({ length: count }, (_, i) => usualNight(i));
const ordinary: OffNightValues = { restingHr: 51, respiratory: 14.5, skinTempC: 33.1, hrvMs: 63 };
const raised: OffNightValues = { restingHr: 55, respiratory: 16.2, skinTempC: 33.2, hrvMs: 58 };

function value(r: Outcome<OffNightResult>): OffNightResult {
  if (!r.ok) throw new Error(`expected a value, got ${r.reason}`);
  return r.value;
}

describe('unusual night', () => {
  it('uses the constants of the plan', () => {
    expect(OFF_NIGHT_BASELINE_NIGHTS).toBe(28);
    expect(OFF_NIGHT_MIN_NIGHTS).toBe(14);
    expect(OFF_NIGHT_Z).toBe(2);
    expect(OFF_NIGHT_MIN_SIGNALS).toBe(2);
    expect(OFF_NIGHT_QUIET_NIGHTS).toBe(7);
    expect(OFF_NIGHT_MIN_SD).toEqual({ restingHr: 1, respiratory: 0.3, skinTemp: 0.1, lnRmssd: 0.05 });
  });

  it('two signals beyond 2 robust SD raise the flag', () => {
    const r = offNight(raised, usual());
    expect(r.algo).toBe(ALGO.offNight);
    const v = value(r);
    expect(v.flagged).toBe(true);
    expect(v.level).toBe('first');
    expect(v.signals.map((s) => s.signal)).toEqual(['restingHr', 'respiratory']);
    expect(v.signals[0]?.z).toBeCloseTo(2.698, 3);
    expect(v.signals[1]?.z).toBeCloseTo(2.293, 3);
  });

  it('an ordinary night is not flagged', () => {
    expect(value(offNight(ordinary, usual()))).toMatchObject({ flagged: false, level: 'none', run: 0, signals: [] });
  });

  it('one signal is not enough', () => {
    const v = value(offNight({ ...raised, respiratory: 14.5 }, usual()));
    expect(v.flagged).toBe(false);
    expect(v.level).toBe('none');
    expect(v.signals.map((s) => s.signal)).toEqual(['restingHr']);
  });

  it('a better-than-usual night is never unusual', () => {
    const v = value(offNight({ ...ordinary, restingHr: 47, hrvMs: 90 }, usual()));
    expect(v.flagged).toBe(false);
    expect(v.signals).toEqual([]);
  });

  it('a falling HRV counts with a negative z', () => {
    const v = value(offNight({ ...ordinary, restingHr: 55, hrvMs: 50 }, usual()));
    expect(v.flagged).toBe(true);
    expect(v.signals.map((s) => s.signal)).toEqual(['restingHr', 'lnRmssd']);
    expect(v.signals[1]?.z).toBeCloseTo((Math.log(50) - (Math.log(60) + Math.log(66)) / 2) / (1.4826 * ((Math.log(66) - Math.log(60)) / 2)), 6);
  });

  it('the spread has a floor', () => {
    const flat = Array.from({ length: 28 }, (_, i) => ({ ...usualNight(i), restingHr: 50 }));
    const v = value(offNight({ ...ordinary, restingHr: 53 }, flat));
    expect(v.signals).toEqual([{ signal: 'restingHr', z: 3 }]);
  });

  it('the next flagged night is a repeat', () => {
    const history = [...usual(), { ...raised, flagged: true }];
    expect(value(offNight(raised, history)).level).toBe('repeat');
  });

  it('counts how many unusual nights in a row end tonight', () => {
    expect(value(offNight(raised, usual())).run).toBe(1);
    expect(value(offNight(raised, [...usual(), { ...raised, flagged: true }])).run).toBe(2);
    expect(value(offNight(raised, [...usual(), { ...raised, flagged: true }, { ...raised, flagged: true }])).run).toBe(3);
    expect(value(offNight(ordinary, [...usual(), { ...raised, flagged: true }])).run).toBe(0);
  });

  it('a new flag within 7 nights of the last episode is quiet', () => {
    const episode = [...usual(), { ...raised, flagged: true }, ...usual(6)];
    expect(value(offNight(raised, episode)).level).toBe('quiet');
    const later = [...usual(), { ...raised, flagged: true }, ...usual(7)];
    expect(value(offNight(raised, later)).level).toBe('first');
  });

  it('flagged nights stay out of the baseline', () => {
    const history = Array.from({ length: 28 }, (_, i) =>
      i % 2 === 0 ? { restingHr: 62, respiratory: 18, skinTempC: 33.8, hrvMs: 40, flagged: true } : usualNight(Math.floor(i / 2)),
    );
    const v = value(offNight(raised, history));
    expect(v.flagged).toBe(true);
    expect(v.signals[0]?.z).toBeCloseTo(2.698, 3);
  });

  it('only the last 28 nights form the baseline', () => {
    const old = Array.from({ length: 30 }, () => ({ restingHr: 60, respiratory: 18, skinTempC: 34, hrvMs: 40, flagged: false }));
    expect(value(offNight(raised, [...old, ...usual()])).signals[0]?.z).toBeCloseTo(2.698, 3);
  });

  it('two missing signals leave a flag that needs both others', () => {
    const partial = { ...raised, skinTempC: null, hrvMs: null };
    expect(value(offNight(partial, usual())).flagged).toBe(true);
    expect(value(offNight({ ...partial, respiratory: 14.5 }, usual())).flagged).toBe(false);
  });

  it('a single signal tonight is missing-signal', () => {
    expect(offNight({ restingHr: 60, respiratory: null, skinTempC: null, hrvMs: null }, usual())).toEqual({
      ok: false,
      reason: 'missing-signal',
      algo: ALGO.offNight,
    });
  });

  it('starts after 28 nights', () => {
    expect(offNight(raised, usual(27))).toMatchObject({ ok: false, reason: 'needs-history' });
    expect(offNight({ ...raised, respiratory: null, skinTempC: null, hrvMs: null }, usual(27))).toMatchObject({ ok: false, reason: 'needs-history' });
    expect(value(offNight(raised, usual(28))).flagged).toBe(true);
  });

  it('needs 14 values per signal', () => {
    const sparse = usual().map((n, i) => (i < 15 ? { ...n, respiratory: null, skinTempC: null, hrvMs: null } : n));
    expect(offNight(raised, sparse)).toMatchObject({ ok: false, reason: 'needs-history' });
    const enough = usual().map((n, i) => (i < 14 ? { ...n, respiratory: null, skinTempC: null, hrvMs: null } : n));
    expect(value(offNight(raised, enough)).flagged).toBe(true);
  });

  it('reports every signal with its usual centre and spread', () => {
    const v = value(offNight({ ...raised, skinTempC: null }, usual()));
    expect(v.checks.map((c) => c.signal)).toEqual(['restingHr', 'respiratory', 'skinTemp', 'lnRmssd']);
    const [rhr, resp, temp, hrv] = v.checks;
    expect(rhr).toMatchObject({ value: 55, centre: 51 });
    expect(rhr?.spread).toBeCloseTo(1.4826, 6);
    expect(rhr?.z).toBeCloseTo(2.698, 3);
    expect(resp?.spread).toBeCloseTo(0.7413, 6);
    expect(temp).toMatchObject({ value: null, z: null });
    expect(temp?.centre).toBeCloseTo(33.1, 9);
    expect(temp?.spread).toBeCloseTo(0.14826, 6);
    expect(hrv?.value).toBeCloseTo(Math.log(58), 9);
    expect(hrv?.centre).toBeCloseTo((Math.log(60) + Math.log(66)) / 2, 9);
  });

  it('a signal without enough history has no centre', () => {
    const sparse = usual().map((n, i) => (i < 15 ? { ...n, skinTempC: null } : n));
    const temp = value(offNight(raised, sparse)).checks[2];
    expect(temp).toEqual({ signal: 'skinTemp', value: 33.2, centre: null, spread: null, z: null });
  });

  it('a month of flagged nights reports needs-history', () => {
    const run = Array.from({ length: 28 }, () => ({ ...raised, flagged: true }));
    expect(offNight(raised, [...usual(), ...run])).toMatchObject({ ok: false, reason: 'needs-history' });
  });
});

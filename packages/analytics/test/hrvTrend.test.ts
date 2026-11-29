import { describe, expect, it } from 'vitest';
import {
  ALGO,
  HRV_TREND_BAND_SD,
  HRV_TREND_LOOKBACK,
  HRV_TREND_MIN_NIGHTS,
  HRV_TREND_REFERENCE,
  HRV_TREND_WINDOW,
  hrvTrend,
  hrvTrendBand,
  hrvTrendInputs,
} from '../src';
import type { HrvTrend, HrvTrendNight, Outcome } from '../src';

const at = (hrvMs: number | null, flagged = false): HrvTrendNight => ({ hrvMs, flagged });
const reference = (count = 28): HrvTrendNight[] => Array.from({ length: count }, (_, i) => at(i % 2 === 0 ? 60 : 66));
const week = (hrvMs: number | null, count = 7): HrvTrendNight[] => Array.from({ length: count }, () => at(hrvMs));

function value(r: Outcome<HrvTrend>): HrvTrend {
  if (!r.ok) throw new Error(`expected a value, got ${r.reason}`);
  return r.value;
}

describe('7-day HRV trend', () => {
  it('uses the constants of the plan', () => {
    expect([HRV_TREND_WINDOW, HRV_TREND_MIN_NIGHTS, HRV_TREND_REFERENCE, HRV_TREND_LOOKBACK, HRV_TREND_BAND_SD]).toEqual([7, 3, 28, 56, 0.5]);
  });

  it('seven nights at 58 ms read below', () => {
    const r = hrvTrend([...reference(), ...week(58)]);
    expect(r.algo).toBe(ALGO.hrvTrend);
    const v = value(r);
    expect(v.meanLn).toBeCloseTo(4.0604, 4);
    expect(v.low).toBeCloseTo(4.1177, 4);
    expect(v.high).toBeCloseTo(4.1663, 4);
    expect(v.status).toBe('below');
    expect(v.nights).toBe(7);
  });

  it('seven nights at 70 ms read above', () => {
    const v = value(hrvTrend([...reference(), ...week(70)]));
    expect(v.meanLn).toBeCloseTo(4.2485, 4);
    expect(v.status).toBe('above');
  });

  it('three valid nights at 63 ms read within', () => {
    const v = value(hrvTrend([...reference(), at(63), at(null), at(63), at(null), at(null), at(63), at(null)]));
    expect(v.meanLn).toBeCloseTo(4.1431, 4);
    expect(v.status).toBe('within');
    expect(v.nights).toBe(3);
  });

  it('two valid nights are not enough', () => {
    expect(hrvTrend([...reference(), at(63), ...week(null, 5), at(63)])).toEqual({ ok: false, reason: 'low-coverage', algo: ALGO.hrvTrend });
  });

  it('the reference needs 28 nights', () => {
    expect(hrvTrend([...reference(27), ...week(58)])).toEqual({ ok: false, reason: 'needs-history', algo: ALGO.hrvTrend });
    expect(value(hrvTrend([...reference(28), ...week(58)])).status).toBe('below');
  });

  it('a short history reports needs-history before low coverage', () => {
    expect(hrvTrend(week(58, 2))).toMatchObject({ ok: false, reason: 'needs-history' });
  });

  it('flagged nights stay out of the reference', () => {
    const run = Array.from({ length: 10 }, () => at(40, true));
    const v = value(hrvTrend([...reference(), ...run, ...week(63)]));
    expect(v.low).toBeCloseTo(4.1177, 4);
    expect(v.status).toBe('within');
  });

  it('reaches back past missing nights for 28 values', () => {
    const gappy = reference().flatMap((n) => [n, at(null)]);
    expect(value(hrvTrend([...gappy, ...week(58)])).low).toBeCloseTo(4.1177, 4);
  });

  it('looks back at most 56 nights before the week', () => {
    const sparse = [...reference(2), ...Array.from({ length: 30 }, () => at(null)), ...reference(26)];
    expect(sparse).toHaveLength(58);
    expect(hrvTrend([...sparse, ...week(58)])).toMatchObject({ ok: false, reason: 'needs-history' });
  });

  it('exposes the week and the reference values it uses', () => {
    const inputs = hrvTrendInputs([...reference(10), at(null), at(70, true), ...week(58, 6), at(null)]);
    expect(inputs.week).toHaveLength(6);
    expect(inputs.week[0]).toBeCloseTo(Math.log(58), 9);
    expect(inputs.reference).toHaveLength(10);
  });

  it('flagged nights in the week still count toward the week', () => {
    const v = value(hrvTrend([...reference(), ...week(58, 6), at(40, true)]));
    expect(v.nights).toBe(7);
    expect(v.meanLn).toBeCloseTo((6 * Math.log(58) + Math.log(40)) / 7, 6);
  });

  it('only the 28 nights before the week form the reference', () => {
    const v = value(hrvTrend([...week(30, 20), ...reference(), ...week(63)]));
    expect(v.low).toBeCloseTo(4.1177, 4);
  });

  it("tonight's missing HRV does not hide the trend", () => {
    const v = value(hrvTrend([...reference(), ...week(58, 6), at(null)]));
    expect(v.nights).toBe(6);
    expect(v.status).toBe('below');
  });

  it('hrvTrendBand gives the normal band from 28 reference values', () => {
    const { reference: values } = hrvTrendInputs([...reference(), ...week(null)]);
    const band = hrvTrendBand(values);
    expect(band?.low).toBeCloseTo(4.1177, 4);
    expect(band?.high).toBeCloseTo(4.1663, 4);
    expect(hrvTrendBand(values.slice(1))).toBeNull();
  });
});

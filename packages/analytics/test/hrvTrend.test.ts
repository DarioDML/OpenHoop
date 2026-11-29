import { describe, expect, it } from 'vitest';
import {
  ALGO,
  HRV_TREND_BAND_SD,
  HRV_TREND_MIN_NIGHTS,
  HRV_TREND_MIN_REFERENCE,
  HRV_TREND_REFERENCE,
  HRV_TREND_WINDOW,
  hrvTrend,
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
    expect([HRV_TREND_WINDOW, HRV_TREND_MIN_NIGHTS, HRV_TREND_REFERENCE, HRV_TREND_MIN_REFERENCE, HRV_TREND_BAND_SD]).toEqual([7, 3, 28, 14, 0.5]);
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

  it('the reference needs 14 nights', () => {
    expect(hrvTrend([...reference(13), ...week(58)])).toEqual({ ok: false, reason: 'needs-history', algo: ALGO.hrvTrend });
    expect(value(hrvTrend([...reference(14), ...week(58)])).status).toBe('below');
  });

  it('a short history reports needs-history before low coverage', () => {
    expect(hrvTrend(week(58, 2))).toMatchObject({ ok: false, reason: 'needs-history' });
  });

  it('flagged nights stay out of the reference', () => {
    const mixed = Array.from({ length: 28 }, (_, i) => (i % 2 === 0 ? at(40, true) : at(Math.floor(i / 2) % 2 === 0 ? 60 : 66)));
    const v = value(hrvTrend([...mixed, ...week(63)]));
    const sd = ((Math.log(66) - Math.log(60)) / 2) * Math.sqrt(14 / 13);
    expect(v.low).toBeCloseTo((Math.log(60) + Math.log(66)) / 2 - 0.5 * sd, 6);
    expect(v.status).toBe('within');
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
});

import { describe, expect, it } from 'vitest';
import {
  OBSERVED_MAX_ABOVE_FORMULA_BPM,
  OBSERVED_MAX_LIMIT_BPM,
  OBSERVED_MAX_MIN_VALID,
  OBSERVED_MAX_WINDOW_S,
  plausibleObservedMax,
  sustainedPeakHr,
} from '../src';

const fill = (seconds: number, hr: number | null): (number | null)[] => Array.from({ length: seconds }, () => hr);

describe('sustained peak heart rate', () => {
  it('uses a 60-s window with 57 valid seconds, a 230 bpm limit and the formula plus 32', () => {
    expect([OBSERVED_MAX_WINDOW_S, OBSERVED_MAX_MIN_VALID, OBSERVED_MAX_LIMIT_BPM, OBSERVED_MAX_ABOVE_FORMULA_BPM]).toEqual([60, 57, 230, 32]);
  });

  it('finds 60 s at 180 inside 10 minutes at 150', () => {
    expect(sustainedPeakHr([...fill(270, 150), ...fill(60, 180), ...fill(270, 150)])).toBeCloseTo(180, 9);
  });

  it('a 5-s spike to 210 only lifts the minute to 155', () => {
    expect(sustainedPeakHr([...fill(300, 150), ...fill(5, 210), ...fill(295, 150)])).toBeCloseTo(155, 9);
  });

  it('a window with 56 valid seconds is ignored', () => {
    const gappy = [...fill(10, null), ...fill(56, 200), ...fill(10, null)];
    expect(sustainedPeakHr(gappy)).toBeNull();
    const enough = [...fill(10, null), ...fill(57, 200), ...fill(10, null)];
    expect(sustainedPeakHr(enough)).toBeCloseTo(200, 9);
    expect(sustainedPeakHr(fill(59, 170))).toBeNull();
  });
});

describe('plausible observed maximum', () => {
  it('rejects a peak above the age formula plus 32', () => {
    expect(plausibleObservedMax(205, 40)).toBe(true);
    expect(plausibleObservedMax(212, 40)).toBe(true);
    expect(plausibleObservedMax(215, 40)).toBe(false);
  });

  it('keeps the 230 bpm limit without an age', () => {
    expect(plausibleObservedMax(225, null)).toBe(true);
    expect(plausibleObservedMax(230, null)).toBe(true);
    expect(plausibleObservedMax(231, null)).toBe(false);
    expect(plausibleObservedMax(Number.NaN, null)).toBe(false);
  });
});

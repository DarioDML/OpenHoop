import { describe, expect, it } from 'vitest';
import {
  PLAUSIBLE_HR_MAX_BPM,
  PLAUSIBLE_HR_MIN_BPM,
  PLAUSIBLE_SLEEP_MAX_S,
  PLAUSIBLE_SPAN_MAX_S,
  heartRateProblem,
  sleepProblem,
  spanProblem,
} from '../src';

const HOUR_S = 3_600;
const START = 1_000_000;

describe('plausibility limits', () => {
  it('uses 24 h for activities, 20 h for sleep and 25 to 230 bpm for heart rate', () => {
    expect([PLAUSIBLE_SPAN_MAX_S, PLAUSIBLE_SLEEP_MAX_S, PLAUSIBLE_HR_MIN_BPM, PLAUSIBLE_HR_MAX_BPM]).toEqual([24 * HOUR_S, 20 * HOUR_S, 25, 230]);
  });
});

describe('activity and workout span', () => {
  it('keeps exactly 24 h and sets aside 24 h + 1 s', () => {
    expect(spanProblem(START, START + 24 * HOUR_S)).toBeNull();
    expect(spanProblem(START, START + 24 * HOUR_S + 1)).toBe('too-long');
  });

  it('sets aside an end that is not after the start', () => {
    expect(spanProblem(START, START + 1)).toBeNull();
    expect(spanProblem(START, START)).toBe('end-not-after-start');
    expect(spanProblem(START, START - 60)).toBe('end-not-after-start');
    expect(spanProblem(START, Number.NaN)).toBe('end-not-after-start');
  });
});

describe('sleep period span', () => {
  it('keeps exactly 20 h and sets aside 20 h + 1 s', () => {
    expect(sleepProblem(START, START + 20 * HOUR_S)).toBeNull();
    expect(sleepProblem(START, START + 20 * HOUR_S + 1)).toBe('too-long');
  });

  it('sets aside an end before the start', () => {
    expect(sleepProblem(START, START - 60)).toBe('end-not-after-start');
    expect(sleepProblem(Number.NaN, START)).toBe('end-not-after-start');
  });
});

describe('heart-rate summary value', () => {
  it('keeps 25 and 230 bpm', () => {
    expect(heartRateProblem(25)).toBeNull();
    expect(heartRateProblem(230)).toBeNull();
  });

  it('sets aside 24 and 231 bpm', () => {
    expect(heartRateProblem(24)).toBe('heart-rate-out-of-range');
    expect(heartRateProblem(231)).toBe('heart-rate-out-of-range');
  });

  it('leaves a missing value alone and sets aside one that is not a number', () => {
    expect(heartRateProblem(null)).toBeNull();
    expect(heartRateProblem(Number.NaN)).toBe('heart-rate-out-of-range');
  });
});

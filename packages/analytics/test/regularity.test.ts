import { describe, expect, it } from 'vitest';
import {
  ALGO,
  SRI_MAX_PAIRS,
  SRI_MIN_PAIRS,
  SRI_MIN_SAMPLES_PER_MINUTE,
  SRI_WINDOW_DAYS,
  regularityPairs,
  sleepRegularity,
  sleepRegularityDaysNeeded,
  sleepStateRuns,
} from '../src';
import type { SleepStateRun } from '../src';
import { lcg, sample } from './helpers';

const DAY = 86_400;
const HOUR = 3_600;
const MIDNIGHT = 1_764_028_800;
const WINDOW_END = MIDNIGHT + 7 * DAY + 12 * HOUR;

type State = 0 | 1 | null;

function runsFrom(start: number, end: number, stateAt: (t: number) => State): SleepStateRun[] {
  const runs: [number, number, 0 | 1][] = [];
  for (let t = start; t < end; t += 60) {
    const s = stateAt(t);
    if (s === null) continue;
    const last = runs[runs.length - 1];
    if (last !== undefined && last[1] === t && last[2] === s) last[1] = t + 60;
    else runs.push([t, t + 60, s]);
  }
  return runs;
}

function nightly(onsetH: (night: number) => number, lengthH = 8): (t: number) => 0 | 1 {
  return (t) => {
    for (let n = -2; n <= 9; n++) {
      const onset = MIDNIGHT + n * DAY + onsetH(n) * HOUR;
      if (t >= onset && t < onset + lengthH * HOUR) return 1;
    }
    return 0;
  };
}

const regular = nightly(() => 23);

function blockOf(t: number): number {
  return Math.floor((t - (WINDOW_END - 7 * DAY)) / DAY);
}

function week(stateAt: (t: number) => State, from = WINDOW_END - 7 * DAY): SleepStateRun[] {
  return runsFrom(from, WINDOW_END, stateAt);
}

describe('sleep regularity index', () => {
  it('uses a 7-day window and needs 5 days of 24-hour pairs', () => {
    expect(SRI_WINDOW_DAYS).toBe(7);
    expect(SRI_MIN_PAIRS).toBe(7_200);
    expect(SRI_MAX_PAIRS).toBe(10_080);
    expect(SRI_MIN_SAMPLES_PER_MINUTE).toBe(30);
  });

  it('identical days score 100', () => {
    const outcome = sleepRegularity(week(regular), WINDOW_END);
    expect(outcome).toMatchObject({ ok: true, algo: ALGO.sleepRegularity });
    expect(outcome.ok && outcome.value).toBeCloseTo(100, 6);
    expect(outcome.ok && outcome.coverage).toBeCloseTo(8_640 / 10_080, 6);
  });

  it('one day shifted by two hours scores 88.89', () => {
    const outcome = sleepRegularity(week(nightly((n) => (n === 3 ? 25 : 23))), WINDOW_END);
    expect(outcome.ok && outcome.value).toBeCloseTo(88.89, 2);
  });

  it('alternating four-hour shifts score 33.33', () => {
    const outcome = sleepRegularity(week(nightly((n) => (n % 2 === 0 ? 23 : 27))), WINDOW_END);
    expect(outcome.ok && outcome.value).toBeCloseTo(33.33, 2);
  });

  it('random states score near 0', () => {
    const rand = lcg(1);
    const outcome = sleepRegularity(week(() => (rand() < 0.5 ? 1 : 0)), WINDOW_END);
    expect(outcome.ok).toBe(true);
    expect(Math.abs(outcome.ok ? outcome.value : 100)).toBeLessThan(3);
  });

  it('a missing middle day leaves too few pairs', () => {
    const runs = week((t) => (blockOf(t) === 2 ? null : regular(t)));
    expect(regularityPairs(runs, WINDOW_END).pairs).toBe(5_760);
    expect(sleepRegularity(runs, WINDOW_END)).toMatchObject({ ok: false, reason: 'low-coverage' });
  });

  it('a missing first day still scores', () => {
    const runs = week((t) => (blockOf(t) === 0 ? null : regular(t)));
    expect(regularityPairs(runs, WINDOW_END).pairs).toBe(7_200);
    const outcome = sleepRegularity(runs, WINDOW_END);
    expect(outcome.ok && outcome.value).toBeCloseTo(100, 6);
  });

  it('a missing middle day still scores when the day before the week has data', () => {
    const runs = week((t) => (blockOf(t) === 3 ? null : regular(t)), WINDOW_END - 8 * DAY);
    expect(regularityPairs(runs, WINDOW_END).pairs).toBe(7_200);
    const outcome = sleepRegularity(runs, WINDOW_END);
    expect(outcome.ok && outcome.value).toBeCloseTo(100, 6);
    expect(outcome.ok && outcome.coverage).toBeCloseTo(7_200 / 10_080, 6);
  });

  it('missing minutes are never counted as awake', () => {
    const gaps = week((t) => (blockOf(t) === 0 && regular(t) === 1 ? null : regular(t)));
    const outcome = sleepRegularity(gaps, WINDOW_END);
    expect(outcome.ok && outcome.value).toBeCloseTo(100, 6);
  });

  it('fewer than six days of record needs history', () => {
    const runs = week(regular, WINDOW_END - 5 * DAY);
    expect(sleepRegularity(runs, WINDOW_END)).toMatchObject({ ok: false, reason: 'needs-history', algo: ALGO.sleepRegularity });
    expect(sleepRegularity([], WINDOW_END)).toMatchObject({ ok: false, reason: 'needs-history' });
  });

  it('counts the days still needed when the band is worn day and night', () => {
    expect(sleepRegularityDaysNeeded(week(regular, WINDOW_END - 3 * DAY), WINDOW_END)).toBe(3);
    expect(sleepRegularityDaysNeeded([], WINDOW_END)).toBe(6);
    expect(sleepRegularityDaysNeeded(week((t) => (blockOf(t) === 2 ? null : regular(t))), WINDOW_END)).toBe(1);
  });
});

describe('sleep state runs', () => {
  const from = MIDNIGHT + 12 * HOUR;
  const to = from + DAY;
  const onset = MIDNIGHT + 23 * HOUR;
  const offset = onset + 8 * HOUR - 1;

  function worn(start: number, end: number, every = 1): ReturnType<typeof sample>[] {
    const out = [];
    for (let t = start; t < end; t += every) out.push(sample(t, { hr: 60 }));
    return out;
  }

  it('a nap counts as asleep', () => {
    const napOnset = from + 3 * HOUR;
    const runs = sleepStateRuns({
      samples: worn(from, to),
      periods: [{ onset: napOnset, offset: napOnset + 1_799 }, { onset, offset }],
      wakeEpochs: [],
      offWrist: () => false,
      from,
      to,
    });
    expect(runs).toEqual([
      [from, napOnset, 0],
      [napOnset, napOnset + 1_800, 1],
      [napOnset + 1_800, onset, 0],
      [onset, offset + 1, 1],
      [offset + 1, to, 0],
    ]);
  });

  it('wake epochs inside the night count as awake', () => {
    const wake = onset + 2 * HOUR;
    const runs = sleepStateRuns({
      samples: worn(from, to),
      periods: [{ onset, offset }],
      wakeEpochs: [wake, wake + 30, wake + 75, wake + 105, wake + 600],
      offWrist: () => false,
      from,
      to,
    });
    expect(runs).toEqual([
      [from, onset, 0],
      [onset, wake, 1],
      [wake, wake + 120, 0],
      [wake + 120, offset + 1, 1],
      [offset + 1, to, 0],
    ]);
  });

  it('off-wrist minutes are missing', () => {
    const off = from + HOUR;
    const runs = sleepStateRuns({
      samples: worn(from, to),
      periods: [],
      wakeEpochs: [],
      offWrist: (t) => t >= off && t < off + 600,
      from,
      to,
    });
    expect(runs).toEqual([
      [from, off, 0],
      [off + 600, to, 0],
    ]);
  });

  it('a minute with 20 samples is missing', () => {
    const thin = from + 60;
    const samples = [...worn(from, thin), ...worn(thin, thin + 60, 3), ...worn(thin + 60, from + 180)];
    const runs = sleepStateRuns({ samples, periods: [], wakeEpochs: [], offWrist: () => false, from, to: from + 180 });
    expect(runs).toEqual([
      [from, from + 60, 0],
      [from + 120, from + 180, 0],
    ]);
  });

  it('equal minutes merge into one run', () => {
    const runs = sleepStateRuns({ samples: worn(from, to), periods: [], wakeEpochs: [], offWrist: () => false, from, to });
    expect(runs).toEqual([[from, to, 0]]);
  });

  it('only minutes starting inside the range are covered', () => {
    const start = from + 30;
    const runs = sleepStateRuns({ samples: worn(start, start + 600), periods: [], wakeEpochs: [], offWrist: () => false, from: start, to: start + 600 });
    expect(runs).toEqual([[from + 60, from + 660, 0]]);
  });
});

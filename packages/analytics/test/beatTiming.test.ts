import { describe, expect, it } from 'vitest';
import { beatTiming, nightlyHrv, nightlyHrvV2, relativeRuns, stepRuns } from '../src/index';
import type { Night, Sample } from '../src/index';

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function gaussian(seed: number): () => number {
  const uniform = seeded(seed);
  return () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
}

interface Rhythm {
  beats?: number;
  rr: number;
  breathing?: number;
  breathsPerMin?: number;
  breathsPerMinEnd?: number;
  wander?: number;
  intervalError?: number;
  timeError?: number;
  seed?: number;
}

function rhythm({ beats = 9000, rr, breathing = 0, breathsPerMin = 15, breathsPerMinEnd = breathsPerMin, wander = 0.1, intervalError = 0, timeError = 0, seed = 1 }: Rhythm): number[] {
  const noise = gaussian(seed);
  const out: number[] = [];
  let phase = 0;
  let drift = 0;
  let lastError = 0;
  for (let i = 0; i < beats; i++) {
    drift += wander * noise();
    const rate = breathsPerMin + ((breathsPerMinEnd - breathsPerMin) * i) / beats + drift * 0.1;
    phase += (2 * Math.PI * rate * rr) / 60_000;
    const interval = rr + 20 * Math.sin((2 * Math.PI * i) / 1500) + breathing * Math.sin(phase);
    const error = timeError * noise();
    out.push(Math.round(interval + intervalError * noise() + error - lastError));
    lastError = error;
  }
  return out;
}

function night(rr: readonly number[]): { samples: Sample[]; night: Night } {
  const samples: Sample[] = [];
  let elapsed = 0;
  const bySecond = new Map<number, number[]>();
  for (const x of rr) {
    elapsed += x;
    const second = Math.floor(elapsed / 1000);
    bySecond.set(second, [...(bySecond.get(second) ?? []), x]);
  }
  const length = Math.floor(elapsed / 1000);
  const hr = Math.round((60_000 * rr.length) / elapsed);
  for (let t = 0; t < length; t++) {
    samples.push({ t, hr, rr: bySecond.get(t) ?? [], steps: null, skinTempC: null, spo2Raw: null, state: 'SLEEP', motionG: 0.002 });
  }
  const period = { onset: 0, offset: length, asleepS: length, inBedS: length, hrMin: hr, hrMean: hr };
  return { samples, night: { periods: [period], onset: 0, offset: length, asleepS: length, inBedS: length } };
}

const BLOCK = 300;

function timingOf(stretches: readonly (readonly number[])[]): ReturnType<typeof beatTiming> {
  return beatTiming(stretches.flatMap((rr) => stepRuns(rr)));
}

describe('beatTiming', () => {
  it.each([1, 2, 3, 4, 5])('reads independent errors as noise (seed %i)', (seed) => {
    const interval = timingOf([rhythm({ rr: 1000, intervalError: 25, beats: 3000, seed })]);
    expect(interval?.acf1).toBeCloseTo(-0.5, 1);
    expect(interval?.noisy).toBe(true);
    const time = timingOf([rhythm({ rr: 1000, timeError: 20, beats: 3000, seed })]);
    expect(time?.acf1).toBeCloseTo(-2 / 3, 1);
    expect(time?.noisy).toBe(true);
  });

  it.each([1, 2, 3, 4, 5])('keeps one block of a slow heart, where breathing alternates too (seed %i)', (seed) => {
    const t = timingOf([rhythm({ rr: 1400, breathing: 20, breathsPerMin: 18, intervalError: 8, beats: BLOCK, seed })]);
    expect(t?.acf1).toBeLessThan(-0.35);
    expect(t?.peakRatio).toBeGreaterThan(4);
    expect(t?.peakRatio).toBeLessThan(80);
    expect(t?.noisy).toBe(false);
  });

  it('does not judge a stretch without rhythm or with too few beats', () => {
    expect(timingOf([])).toBeNull();
    expect(timingOf([rhythm({ rr: 1000, intervalError: 25, beats: 100 })])).toBeNull();
    expect(timingOf([Array<number>(500).fill(1000)])).toBeNull();
  });
});

describe('runs', () => {
  it('fills in up to two beats the step rule leaves out, and breaks at a longer gap', () => {
    expect(stepRuns([1000, 1010, 1005, 1300, 1290, 1011, 1000, 1001])).toEqual([
      { rr: [1000, 1010, 1005, 1007, 1009, 1011, 1000, 1001], kept: [true, true, true, false, false, true, true, true] },
    ]);
    expect(stepRuns([1000, 1010, 1005, 1300, 1290, 1285, 1000, 1010, 1020]).map((run) => run.rr.length)).toEqual([3, 3]);
  });

  it('fills in what the stricter cleaning leaves out around one bad beat', () => {
    const steady = Array<number>(20).fill(1000);
    const [run, ...rest] = relativeRuns([...steady, 600, ...steady]);
    expect(rest).toEqual([]);
    expect(run?.kept.filter((k) => !k)).toHaveLength(5);
    expect(run?.rr.every((x) => x === 1000)).toBe(true);
  });
});

describe('nightly HRV and beat timing', () => {
  const both = (rr: readonly number[]): { v1: ReturnType<typeof nightlyHrv>; v2: ReturnType<typeof nightlyHrvV2> } => {
    const n = night(rr);
    return { v1: nightlyHrv(n.samples, n.night), v2: nightlyHrvV2(n.samples, n.night) };
  };

  it.each([
    ['interval errors', { rr: 1000, intervalError: 25 }],
    ['beat time errors', { rr: 1000, timeError: 20 }],
    ['large beat time errors', { rr: 1000, timeError: 40 }],
    ['very large beat time errors', { rr: 1000, timeError: 60 }],
    ['large interval errors', { rr: 1000, intervalError: 70 }],
    ['errors far above a weak breathing rhythm', { rr: 1400, breathing: 3, breathsPerMin: 18, timeError: 20 }],
  ])('holds HRV back on a night that is only %s', (_, shape) => {
    const { v1, v2 } = both(rhythm(shape));
    expect(v1).toMatchObject({ ok: false, reason: 'low-coverage' });
    expect(v2).toMatchObject({ ok: false, reason: 'low-coverage' });
  });

  it.each([
    ['breathing in it', { rr: 1000, breathing: 40, intervalError: 8 }],
    ['a slow heart and a breathing rate that rises all night', { rr: 1400, breathing: 40, breathsPerMin: 12, breathsPerMinEnd: 20 }],
    ['a slow heart, a rising breathing rate and errors', { rr: 1400, breathing: 20, breathsPerMin: 14, breathsPerMinEnd: 19, intervalError: 10 }],
    ['a very small variability', { rr: 1090, breathing: 5, breathsPerMin: 14, intervalError: 2 }],
  ])('gives HRV on a night with %s', (_, shape) => {
    const { v1, v2 } = both(rhythm(shape));
    expect(v1.ok).toBe(true);
    expect(v2.ok).toBe(true);
  });

  it('gives HRV when a minority of the night is noisy', () => {
    const clean = { rr: 1090, breathing: 25, intervalError: 5 };
    const { v1, v2 } = both([...rhythm({ ...clean, beats: 6300 }), ...rhythm({ ...clean, timeError: 60, beats: 2700, seed: 2 })]);
    expect(v1.ok).toBe(true);
    expect(v2.ok).toBe(true);
  });

  it('gives HRV when a noisy fifth follows very large breathing swings', () => {
    const wide = rhythm({ rr: 1400, breathing: 115, breathsPerMin: 18, beats: 8000 });
    const noisy = rhythm({ rr: 1400, timeError: 20, beats: 2000, seed: 2 });
    expect(both([...wide, ...noisy]).v1.ok).toBe(true);
  });

  it('gives HRV on a slow heart with very large breathing swings', () => {
    const { v1, v2 } = both(rhythm({ rr: 1400, breathing: 115, breathsPerMin: 18 }));
    expect(v1.ok).toBe(true);
    expect(v2.ok).toBe(true);
  });

  it.each([60, 100])('gives HRV on a slow heart with a premature beat every %i beats, which is not an error', (every) => {
    const rr = rhythm({ rr: 1200, breathing: 20, intervalError: 5 });
    for (let i = 30; i + 1 < rr.length; i += every) {
      rr[i] = (rr[i] ?? 0) - 240;
      rr[i + 1] = (rr[i + 1] ?? 0) + 240;
    }
    const { v1, v2 } = both(rr);
    expect(v1.ok).toBe(true);
    expect(v2.ok).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { beatTiming, nightlyHrv, nightlyHrvV2 } from '../src/index';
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
  intervalError?: number;
  timeError?: number;
  seed?: number;
}

function rhythm({ beats = 6000, rr, breathing = 0, breathsPerMin = 15, intervalError = 0, timeError = 0, seed = 1 }: Rhythm): number[] {
  const noise = gaussian(seed);
  const out: number[] = [];
  let t = 0;
  let lastError = 0;
  for (let i = 0; i < beats; i++) {
    const drift = 20 * Math.sin((2 * Math.PI * i) / 1500);
    const interval = rr + drift + breathing * Math.sin((2 * Math.PI * breathsPerMin * t) / 60_000);
    t += interval;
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
  for (let t = 0; t < length; t++) {
    samples.push({ t, hr: 60, rr: bySecond.get(t) ?? [], steps: null, skinTempC: null, spo2Raw: null, state: 'SLEEP', motionG: 0.002 });
  }
  const period = { onset: 0, offset: length, asleepS: length, inBedS: length, hrMin: 60, hrMean: 60 };
  return { samples, night: { periods: [period], onset: 0, offset: length, asleepS: length, inBedS: length } };
}

describe('beatTiming', () => {
  it('reads independent interval errors as noise', () => {
    const t = beatTiming([rhythm({ rr: 1000, intervalError: 25 })]);
    expect(t?.acf1).toBeCloseTo(-0.5, 1);
    expect(t?.noisy).toBe(true);
  });

  it('reads independent beat time errors as noise', () => {
    const t = beatTiming([rhythm({ rr: 1000, timeError: 20 })]);
    expect(t?.acf1).toBeCloseTo(-2 / 3, 1);
    expect(t?.noisy).toBe(true);
  });

  it('keeps a night with breathing in it', () => {
    expect(beatTiming([rhythm({ rr: 1000, breathing: 40, intervalError: 8 })])?.noisy).toBe(false);
  });

  it('keeps a slow heart, where breathing also alternates from beat to beat', () => {
    const t = beatTiming([rhythm({ rr: 1350, breathing: 40, breathsPerMin: 18, intervalError: 8 })]);
    expect(t?.acf1).toBeLessThan(-0.35);
    expect(t?.noisy).toBe(false);
  });

  it('does not judge a night with too few clean stretches', () => {
    expect(beatTiming([rhythm({ rr: 1000, intervalError: 25, beats: 400 })])).toBeNull();
    expect(beatTiming([])).toBeNull();
    expect(beatTiming([Array<number>(5000).fill(1000)])).toBeNull();
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('gives the same verdict for every draw of the noise (seed %i)', (seed) => {
    expect(beatTiming([rhythm({ rr: 1000, intervalError: 25, beats: 1500, seed })])?.noisy).toBe(true);
    expect(beatTiming([rhythm({ rr: 1000, breathing: 30, intervalError: 10, beats: 1500, seed })])?.noisy).toBe(false);
  });
});

describe('nightly HRV and beat timing', () => {
  it('holds HRV back on a night that is only timing error', () => {
    const n = night(rhythm({ rr: 1000, intervalError: 25, beats: 9000 }));
    expect(nightlyHrv(n.samples, n.night)).toMatchObject({ ok: false, reason: 'low-coverage' });
    expect(nightlyHrvV2(n.samples, n.night)).toMatchObject({ ok: false, reason: 'low-coverage' });
  });

  it('gives HRV on a night with breathing in it', () => {
    const n = night(rhythm({ rr: 1000, breathing: 40, intervalError: 8, beats: 9000 }));
    expect(nightlyHrv(n.samples, n.night).ok).toBe(true);
    expect(nightlyHrvV2(n.samples, n.night).ok).toBe(true);
  });
});

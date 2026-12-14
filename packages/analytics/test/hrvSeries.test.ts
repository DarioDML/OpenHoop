import { describe, expect, it } from 'vitest';

import { HRV_WINDOW_S, median, nightlyHrv, nightlyHrvV2, rmssdSeries, rmssdSeriesV2, type Sample } from '../src';
import { beatSamples, lcg, nightOf, sample } from './helpers';

const T0 = 1_700_000_000;
const NIGHT_S = 6 * 3600;

function fixtureNight(): Sample[] {
  const rand = lcg(42);
  return beatSamples({
    start: T0,
    seconds: NIGHT_S,
    hr: 58,
    rr: (t, i) => {
      const depth = 20 + 15 * Math.sin((2 * Math.PI * t) / 5400);
      return 1000 + (i % 2 === 0 ? depth : -depth) + (rand() - 0.5) * 6;
    },
  });
}

function noisyNight(): Sample[] {
  const rand = lcg(2026);
  return beatSamples({
    start: T0,
    seconds: 7 * 3600,
    hr: 54,
    keep: () => rand() > 0.08,
    rr: (t, i) => {
      const swing = 25 + 20 * Math.sin((2 * Math.PI * t) / 3600) + 10 * Math.sin((2 * Math.PI * t) / 777);
      const ectopic = rand() < 0.01 ? 380 : 0;
      return 1110 + (i % 2 === 0 ? swing : -swing) + (rand() - 0.5) * 60 + ectopic;
    },
  });
}

describe('rmssdSeries', () => {
  it('on a noisy night with dropped and ectopic beats, the windows still give the nightly value within 1 ms', () => {
    const samples = noisyNight();
    const night = nightlyHrv(samples, nightOf([[T0, T0 + 7 * 3600 - 1]]));
    expect(night.ok).toBe(true);
    if (!night.ok) return;
    const series = rmssdSeries(samples, HRV_WINDOW_S);
    expect(series.length).toBeGreaterThan(70);
    expect(Math.abs((median(series.map((p) => p.rmssd)) ?? 0) - night.value)).toBeLessThanOrEqual(1);
  });

  it('returns 5-minute windows whose median equals the nightly HRV within 1 ms', () => {
    const samples = fixtureNight();
    const night = nightlyHrv(samples, nightOf([[T0, T0 + NIGHT_S - 1]]));
    const series = rmssdSeries(samples, HRV_WINDOW_S);
    expect(night.ok).toBe(true);
    if (!night.ok) return;
    expect(series.length).toBe(NIGHT_S / HRV_WINDOW_S);
    expect(Math.abs((median(series.map((p) => p.rmssd)) ?? 0) - night.value)).toBeLessThanOrEqual(1);
  });

  it('stamps each window with its start and keeps the windows in time order', () => {
    const series = rmssdSeries(fixtureNight(), HRV_WINDOW_S);
    expect(series[0]?.t).toBe(T0);
    expect(series[1]?.t).toBe(T0 + HRV_WINDOW_S);
    expect(series.every((p, i) => i === 0 || p.t > (series[i - 1]?.t ?? 0))).toBe(true);
  });

  it('follows the night: the values rise and fall with the beat-to-beat swing', () => {
    const series = rmssdSeries(fixtureNight(), HRV_WINDOW_S);
    const values = series.map((p) => p.rmssd);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(30);
  });

  it('skips windows with too few clean beats, like the nightly value does', () => {
    const rand = lcg(3);
    const good = beatSamples({ start: T0, seconds: 1800, rr: (_t, i) => (i % 2 === 0 ? 1020 : 980) });
    const loose = beatSamples({ start: T0 + 1800, seconds: 1800, rr: (_t, i) => (i % 2 === 0 ? 1020 : 980), keep: () => rand() < 0.3 });
    const series = rmssdSeries([...good, ...loose], HRV_WINDOW_S);
    expect(series.length).toBe(6);
    expect(series.every((p) => p.t < T0 + 1800)).toBe(true);
    expect(series[0]?.rmssd).toBeCloseTo(40, 6);
  });

  it('returns nothing without beats, without samples, or for a window that is not positive', () => {
    const quiet = Array.from({ length: 3600 }, (_, i) => sample(T0 + i, { hr: 55, state: 'SLEEP' }));
    expect(rmssdSeries(quiet, HRV_WINDOW_S)).toEqual([]);
    expect(rmssdSeries([], HRV_WINDOW_S)).toEqual([]);
    expect(rmssdSeries(fixtureNight(), 0)).toEqual([]);
  });

  it('handles samples that arrive out of order or twice', () => {
    const samples = fixtureNight();
    const shuffled = [...samples.slice(3600), ...samples.slice(0, 3600), ...samples.slice(0, 600)];
    expect(rmssdSeries(shuffled, HRV_WINDOW_S)).toEqual(rmssdSeries(samples, HRV_WINDOW_S));
  });
});

describe('rmssdSeriesV2', () => {
  it('gives windows whose median equals the version 2 night within 1 ms, also with dropped and ectopic beats', () => {
    for (const samples of [fixtureNight(), noisyNight()]) {
      const night = nightlyHrvV2(samples, nightOf([[T0, (samples[samples.length - 1]?.t ?? T0)]]));
      expect(night.ok).toBe(true);
      if (!night.ok) return;
      const series = rmssdSeriesV2(samples, HRV_WINDOW_S);
      expect(series.length).toBeGreaterThan(20);
      expect(Math.abs((median(series.map((p) => p.rmssd)) ?? 0) - night.value.rmssd)).toBeLessThanOrEqual(1);
    }
  });

  it('leaves out a window with three restless seconds and one with too few clean beats', () => {
    const rr = (_t: number, i: number): number => (i % 2 === 0 ? 1020 : 980);
    let beat = 0;
    const still = beatSamples({ start: T0, seconds: 900, rr }).map((s) => ({ ...s, motionG: s.t >= T0 + 300 && s.t < T0 + 303 ? 0.1 : 0.002 }));
    const sparse = beatSamples({ start: T0 + 900, seconds: 300, rr, keep: () => beat++ % 2 === 0 });
    const series = rmssdSeriesV2([...still, ...sparse], HRV_WINDOW_S);
    expect(series.map((p) => p.t)).toEqual([T0, T0 + 600]);
    expect(series[0]?.rmssd).toBeCloseTo(40, 6);
  });

  it('returns nothing without beats, without samples, or for a window that is not positive', () => {
    const quiet = Array.from({ length: 3600 }, (_, i) => sample(T0 + i, { hr: 55, state: 'SLEEP' }));
    expect(rmssdSeriesV2(quiet, HRV_WINDOW_S)).toEqual([]);
    expect(rmssdSeriesV2([], HRV_WINDOW_S)).toEqual([]);
    expect(rmssdSeriesV2(fixtureNight(), 0)).toEqual([]);
  });
});

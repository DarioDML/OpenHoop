import { describe, expect, it } from 'vitest';
import {
  ALGO,
  LOAD_MAX,
  LOAD_TREND_BAND,
  LOAD_TREND_FATIGUE_DAYS,
  LOAD_TREND_FITNESS_DAYS,
  LOAD_TREND_MIN_DOSES,
  LOAD_TREND_SEED_DAYS,
  dayDose,
  dayLoad,
  loadTrend,
  loadTrendSeries,
  sumFromLoad,
} from '../src';
import { lcg } from './helpers';

const steady = (days: number, dose: number): number[] => Array.from({ length: days }, () => dose);

function trendOf(doses: readonly (number | null)[], running = false): { fatigue: number; fitness: number; state: string } {
  const r = loadTrend(doses, running);
  if (!r.ok) throw new Error(`expected a trend, got ${r.reason}`);
  return r.value;
}

describe('day dose', () => {
  it('dayDose equals sumFromLoad of dayLoad below the cap', () => {
    const rand = lcg(11);
    const minutes = Array.from({ length: 1440 }, () => 55 + rand() * 70);
    const load = dayLoad(minutes, 55, 185);
    const dose = dayDose(minutes, 55, 185);
    if (!load.ok || !dose.ok) throw new Error('expected both');
    expect(load.value).toBeLessThan(LOAD_MAX);
    expect(dose.value).toBeCloseTo(sumFromLoad(load.value), 6);
    expect(dose.algo).toBe(ALGO.load);
    expect(dose.coverage).toBe(load.coverage);
  });

  it('dayDose keeps growing where Load stops at 21', () => {
    const hard = dayDose(steady(1440, 175), 55, 185);
    const harder = dayDose(steady(1440, 187), 55, 185);
    const load = dayLoad(steady(1440, 187), 55, 185);
    expect(load).toMatchObject({ ok: true, value: LOAD_MAX });
    if (!hard.ok || !harder.ok) throw new Error('expected doses');
    expect(harder.value).toBeGreaterThan(hard.value);
    expect(hard.value).toBeGreaterThan(sumFromLoad(LOAD_MAX));
  });

  it('dayDose keeps the reasons of dayLoad', () => {
    expect(dayDose(Array.from({ length: 1440 }, (_, i) => (i < 200 ? 120 : null)), 57, 189)).toEqual({ ok: false, reason: 'low-coverage', algo: ALGO.load });
    expect(dayDose([], 57, 189)).toEqual({ ok: false, reason: 'no-data', algo: ALGO.load });
    expect(dayDose(steady(700, 120), 189, 57)).toEqual({ ok: false, reason: 'missing-signal', algo: ALGO.load });
  });
});

describe('load trend', () => {
  it('uses 7 and 42 days, a 28-day seed, 21 doses and a 10 % band', () => {
    expect([LOAD_TREND_FATIGUE_DAYS, LOAD_TREND_FITNESS_DAYS, LOAD_TREND_SEED_DAYS, LOAD_TREND_MIN_DOSES, LOAD_TREND_BAND]).toEqual([7, 42, 28, 21, 0.1]);
  });

  it('28 steady days read steady', () => {
    const r = loadTrend(steady(28, 100), false);
    expect(r.algo).toBe(ALGO.loadTrend);
    const trend = trendOf(steady(28, 100));
    expect(trend.fatigue).toBeCloseTo(100, 9);
    expect(trend.fitness).toBeCloseTo(100, 9);
    expect(trend.state).toBe('steady');
  });

  it('a hard week reads building', () => {
    const trend = trendOf([...steady(28, 100), ...steady(7, 200)]);
    expect(trend.fatigue).toBeCloseTo(163.21, 2);
    expect(trend.fitness).toBeCloseTo(115.35, 2);
    expect(trend.state).toBe('building');
  });

  it('a rest week reads easing', () => {
    const trend = trendOf([...steady(28, 100), ...steady(7, 0)]);
    expect(trend.fatigue).toBeCloseTo(36.79, 2);
    expect(trend.fitness).toBeCloseTo(84.65, 2);
    expect(trend.state).toBe('easing');
  });

  it('one big day reads building', () => {
    const trend = trendOf([...steady(28, 100), 300]);
    expect(trend.fatigue).toBeCloseTo(126.62, 2);
    expect(trend.fitness).toBeCloseTo(104.71, 2);
    expect(trend.state).toBe('building');
  });

  it('two slightly harder days stay steady', () => {
    const trend = trendOf([...steady(28, 100), 115, 115]);
    expect(trend.fatigue).toBeCloseTo(103.73, 2);
    expect(trend.fitness).toBeCloseTo(100.7, 2);
    expect(trend.state).toBe('steady');
  });

  it('a missing day leaves both averages where they were', () => {
    const base = [...steady(28, 100), ...steady(3, 150)];
    expect(trendOf([...base, null, 100])).toEqual(trendOf([...base, 100]));
    expect(trendOf([...base, Number.NaN, 100])).toEqual(trendOf([...base, 100]));
  });

  it('a measured day without load still counts as rest', () => {
    const base = steady(28, 100);
    expect(trendOf([...base, 0]).fatigue).toBeLessThan(trendOf([...base, null]).fatigue);
  });

  it('two days off the wrist do not turn steady training into easing', () => {
    expect(trendOf([...steady(28, 100), null, null]).state).toBe('steady');
    expect(trendOf([...steady(28, 100), 0, 0]).state).toBe('easing');
  });

  it('missing days in the first four weeks do not lower the starting level', () => {
    const doses = steady(28, 100).map((d, i) => (i % 5 === 0 ? null : d));
    expect(trendOf(doses)).toMatchObject({ fatigue: 100, fitness: 100, state: 'steady' });
  });

  it('the running day is left out', () => {
    const base = [...steady(28, 100), ...steady(3, 150)];
    expect(trendOf([...base, null], true)).toEqual(trendOf(base));
    expect(trendOf([...base, 20], true)).toEqual(trendOf(base));
    expect(trendOf([...base, 0], false)).not.toEqual(trendOf(base));
  });

  it('27 days need history', () => {
    expect(loadTrend(steady(27, 100), false)).toEqual({ ok: false, reason: 'needs-history', algo: ALGO.loadTrend });
    expect(loadTrend([...steady(27, 100), null], true)).toEqual({ ok: false, reason: 'needs-history', algo: ALGO.loadTrend });
  });

  it('8 missing doses in the last 28 are low coverage', () => {
    const last28 = steady(28, 100).map((d, i) => (i < 8 ? null : d));
    expect(loadTrend([...steady(30, 100), ...last28], false)).toEqual({ ok: false, reason: 'low-coverage', algo: ALGO.loadTrend });
    const seven = steady(28, 100).map((d, i) => (i < 7 ? null : d));
    expect(loadTrend([...steady(30, 100), ...seven], false).ok).toBe(true);
  });
});

describe('load trend series', () => {
  it('ends at the trend value once there is history', () => {
    const doses = [...steady(28, 100), ...steady(7, 200)];
    const series = loadTrendSeries(doses, false);
    expect(series).toHaveLength(35);
    const last = series[series.length - 1];
    const trend = trendOf(doses);
    expect(last?.fatigue).toBeCloseTo(trend.fatigue, 9);
    expect(last?.fitness).toBeCloseTo(trend.fitness, 9);
  });

  it('runs on the days so far while the trend still needs history', () => {
    const series = loadTrendSeries([100, null, 100, 100], false);
    expect(series).toHaveLength(4);
    expect(series[0]?.fatigue).toBeCloseTo(100, 9);
    expect(series[1]).toEqual(series[0]);
    expect(loadTrendSeries([null, null], false)).toEqual([
      { fatigue: 0, fitness: 0 },
      { fatigue: 0, fitness: 0 },
    ]);
    expect(loadTrendSeries([100, 100, null], true)).toHaveLength(2);
    expect(loadTrendSeries([], false)).toEqual([]);
  });
});

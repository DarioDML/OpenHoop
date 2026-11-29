import { ALGO, fail, succeed } from './types';
import type { Outcome } from './types';

export const LOAD_TREND_FATIGUE_DAYS = 7;
export const LOAD_TREND_FITNESS_DAYS = 42;
export const LOAD_TREND_SEED_DAYS = 28;
export const LOAD_TREND_MIN_DOSES = 21;
export const LOAD_TREND_BAND = 0.1;

export type LoadTrendState = 'building' | 'steady' | 'easing';

export interface LoadTrend {
  fatigue: number;
  fitness: number;
  state: LoadTrendState;
}

function dose(value: number | null | undefined): number {
  return value === null || value === undefined || !Number.isFinite(value) || value < 0 ? 0 : value;
}

function trendState(fatigue: number, fitness: number): LoadTrendState {
  if (fitness <= 0) return fatigue > 0 ? 'building' : 'steady';
  const gap = (fatigue - fitness) / fitness;
  if (gap > LOAD_TREND_BAND) return 'building';
  if (gap < -LOAD_TREND_BAND) return 'easing';
  return 'steady';
}

export interface LoadTrendPoint {
  fatigue: number;
  fitness: number;
}

export function loadTrendSeries(doses: readonly (number | null)[], running: boolean): LoadTrendPoint[] {
  const days = running ? doses.slice(0, -1) : doses;
  const seedDays = Math.min(LOAD_TREND_SEED_DAYS, days.length);
  if (seedDays === 0) return [];
  let seed = 0;
  for (let i = 0; i < seedDays; i++) seed += dose(days[i]);
  seed /= seedDays;
  const keepFatigue = Math.exp(-1 / LOAD_TREND_FATIGUE_DAYS);
  const keepFitness = Math.exp(-1 / LOAD_TREND_FITNESS_DAYS);
  let fatigue = seed;
  let fitness = seed;
  return days.map((d) => {
    const w = dose(d);
    fatigue = fatigue * keepFatigue + w * (1 - keepFatigue);
    fitness = fitness * keepFitness + w * (1 - keepFitness);
    return { fatigue, fitness };
  });
}

export function loadTrend(doses: readonly (number | null)[], running: boolean): Outcome<LoadTrend> {
  const days = running ? doses.slice(0, -1) : doses;
  if (days.length < LOAD_TREND_SEED_DAYS) return fail('needs-history', ALGO.loadTrend);
  const measured = days.slice(-LOAD_TREND_SEED_DAYS).filter((d) => d !== null && Number.isFinite(d)).length;
  if (measured < LOAD_TREND_MIN_DOSES) return fail('low-coverage', ALGO.loadTrend);
  const last = loadTrendSeries(days, false).at(-1);
  if (last === undefined) return fail('needs-history', ALGO.loadTrend);
  return succeed({ ...last, state: trendState(last.fatigue, last.fitness) }, measured / LOAD_TREND_SEED_DAYS, ALGO.loadTrend);
}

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

function dose(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.max(0, value);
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
  let sum = 0;
  let measured = 0;
  for (const day of days.slice(0, LOAD_TREND_SEED_DAYS)) {
    const w = dose(day);
    if (w === null) continue;
    sum += w;
    measured++;
  }
  const seed = measured === 0 ? 0 : sum / measured;
  const keepFatigue = Math.exp(-1 / LOAD_TREND_FATIGUE_DAYS);
  const keepFitness = Math.exp(-1 / LOAD_TREND_FITNESS_DAYS);
  let fatigue = seed;
  let fitness = seed;
  return days.map((d) => {
    const w = dose(d);
    if (w === null) return { fatigue, fitness };
    fatigue = fatigue * keepFatigue + w * (1 - keepFatigue);
    fitness = fitness * keepFitness + w * (1 - keepFitness);
    return { fatigue, fitness };
  });
}

export interface LoadTrendBreakdown {
  outcome: Outcome<LoadTrend>;
  /** Calendar days up to the last finished one, gaps included. */
  days: number;
  neededDays: number;
  /** Days with a dose among the last 28. */
  measuredDays: number;
  neededMeasuredDays: number;
}

function trendOutcome(days: readonly (number | null)[], measured: number): Outcome<LoadTrend> {
  if (days.length < LOAD_TREND_SEED_DAYS) return fail('needs-history', ALGO.loadTrend);
  if (measured < LOAD_TREND_MIN_DOSES) return fail('low-coverage', ALGO.loadTrend);
  const last = loadTrendSeries(days, false).at(-1);
  if (last === undefined) return fail('needs-history', ALGO.loadTrend);
  return succeed({ ...last, state: trendState(last.fatigue, last.fitness) }, measured / LOAD_TREND_SEED_DAYS, ALGO.loadTrend);
}

export function explainLoadTrend(doses: readonly (number | null)[], running: boolean): LoadTrendBreakdown {
  const days = running ? doses.slice(0, -1) : doses;
  const measuredDays = days.slice(-LOAD_TREND_SEED_DAYS).filter((d) => dose(d) !== null).length;
  return { outcome: trendOutcome(days, measuredDays), days: days.length, neededDays: LOAD_TREND_SEED_DAYS, measuredDays, neededMeasuredDays: LOAD_TREND_MIN_DOSES };
}

export function loadTrend(doses: readonly (number | null)[], running: boolean): Outcome<LoadTrend> {
  return explainLoadTrend(doses, running).outcome;
}

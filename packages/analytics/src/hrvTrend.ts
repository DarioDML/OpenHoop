import { ALGO, fail, succeed } from './types';
import type { Outcome } from './types';

export const HRV_TREND_WINDOW = 7;
export const HRV_TREND_MIN_NIGHTS = 3;
export const HRV_TREND_REFERENCE = 28;
export const HRV_TREND_LOOKBACK = 56;
export const HRV_TREND_BAND_SD = 0.5;

export type HrvTrendStatus = 'below' | 'within' | 'above';

export interface HrvTrend {
  meanLn: number;
  low: number;
  high: number;
  status: HrvTrendStatus;
  nights: number;
}

export interface HrvTrendNight {
  hrvMs: number | null;
  flagged: boolean;
}

function lnOf(night: HrvTrendNight): number | null {
  return night.hrvMs !== null && Number.isFinite(night.hrvMs) && night.hrvMs > 0 ? Math.log(night.hrvMs) : null;
}

function present(values: readonly (number | null)[]): number[] {
  return values.filter((v): v is number => v !== null);
}

export function hrvTrendInputs(nights: readonly HrvTrendNight[]): { week: number[]; reference: number[] } {
  const split = Math.max(0, nights.length - HRV_TREND_WINDOW);
  const before = nights.slice(Math.max(0, split - HRV_TREND_LOOKBACK), split).filter((n) => !n.flagged);
  return { week: present(nights.slice(split).map(lnOf)), reference: present(before.map(lnOf)).slice(-HRV_TREND_REFERENCE) };
}

export function hrvTrendBand(reference: readonly number[]): { low: number; high: number } | null {
  if (reference.length < HRV_TREND_REFERENCE) return null;
  const mean = reference.reduce((a, b) => a + b, 0) / reference.length;
  const sd = Math.sqrt(reference.reduce((a, b) => a + (b - mean) ** 2, 0) / (reference.length - 1));
  return { low: mean - HRV_TREND_BAND_SD * sd, high: mean + HRV_TREND_BAND_SD * sd };
}

export function hrvTrend(nights: readonly HrvTrendNight[]): Outcome<HrvTrend> {
  const { week, reference } = hrvTrendInputs(nights);
  const band = hrvTrendBand(reference);
  if (band === null) return fail('needs-history', ALGO.hrvTrend);
  if (week.length < HRV_TREND_MIN_NIGHTS) return fail('low-coverage', ALGO.hrvTrend);
  const { low, high } = band;
  const meanLn = week.reduce((a, b) => a + b, 0) / week.length;
  const status: HrvTrendStatus = meanLn < low ? 'below' : meanLn > high ? 'above' : 'within';
  return succeed({ meanLn, low, high, status, nights: week.length }, week.length / HRV_TREND_WINDOW, ALGO.hrvTrend);
}

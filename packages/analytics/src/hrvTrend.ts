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

export interface HrvTrendBreakdown {
  outcome: Outcome<HrvTrend>;
  /** Mean ln RMSSD of the last seven nights; null with fewer than the needed nights. */
  meanLn: number | null;
  weekNights: number;
  neededWeekNights: number;
  reference: { mean: number; sd: number; low: number; high: number } | null;
  referenceNights: number;
  neededReferenceNights: number;
  /** Nights of the look-back left out of the reference: flagged as unusual, or without HRV. */
  flaggedNights: number;
  emptyNights: number;
}

function lnOf(night: HrvTrendNight): number | null {
  return night.hrvMs !== null && Number.isFinite(night.hrvMs) && night.hrvMs > 0 ? Math.log(night.hrvMs) : null;
}

function present(values: readonly (number | null)[]): number[] {
  return values.filter((v): v is number => v !== null);
}

function weekStart(nights: readonly HrvTrendNight[]): number {
  return Math.max(0, nights.length - HRV_TREND_WINDOW);
}

function lookBackOf(nights: readonly HrvTrendNight[]): readonly HrvTrendNight[] {
  const split = weekStart(nights);
  return nights.slice(Math.max(0, split - HRV_TREND_LOOKBACK), split);
}

export function hrvTrendInputs(nights: readonly HrvTrendNight[]): { week: number[]; reference: number[] } {
  const split = weekStart(nights);
  const before = lookBackOf(nights).filter((n) => !n.flagged);
  return { week: present(nights.slice(split).map(lnOf)), reference: present(before.map(lnOf)).slice(-HRV_TREND_REFERENCE) };
}

function referenceOf(reference: readonly number[]): HrvTrendBreakdown['reference'] {
  if (reference.length < HRV_TREND_REFERENCE) return null;
  const mean = reference.reduce((a, b) => a + b, 0) / reference.length;
  const sd = Math.sqrt(reference.reduce((a, b) => a + (b - mean) ** 2, 0) / (reference.length - 1));
  return { mean, sd, low: mean - HRV_TREND_BAND_SD * sd, high: mean + HRV_TREND_BAND_SD * sd };
}

export function hrvTrendBand(reference: readonly number[]): { low: number; high: number } | null {
  const band = referenceOf(reference);
  return band === null ? null : { low: band.low, high: band.high };
}

function trendOutcome(meanLn: number | null, band: HrvTrendBreakdown['reference'], nights: number): Outcome<HrvTrend> {
  if (band === null) return fail('needs-history', ALGO.hrvTrend);
  if (meanLn === null) return fail('low-coverage', ALGO.hrvTrend);
  const { low, high } = band;
  const status: HrvTrendStatus = meanLn < low ? 'below' : meanLn > high ? 'above' : 'within';
  return succeed({ meanLn, low, high, status, nights }, nights / HRV_TREND_WINDOW, ALGO.hrvTrend);
}

export function explainHrvTrend(nights: readonly HrvTrendNight[]): HrvTrendBreakdown {
  const { week, reference } = hrvTrendInputs(nights);
  const lookBack = lookBackOf(nights);
  const band = referenceOf(reference);
  const meanLn = week.length >= HRV_TREND_MIN_NIGHTS ? week.reduce((a, b) => a + b, 0) / week.length : null;
  return {
    outcome: trendOutcome(meanLn, band, week.length),
    meanLn,
    weekNights: week.length,
    neededWeekNights: HRV_TREND_MIN_NIGHTS,
    reference: band,
    referenceNights: reference.length,
    neededReferenceNights: HRV_TREND_REFERENCE,
    flaggedNights: lookBack.filter((n) => n.flagged).length,
    emptyNights: lookBack.filter((n) => !n.flagged && lnOf(n) === null).length,
  };
}

export function hrvTrend(nights: readonly HrvTrendNight[]): Outcome<HrvTrend> {
  return explainHrvTrend(nights).outcome;
}

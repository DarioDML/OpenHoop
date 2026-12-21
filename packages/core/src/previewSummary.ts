import { SLOTS } from './candidates/index';
import type { CandidateMetric } from './candidates/index';
import type { ShadowDay } from './day/shadow';
import type { DayRecord } from './store/types';
import type { VendorCycle, VendorData, VendorSleep } from './vendorImport';

export const PREVIEW_DAYS = 90;
export const PREVIEW_WINDOWS = [30, 90] as const;
export const PREVIEW_SETTLED_DAYS = 7;
export const PAIR_WINDOW_S = 3 * 3_600;

const DAY_MS = 86_400_000;

export interface PreviewPoint {
  day: string;
  inUse: number | null;
  option: number | null;
  reference: number | null;
}

export interface PreviewSeries {
  metric: CandidateMetric;
  inUseAlgo: string;
  optionAlgo: string;
  points: readonly PreviewPoint[];
}

export type BandOf = (values: readonly (number | null)[], index: number) => string | null;

export interface BandMove {
  from: string;
  to: string;
  days: number;
}

export interface LargestChange {
  day: string;
  inUse: number;
  option: number;
  difference: number;
}

export interface PreviewSummary {
  windowDays: number;
  pairedDays: number;
  state: 'ready' | 'no-pairs' | 'no-difference';
  settled: boolean;
  meanDifference: number | null;
  bandChanges: number;
  bandMoves: readonly BandMove[];
  largest: LargestChange | null;
}

function overlapS(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

export function pairedCycle(day: DayRecord, cycles: readonly VendorCycle[]): VendorCycle | null {
  let best: VendorCycle | null = null;
  let bestGap = Number.POSITIVE_INFINITY;
  for (const cycle of cycles) {
    const gap = Math.abs(cycle.startT - day.start);
    if (gap <= PAIR_WINDOW_S && gap < bestGap) {
      best = cycle;
      bestGap = gap;
    }
  }
  return best;
}

export function pairedSleep(day: DayRecord, sleeps: readonly VendorSleep[]): VendorSleep | null {
  let main: DayRecord['sleep']['periods'][number] | null = null;
  for (const period of day.sleep.periods) {
    if (period.nap) continue;
    if (main === null || period.asleepS > main.asleepS) main = period;
  }
  if (main === null) return null;
  let best: VendorSleep | null = null;
  let bestOverlap = 0;
  for (const sleep of sleeps) {
    if (sleep.nap) continue;
    const shared = overlapS(main.onset, main.offset, sleep.onset, sleep.wake);
    if (shared > bestOverlap) {
      best = sleep;
      bestOverlap = shared;
    }
  }
  return best;
}

export function vendorValue(metric: CandidateMetric, day: DayRecord, vendor: VendorData): number | null {
  switch (metric) {
    case 'hrv':
      return pairedCycle(day, vendor.cycles)?.hrvMs ?? null;
    case 'restingHr':
      return pairedCycle(day, vendor.cycles)?.restingHr ?? null;
    case 'respiratory':
      return pairedCycle(day, vendor.cycles)?.respiratoryRate ?? pairedSleep(day, vendor.sleeps)?.respiratoryRate ?? null;
    case 'readiness':
      return pairedCycle(day, vendor.cycles)?.recoveryPct ?? null;
    case 'sleepScore':
      return pairedSleep(day, vendor.sleeps)?.performancePct ?? null;
    case 'maxHr':
    case 'load':
      return pairedCycle(day, vendor.cycles)?.dayStrain ?? null;
    case 'stages':
      return restorativeOf(pairedSleep(day, vendor.sleeps));
    case 'skinTemp':
      return null;
  }
}

function restorativeOf(sleep: VendorSleep | null): number | null {
  if (sleep === null || sleep.lightMin === null || sleep.deepMin === null || sleep.remMin === null) return null;
  const asleep = sleep.lightMin + sleep.deepMin + sleep.remMin;
  return asleep > 0 ? ((sleep.deepMin + sleep.remMin) / asleep) * 100 : null;
}

export function dayNumber(day: string): number {
  if (day.length === 10 && day.charCodeAt(4) === 45 && day.charCodeAt(7) === 45) {
    const y =
      (day.charCodeAt(0) - 48) * 1000 +
      (day.charCodeAt(1) - 48) * 100 +
      (day.charCodeAt(2) - 48) * 10 +
      (day.charCodeAt(3) - 48);
    const m = (day.charCodeAt(5) - 48) * 10 + (day.charCodeAt(6) - 48);
    const d = (day.charCodeAt(8) - 48) * 10 + (day.charCodeAt(9) - 48);
    if (y >= 0 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const yr = m <= 2 ? y - 1 : y;
      const era = Math.floor(yr / 400);
      const yoe = yr - era * 400;
      const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
      const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
      return era * 146_097 + doe - 719_468;
    }
  }
  return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY_MS;
}

function finite(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isFinite(value) ? value : null;
}

export function shadowValueOf(day: ShadowDay, metric: CandidateMetric, algo: string): number | null {
  return finite(day.values[metric]?.find((v) => v.algo === algo && v.probe === null)?.value);
}

export function previewSeries(
  days: readonly ShadowDay[],
  metric: CandidateMetric,
  optionAlgo: string,
  reference: VendorData | null,
): PreviewSeries {
  const sorted = [...days].sort((a, b) => dayNumber(a.day) - dayNumber(b.day));
  const last = sorted[sorted.length - 1];
  const inUseAlgo = last?.active[metric] ?? SLOTS[metric].current.algo;
  if (last === undefined) return { metric, inUseAlgo, optionAlgo, points: [] };
  const from = dayNumber(last.day) - PREVIEW_DAYS + 1;
  const points = sorted
    .filter((d) => dayNumber(d.day) >= from)
    .map((d) => ({
      day: d.day,
      inUse: shadowValueOf(d, metric, d.active[metric]),
      option: shadowValueOf(d, metric, optionAlgo),
      reference: reference === null ? null : finite(vendorValue(metric, d.record, reference)),
    }));
  return { metric, inUseAlgo, optionAlgo, points };
}

export function summarisePreview(series: PreviewSeries, windowDays: number, bandOf: BandOf, resolution: number): PreviewSummary {
  const { points } = series;
  const last = points[points.length - 1];
  const from = last === undefined ? 0 : dayNumber(last.day) - windowDays + 1;
  const inUse = points.map((p) => p.inUse);
  const option = points.map((p) => p.option);
  let pairedDays = 0;
  let sum = 0;
  let bandChanges = 0;
  let visible = false;
  let largest: LargestChange | null = null;
  const moves = new Map<string, BandMove>();
  points.forEach((p, i) => {
    if (p.inUse === null || p.option === null || dayNumber(p.day) < from) return;
    const difference = p.option - p.inUse;
    pairedDays++;
    sum += difference;
    if (Math.abs(difference) >= resolution) visible = true;
    if (largest === null || Math.abs(difference) > Math.abs(largest.difference)) largest = { day: p.day, inUse: p.inUse, option: p.option, difference };
    const before = bandOf(inUse, i);
    const after = bandOf(option, i);
    if (before === null || after === null || before === after) return;
    bandChanges++;
    const key = `${before}>${after}`;
    const move = moves.get(key) ?? { from: before, to: after, days: 0 };
    moves.set(key, { ...move, days: move.days + 1 });
  });
  const settled = pairedDays >= PREVIEW_SETTLED_DAYS;
  if (pairedDays === 0) return { windowDays, pairedDays, state: 'no-pairs', settled, meanDifference: null, bandChanges: 0, bandMoves: [], largest: null };
  return {
    windowDays,
    pairedDays,
    state: visible || bandChanges > 0 ? 'ready' : 'no-difference',
    settled,
    meanDifference: sum / pairedDays,
    bandChanges,
    bandMoves: [...moves.values()].sort((a, b) => b.days - a.days),
    largest,
  };
}

export function recentNights(points: readonly PreviewPoint[], count: number): PreviewPoint[] {
  return points.slice(-count).reverse();
}

export function nightsWithValue(series: PreviewSeries): number {
  return series.points.filter((p) => p.inUse !== null).length;
}

import { SLOTS } from './candidates/index';
import type { CandidateMetric } from './candidates/index';
import type { ShadowDay } from './day/shadow';
import { shadowDays } from './pipeline';
import type { RecomputeOptions } from './pipeline';
import type { DayRecord, Store } from './store/types';
import type { VendorCycle, VendorData, VendorSleep } from './vendorImport';

export const PREVIEW_DAYS = 90;
export const PREVIEW_WINDOWS = [30, 90] as const;
export const PREVIEW_MIN_DAYS = 14;
export const PAIR_WINDOW_S = 3 * 3_600;

const DAY_S = 86_400;
const DAY_MS = DAY_S * 1000;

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

export interface PreviewSummary {
  windowDays: number;
  pairedDays: number;
  state: 'ready' | 'not-enough' | 'no-difference';
  neededDays: number;
  meanDifference: number | null;
  bandChanges: number;
  largest: { day: string; difference: number } | null;
}

export interface PreviewOptions extends Omit<RecomputeOptions, 'from' | 'to'> {
  metric: CandidateMetric;
  optionAlgo: string;
  nowS: number;
  reference: VendorData | null;
  onProgress?: (done: number, total: number) => void;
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
      return pairedCycle(day, vendor.cycles)?.dayStrain ?? null;
    case 'skinTemp':
      return null;
  }
}

export function dayNumber(day: string): number {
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
  let largest: PreviewSummary['largest'] = null;
  points.forEach((p, i) => {
    if (p.inUse === null || p.option === null || dayNumber(p.day) < from) return;
    const difference = p.option - p.inUse;
    pairedDays++;
    sum += difference;
    if (Math.abs(difference) >= resolution) visible = true;
    if (largest === null || Math.abs(difference) > Math.abs(largest.difference)) largest = { day: p.day, difference };
    const before = bandOf(inUse, i);
    const after = bandOf(option, i);
    if (before !== null && after !== null && before !== after) bandChanges++;
  });
  const neededDays = Math.max(0, PREVIEW_MIN_DAYS - pairedDays);
  if (neededDays > 0) return { windowDays, pairedDays, state: 'not-enough', neededDays, meanDifference: null, bandChanges: 0, largest: null };
  return {
    windowDays,
    pairedDays,
    state: visible ? 'ready' : 'no-difference',
    neededDays,
    meanDifference: sum / pairedDays,
    bandChanges,
    largest,
  };
}

export async function calculationPreview(store: Store, opts: PreviewOptions): Promise<PreviewSeries> {
  const { metric, optionAlgo, nowS, reference, onProgress, ...recompute } = opts;
  const days = await shadowDays(store, { ...recompute, from: nowS - PREVIEW_DAYS * DAY_S, to: nowS }, onProgress);
  return previewSeries(days, metric, optionAlgo, reference);
}

import { CANDIDATE_ALGO, HRV_WINDOW_S, median, respiratoryWindows, rmssdSeries, rmssdSeriesV2 } from '@openhoop/analytics';
import type { SampleRow } from '@openhoop/core';

import { localTime } from './historySamples';

export const NIGHT_STEP_S = 300;

export interface HrvPoint {
  t: number;
  ms: number;
}

export interface SkinTempPoint {
  t: number;
  c: number;
}

export interface MotionPoint {
  t: number;
  g: number;
}

export interface RespiratoryPoint {
  t: number;
  perMin: number;
}

export interface SeriesPoint {
  t: number;
  value: number;
}

type TzOffsetOf = (unixS: number) => number;

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function historyBetween(rows: readonly SampleRow[], fromS: number, toS: number): SampleRow[] {
  return rows.filter((row) => row.source === 'history' && row.t >= fromS && row.t < toS);
}

function buckets(rows: readonly SampleRow[], fromS: number, toS: number, stepS: number): Map<number, SampleRow[]> {
  const out = new Map<number, SampleRow[]>();
  for (const row of historyBetween(rows, fromS, toS)) {
    const start = fromS + Math.floor((row.t - fromS) / stepS) * stepS;
    const list = out.get(start);
    if (list === undefined) out.set(start, [row]);
    else list.push(row);
  }
  return new Map([...out.entries()].sort((a, b) => a[0] - b[0]));
}

function bucketMeans(rows: readonly SampleRow[], fromS: number, toS: number, stepS: number, pick: (row: SampleRow) => number | null, digits: number): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  for (const [t, list] of buckets(rows, fromS, toS, stepS)) {
    let sum = 0;
    let n = 0;
    for (const row of list) {
      const value = pick(row);
      if (value === null) continue;
      sum += value;
      n++;
    }
    if (n > 0) out.push({ t, value: round(sum / n, digits) });
  }
  return out;
}

export function hrvSeriesOf(rows: readonly SampleRow[], fromS: number, toS: number, chosenAlgo?: string): HrvPoint[] {
  const series = chosenAlgo === CANDIDATE_ALGO.hrvV1 ? rmssdSeries : rmssdSeriesV2;
  return series(historyBetween(rows, fromS, toS), HRV_WINDOW_S).map((p) => ({ t: p.t, ms: round(p.rmssd, 1) }));
}

export function skinTempSeriesOf(rows: readonly SampleRow[], fromS: number, toS: number, stepS: number = NIGHT_STEP_S): SkinTempPoint[] {
  return bucketMeans(rows, fromS, toS, stepS, (row) => row.skinTempC, 2).map((p) => ({ t: p.t, c: p.value }));
}

export function motionPointsOf(buckets: readonly MotionPoint[]): MotionPoint[] {
  return buckets.map((b) => ({ t: b.t, g: round(b.g, 3) }));
}

export function respiratorySeriesOf(rows: readonly SampleRow[], fromS: number, toS: number, stepS: number = NIGHT_STEP_S): RespiratoryPoint[] {
  const out: RespiratoryPoint[] = [];
  for (const [t, list] of buckets(rows, fromS, toS, stepS)) {
    const rr: number[] = [];
    for (const row of list) for (const x of row.rr) rr.push(x);
    const rates = respiratoryWindows(rr)
      .map((w) => w.breathsPerMin)
      .filter((v): v is number => v !== null);
    const value = median(rates);
    if (value !== null) out.push({ t, perMin: round(value, 1) });
  }
  return out;
}

export function beatIntervalsCsvOf(rows: readonly SampleRow[], fromS: number, toS: number, tzOffsetOf: TzOffsetOf): string {
  const lines = ['local_time,unix_s,rr_ms'];
  const ordered = historyBetween(rows, fromS, toS).sort((a, b) => a.t - b.t);
  for (const row of ordered) {
    const time = localTime(row.t, tzOffsetOf(row.t));
    for (const rr of row.rr) lines.push(`${time},${row.t},${rr}`);
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function seriesCsv(column: string, points: readonly SeriesPoint[], tzOffsetOf: TzOffsetOf): string {
  const lines = [`local_time,unix_s,${column}`, ...points.map((p) => `${localTime(p.t, tzOffsetOf(p.t))},${p.t},${p.value}`)];
  return `${lines.join('\r\n')}\r\n`;
}

export interface NightlyRow {
  day: string;
  value: number | null;
  coverage: number | null;
}

export function nightlyCsv(column: string, rows: readonly NightlyRow[]): string {
  const lines = [`day,${column},coverage`, ...rows.map((r) => `${r.day},${r.value === null ? '' : round(r.value, 2)},${r.coverage === null ? '' : round(r.coverage, 3)}`)];
  return `${lines.join('\r\n')}\r\n`;
}

export interface Period {
  from: number;
  to: number;
}

export function insidePeriods(t: number, periods: readonly Period[]): boolean {
  return periods.some((p) => t >= p.from && t < p.to);
}

export function slottedWithin(points: readonly SeriesPoint[], periods: readonly Period[], fromS: number, toS: number, stepS: number = NIGHT_STEP_S): Array<number | null> {
  const slots = slotted(
    points.filter((p) => insidePeriods(p.t, periods)),
    fromS,
    toS,
    stepS,
  );
  return slots.map((v, i) => {
    const start = fromS + i * stepS;
    return periods.some((p) => p.from < start + stepS && p.to > start) ? v : null;
  });
}

export function joinCsv(parts: readonly string[]): string {
  const [header, ...rest] = parts.map((part) => part.trimEnd().split('\r\n'));
  if (header === undefined) return '';
  const lines = [...header, ...rest.flatMap((lines) => lines.slice(1))].filter((line) => line !== '');
  return `${lines.join('\r\n')}\r\n`;
}

export function slotted(points: readonly SeriesPoint[], fromS: number, toS: number, stepS: number = NIGHT_STEP_S): Array<number | null> {
  if (toS <= fromS || stepS <= 0) return [];
  const count = Math.ceil((toS - fromS) / stepS);
  const sums = new Array<number>(count).fill(0);
  const counts = new Array<number>(count).fill(0);
  for (const p of points) {
    const slot = Math.floor((p.t - fromS) / stepS);
    if (slot < 0 || slot >= count) continue;
    sums[slot] = (sums[slot] ?? 0) + p.value;
    counts[slot] = (counts[slot] ?? 0) + 1;
  }
  return sums.map((sum, i) => ((counts[i] ?? 0) === 0 ? null : round(sum / (counts[i] ?? 1), 2)));
}

export function beatIntervalsFileName(day: string): string {
  return `openhoop-beat-intervals-${day}.csv`;
}

export function nightSeriesFileName(slug: string, day: string): string {
  return `openhoop-${slug}-${day}.csv`;
}

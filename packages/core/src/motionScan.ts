import { AUTO_SETS, findSets } from '@openhoop/analytics';
import type { FoundSet, Span } from '@openhoop/analytics';
import { accelBetween, firstMotionAt } from './signals';
import type { SqlDriver } from './store/types';

const CHUNK_S = 240;
const LEAD_S = 10;
/** A set needs a few reps before it shows, so the scan never moves past the last minute. */
const UNSETTLED_S = 60;

export interface MotionScan {
  sets: FoundSet[];
  /** Where the next scan has to start, or null when there was no motion. */
  cursor: number | null;
  /** The share of the span that has motion, 0 to 1. */
  coverage(span: Span): number;
}

export interface MotionScanOptions {
  minReps?: number;
  taken?: readonly Span[];
  closeAt?: number;
}

/** Scans stored motion in parts, so a long workout never has to be in memory at once. All times are band time. */
export async function scanMotion(driver: SqlDriver, deviceId: number, from: number, to: number, options: MotionScanOptions = {}): Promise<MotionScan> {
  const sets: FoundSet[] = [];
  const taken: Span[] = [...(options.taken ?? [])];
  const seen = new Set<number>();
  let cursor: number | null = null;
  for (let at = from; at < to; ) {
    const first = await firstMotionAt(driver, deviceId, Math.floor(at), Math.ceil(to));
    if (first === null) break;
    const start = Math.max(at, first);
    const end = Math.min(to, start + CHUNK_S);
    const last = end >= to;
    const seconds = await accelBetween(driver, deviceId, Math.floor(start - LEAD_S), Math.ceil(end));
    for (const s of seconds) seen.add(s.t);
    const scan = findSets(seconds, { taken, now: end, ...(options.minReps === undefined ? {} : { minReps: options.minReps }), ...(last && options.closeAt !== undefined ? { closeAt: options.closeAt } : {}) });
    for (const set of scan.sets) {
      if (set.end <= from) continue;
      sets.push(set);
      taken.push(set);
    }
    const reached = Math.min(end, (seconds[seconds.length - 1]?.t ?? start) + 1);
    at = scan.open?.start ?? Math.max(at, (last ? reached : end) - UNSETTLED_S);
    cursor = at;
    if (last) break;
  }
  // Started halfway a set, the next scan would take its last reps for a set of their own.
  const cut = cursor;
  const halfway = cut === null ? undefined : sets.find((set) => set.start < cut && cut < set.end + LEAD_S);
  if (halfway !== undefined) cursor = halfway.start;
  const coverage = (span: Span): number => {
    const begin = Math.floor(span.start);
    const finish = Math.max(begin + 1, Math.ceil(span.end));
    let present = 0;
    for (let t = begin; t < finish; t++) if (seen.has(t)) present += 1;
    return present / (finish - begin);
  };
  return { sets, cursor, coverage };
}

export function overlaps(a: Span, b: Span): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Where a set lies that was logged by hand and never matched to motion: it may be logged late, or just before the first rep. */
export function spanAroundDone(doneBand: number): Span {
  return { start: doneBand - AUTO_SETS.doneMatchS, end: doneBand + AUTO_SETS.doneAheadS };
}

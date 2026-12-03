import type { ActivityRow, WorkoutRecord } from '@openhoop/core';

export const OVERRIDE_MIN_SHARE = 0.5;

interface Pair {
  workout: WorkoutRecord;
  row: ActivityRow;
  exact: boolean;
  seconds: number;
}

function overlapSeconds(a: { start: number; end: number }, b: { start: number; end: number }): number {
  return Math.min(a.end, b.end) - Math.max(a.start, b.start);
}

/**
 * A stored edit or deletion belongs to the detected workout that starts at its detected start. When detection runs
 * again and moves that start, it belongs to the workout its stored span overlaps by at least half of the shorter of
 * the two. Each edit goes to one workout and each workout takes one edit: an edit before a deletion, so joining two
 * workouts never hides one the user kept, then the same start, then the larger overlap.
 */
export function matchOverrides(workouts: readonly WorkoutRecord[], rows: readonly ActivityRow[]): Map<WorkoutRecord, ActivityRow> {
  const pairs: Pair[] = [];
  for (const workout of workouts) {
    if (workout.source !== 'auto') continue;
    for (const row of rows) {
      if (row.source !== 'auto') continue;
      const exact = row.detectedStart === workout.start;
      const shorter = Math.min(workout.end - workout.start, row.end - row.start);
      const seconds = overlapSeconds(workout, row);
      if (exact || (shorter > 0 && seconds / shorter >= OVERRIDE_MIN_SHARE)) pairs.push({ workout, row, exact, seconds });
    }
  }
  const kept = (pair: Pair): number => (pair.row.deletedAt === null ? 0 : 1);
  pairs.sort((a, b) => kept(a) - kept(b) || Number(b.exact) - Number(a.exact) || b.seconds - a.seconds || a.row.id - b.row.id);
  const out = new Map<WorkoutRecord, ActivityRow>();
  const used = new Set<number>();
  for (const { workout, row } of pairs) {
    if (out.has(workout) || used.has(row.id)) continue;
    out.set(workout, row);
    used.add(row.id);
  }
  return out;
}

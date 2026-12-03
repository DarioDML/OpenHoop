import type { ActivityRow, WorkoutRecord } from '@openhoop/core';

export const OVERRIDE_MIN_SHARE = 0.5;

interface Pair {
  workout: WorkoutRecord;
  row: ActivityRow;
  seconds: number;
}

function overlapSeconds(a: { start: number; end: number }, b: { start: number; end: number }): number {
  return Math.min(a.end, b.end) - Math.max(a.start, b.start);
}

/**
 * A stored edit or deletion belongs to the detected workout that starts at its detected start. When detection runs
 * again and moves that start, it belongs to the workout its stored span overlaps by at least half of the shorter of
 * the two; each edit goes to one workout, the one it overlaps most.
 */
export function matchOverrides(workouts: readonly WorkoutRecord[], rows: readonly ActivityRow[]): Map<WorkoutRecord, ActivityRow> {
  const auto = rows.filter((r) => r.source === 'auto');
  const detected = workouts.filter((w) => w.source === 'auto');
  const out = new Map<WorkoutRecord, ActivityRow>();
  const used = new Set<number>();
  for (const workout of detected) {
    const exact = auto.find((r) => r.detectedStart === workout.start && !used.has(r.id));
    if (exact === undefined) continue;
    out.set(workout, exact);
    used.add(exact.id);
  }
  const pairs: Pair[] = [];
  for (const workout of detected) {
    if (out.has(workout)) continue;
    for (const row of auto) {
      if (used.has(row.id)) continue;
      const shorter = Math.min(workout.end - workout.start, row.end - row.start);
      const seconds = overlapSeconds(workout, row);
      if (shorter > 0 && seconds / shorter >= OVERRIDE_MIN_SHARE) pairs.push({ workout, row, seconds });
    }
  }
  pairs.sort((a, b) => b.seconds - a.seconds || a.row.id - b.row.id);
  for (const { workout, row } of pairs) {
    if (out.has(workout) || used.has(row.id)) continue;
    out.set(workout, row);
    used.add(row.id);
  }
  return out;
}

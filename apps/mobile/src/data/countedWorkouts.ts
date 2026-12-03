import type { ActivityRow, WorkoutRecord } from '@openhoop/core';

import { matchOverrides } from './overrides';

function confirmed(workouts: readonly WorkoutRecord[], activities: readonly ActivityRow[]): Set<WorkoutRecord> {
  const out = new Set<WorkoutRecord>();
  for (const [workout, row] of matchOverrides(workouts, activities)) if (row.deletedAt === null) out.add(workout);
  return out;
}

export function isPossibleWorkout(workout: WorkoutRecord, activities: readonly ActivityRow[], dayWorkouts: readonly WorkoutRecord[] = [workout]): boolean {
  return workout.possible === true && !confirmed(dayWorkouts, activities).has(workout);
}

export function countedWorkouts(workouts: readonly WorkoutRecord[], activities: readonly ActivityRow[]): WorkoutRecord[] {
  const kept = confirmed(workouts, activities);
  return workouts.filter((w) => w.possible !== true || kept.has(w));
}

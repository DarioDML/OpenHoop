import type { ActivityRow, WorkoutRecord } from '@openhoop/core';

import { matchOverrides } from './overrides';

export function isPossibleWorkout(workout: WorkoutRecord, activities: readonly ActivityRow[]): boolean {
  return workout.possible === true && !matchOverrides([workout], activities).has(workout);
}

export function countedWorkouts(workouts: readonly WorkoutRecord[], activities: readonly ActivityRow[]): WorkoutRecord[] {
  const confirmed = matchOverrides(workouts, activities);
  return workouts.filter((w) => w.possible !== true || confirmed.has(w));
}

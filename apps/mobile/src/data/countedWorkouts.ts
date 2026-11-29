import type { ActivityRow, WorkoutRecord } from '@openhoop/core';

export function isPossibleWorkout(workout: WorkoutRecord, activities: readonly ActivityRow[]): boolean {
  return workout.possible === true && !activities.some((a) => a.detectedStart === workout.start);
}

export function countedWorkouts(workouts: readonly WorkoutRecord[], activities: readonly ActivityRow[]): WorkoutRecord[] {
  return workouts.filter((w) => !isPossibleWorkout(w, activities));
}

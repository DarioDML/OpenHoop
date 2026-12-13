import { isActivityType } from '../activities';
import type { ActivityType } from '../activityDerived';

const SAME_ACTIVITY: ReadonlyMap<string, ActivityType> = new Map<string, ActivityType>([
  ['weightlifting', 'strength'],
  ['powerlifting', 'strength'],
  ['strength trainer', 'strength'],
  ['strength training', 'strength'],
  ['spin', 'cycling'],
  ['assault bike', 'cycling'],
  ['mountain biking', 'cycling'],
  ['hiking/rucking', 'hiking'],
  ['soccer', 'football'],
  ['hot yoga', 'yoga'],
]);

/** The export names activities in its own words; only names that mean the same activity are folded into ours. */
export function vendorActivityType(name: string | null): ActivityType {
  const key = (name ?? '').trim().toLowerCase();
  return isActivityType(key) ? key : (SAME_ACTIVITY.get(key) ?? 'other');
}

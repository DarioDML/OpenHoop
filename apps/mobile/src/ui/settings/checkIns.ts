import { withCheckInsShown, withProactivity, type CoachPrefs, type CoachProactivity } from '@/coach/prefs';
import type { NotificationPrefs, UserData } from '@/data/userData';
import { presetChoice, type NotificationPreset } from '@/ui/manage/notificationPresets';

type CheckInPatch = Pick<UserData, 'coach' | 'notifications'>;

export function checkInPatch(coach: CoachPrefs, notifications: NotificationPrefs, proactivity: CoachProactivity): CheckInPatch {
  return { coach: withProactivity(coach, proactivity), notifications: { ...notifications, coachCheckins: proactivity !== 'off' } };
}

export function checkInsShownPatch(coach: CoachPrefs, notifications: NotificationPrefs, on: boolean): CheckInPatch {
  return { coach: withCheckInsShown(coach, on), notifications: { ...notifications, coachCheckins: on } };
}

export function presetPatch(coach: CoachPrefs, notifications: NotificationPrefs, preset: NotificationPreset): CheckInPatch {
  const choice = presetChoice(preset);
  return { coach: withCheckInsShown(coach, choice.coachCheckins), notifications: { ...notifications, ...choice } };
}

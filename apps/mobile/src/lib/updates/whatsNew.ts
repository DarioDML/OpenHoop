import changelog from '@/data/changelog.json';

export const LAST_SEEN_VERSION_KEY = 'updates.lastSeenVersion';

const NOTES: Readonly<Record<string, string>> = changelog;

export function whatsNewDecision(lastSeen: string | null, current: string, onboardingDone: boolean): 'show' | 'silent' {
  if (lastSeen === null) return onboardingDone ? 'show' : 'silent';
  return lastSeen === current ? 'silent' : 'show';
}

export function notesFor(version: string): string | null {
  const notes = Object.prototype.hasOwnProperty.call(NOTES, version) ? NOTES[version] : undefined;
  return notes === undefined || notes === '' ? null : notes;
}

export function whatsNewOnStart(lastSeen: string | null, current: string, onboardingDone: boolean, hasNotes: boolean): { show: string | null; saveNow: boolean } {
  if (whatsNewDecision(lastSeen, current, onboardingDone) === 'show' && hasNotes) return { show: current, saveNow: false };
  return { show: null, saveNow: lastSeen !== current };
}

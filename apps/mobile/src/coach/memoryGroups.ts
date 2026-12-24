import type { CoachMemoryKind, CoachMemoryNote } from '@openhoop/core';
import { isOneOf } from '@openhoop/protocol/guards';

import type { TranslationKey } from '@/i18n';

import { MEMORY_CATEGORIES, memoryCategoryOf, type CoachPrefs, type MemoryCategory } from './prefs';

export type MemoryGroup = MemoryCategory | 'avoid' | 'correction' | 'note';
export type MemorySection = 'profile' | 'correction' | 'note';

export const MEMORY_SECTIONS: readonly MemorySection[] = ['profile', 'correction', 'note'];

export const PROFILE_GROUPS: readonly MemoryGroup[] = ['injuries', 'avoid', 'goals', 'lifestyle', 'preferences', 'events', 'other'];

export const ALL_GROUPS: readonly MemoryGroup[] = [...PROFILE_GROUPS, 'correction', 'note'];

export function groupLabel(group: MemoryGroup): TranslationKey {
  if (group === 'avoid') return 'coach.memory.group.avoid';
  if (group === 'correction') return 'coach.memory.section.correction';
  if (group === 'note') return 'coach.memory.section.note';
  return `coach.memory.cat.${group}`;
}

function isCategory(group: MemoryGroup): group is MemoryCategory {
  return isOneOf(MEMORY_CATEGORIES, group);
}

export function categoryOfGroup(group: MemoryGroup): MemoryCategory | null {
  return isCategory(group) ? group : null;
}

export function kindOfGroup(group: MemoryGroup): CoachMemoryKind {
  return isCategory(group) ? 'profile' : group;
}

export function groupOf(prefs: CoachPrefs, note: CoachMemoryNote): MemoryGroup {
  return note.kind === 'profile' ? memoryCategoryOf(prefs, note) : note.kind;
}

export function notesNewestFirst(memory: readonly CoachMemoryNote[]): CoachMemoryNote[] {
  return memory.filter((note) => note.kind === 'note').sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
}

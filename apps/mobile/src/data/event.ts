import { parseIsoDate } from '@/lib/dates';
import { isRecord, type Json } from '@/lib/json';

import { daysBetween } from './cycle';

export const EVENT_NAME_MAX = 60;
export const EVENT_GOAL_MAX = 120;

export interface TrainingEvent {
  name: string;
  date: string;
  goal: string | null;
}

export type EventStatus = { kind: 'none' } | { kind: 'upcoming'; event: TrainingEvent; daysLeft: number } | { kind: 'finished'; event: TrainingEvent };

function textWithin(value: Json | undefined, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' || trimmed.length > maxLength ? null : trimmed;
}

export function parseEvent(value: Json | undefined): TrainingEvent | null {
  if (!isRecord(value)) return null;
  const name = textWithin(value.name, EVENT_NAME_MAX);
  const date = typeof value.date === 'string' && parseIsoDate(value.date) !== null ? value.date : null;
  if (name === null || date === null) return null;
  return { name, date, goal: textWithin(value.goal, EVENT_GOAL_MAX) };
}

export function eventStatus(event: TrainingEvent | null, today: string): EventStatus {
  if (event === null) return { kind: 'none' };
  const daysLeft = daysBetween(today, event.date);
  return daysLeft < 0 ? { kind: 'finished', event } : { kind: 'upcoming', event, daysLeft };
}

import { DIGEST_HORIZON_DAYS, localDay, type YearStoryFact } from '@/lib/notificationPlan';

import { buildYearStory } from './buildYearStory';
import { LOOK_BACK, type LookBackInput } from './types';

function windowStart(year: number): Date {
  return new Date(year, LOOK_BACK.ready.month - 1, LOOK_BACK.ready.day - DIGEST_HORIZON_DAYS);
}

function windowEnd(year: number): Date {
  return new Date(year + 1, LOOK_BACK.until.month - 1, LOOK_BACK.until.day + 1);
}

function storyYear(now: Date): number | null {
  const year = now.getFullYear();
  if (now.getTime() >= windowStart(year).getTime()) return year;
  if (now.getTime() < windowEnd(year - 1).getTime()) return year - 1;
  return null;
}

export function inYearStoryWindow(now: Date): boolean {
  return storyYear(now) !== null;
}

export function yearStoryFact(input: LookBackInput, now: Date): YearStoryFact | null {
  const year = storyYear(now);
  if (year === null) return null;
  const story = buildYearStory(input, year, localDay(now));
  if (story === null) return null;
  const opening = story.slides.find((slide) => slide.kind === 'shortOpening');
  const days = story.short && opening?.kind === 'shortOpening' ? opening.spanDays : story.measured;
  return { year, slides: story.slides.length, days, short: story.short };
}

export async function loadYearStoryFact(now: Date, on: boolean, load: () => Promise<LookBackInput>): Promise<YearStoryFact | null> {
  if (!on || !inYearStoryWindow(now)) return null;
  try {
    return yearStoryFact(await load(), now);
  } catch {
    return null;
  }
}

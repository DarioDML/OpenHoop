import { DIGEST_HORIZON_DAYS, localDay, planAlerts, type Alert, type PlanInput, type YearStoryAnswer, type YearStoryFact } from '@/lib/notificationPlan';

import { buildYearStory } from './buildYearStory';
import { LOOK_BACK, type LookBackInput } from './types';

export const YEAR_STORY_LOAD_LIMIT_MS = 10_000;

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

function afterLimit(): { promise: Promise<'late'>; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const promise = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), YEAR_STORY_LOAD_LIMIT_MS);
  });
  return {
    promise,
    cancel: () => {
      if (timer !== null) clearTimeout(timer);
    },
  };
}

export async function yearStoryAnswer(now: Date, on: boolean, load: () => Promise<LookBackInput>): Promise<YearStoryAnswer> {
  if (!on || !inYearStoryWindow(now)) return { state: 'none' };
  const limit = afterLimit();
  try {
    const input = await Promise.race([load(), limit.promise]);
    if (input === 'late') return { state: 'unknown' };
    const fact = yearStoryFact(input, now);
    return fact === null ? { state: 'none' } : { state: 'fact', fact };
  } catch {
    return { state: 'unknown' };
  } finally {
    limit.cancel();
  }
}

export async function planAlertsWithYearStory(input: Omit<PlanInput, 'yearStory'>, storyOn: boolean, load: () => Promise<LookBackInput>): Promise<Alert[]> {
  const wanted = storyOn && input.prefs.enabled && input.prefs.yearStoryReady !== false;
  return planAlerts({ ...input, yearStory: await yearStoryAnswer(input.now, wanted, load) });
}

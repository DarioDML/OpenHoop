import type { StrengthSession } from '@openhoop/core';

import { monthDials, yearPeriod } from './periods';
import { longestMeasuredRun, recordsSlide, runSlide, type MeasuredRun } from './records';
import { nightsSlide, sessionsSlide, weeksSlide } from './shortSlides';
import { bedtimeSlide, closeSlide, compareSlide, hrvSlide, loadSlide, openingSlide, otherWaySlide, shortOpeningSlide, sleepSlide, sourceMix, strengthSlide, trainingSlide } from './slides';
import { LOOK_BACK, type LookBackInput, type ShareFact, type Slide, type Story, type StorySession, type StoryDay } from './types';

interface StoryContext {
  input: LookBackInput;
  today: string;
  firstDay: string;
  until: string;
  run: MeasuredRun | null;
  year: number;
  days: readonly StoryDay[];
  measured: readonly StoryDay[];
  sessions: readonly StorySession[];
  strength: readonly StrengthSession[];
}

function fullSlides(context: StoryContext): Array<Slide | null> {
  return [sleepSlide(context.measured), bedtimeSlide(context.measured), trainingSlide(context.sessions, context.measured, context.year), strengthSlide(context.strength, context.year), loadSlide(context.measured), hrvSlide(context.measured), otherWaySlide(context.measured, context.sessions), runSlide(context.run), recordsSlide(context.input, context.year), compareSlide(context.input, context.year, context.today)];
}

function shortSlides(context: StoryContext): Array<Slide | null> {
  return [nightsSlide(context.days, context.firstDay, context.until), weeksSlide(context.measured, context.firstDay, context.until), sessionsSlide(context.sessions, context.strength, context.year)];
}

function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function storyFacts(slides: readonly Slide[]): ShareFact[] {
  const find = <K extends Slide['kind']>(kind: K): Extract<Slide, { kind: K }> | undefined => slides.find((slide): slide is Extract<Slide, { kind: K }> => slide.kind === kind);
  const training = find('training');
  const sessions = find('sessions');
  const strength = find('strength');
  const run = find('run');
  const sleep = find('sleep');
  const nights = find('nights');
  const hrv = find('hrv');
  const facts: ShareFact[] = [];
  if (training !== undefined) facts.push({ kind: 'trainingTime', seconds: training.totalS });
  else if (sessions !== undefined) facts.push({ kind: 'trainingTime', seconds: sessions.kinds.reduce((sum, k) => sum + k.seconds, 0) });
  if (strength !== undefined) facts.push({ kind: 'strengthSets', sets: strength.sets });
  else if (sessions !== undefined && sessions.strengthSets > 0) facts.push({ kind: 'strengthSets', sets: sessions.strengthSets });
  if (run !== undefined) facts.push({ kind: 'longestRun', days: run.days, first: run.first, last: run.last });
  if (sleep !== undefined) facts.push({ kind: 'sleepPerNight', seconds: sleep.meanS });
  else if (nights !== undefined) facts.push({ kind: 'sleepPerNight', seconds: nights.meanS });
  if (hrv !== undefined) facts.push({ kind: 'hrvChange', deltaMs: hrv.last.value - hrv.first.value });
  return facts;
}

export function storyYears(input: LookBackInput, today: string): number[] {
  const counts = new Map<number, number>();
  for (const day of input.days) {
    if (!day.measured || day.day > today) continue;
    const year = Number(day.day.slice(0, 4));
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= LOOK_BACK.minStoryDays)
    .map(([year]) => year)
    .sort((a, b) => b - a);
}

export function buildYearStory(input: LookBackInput, year: number, today: string): Story | null {
  const period = yearPeriod(year, today);
  const inYear = input.days.filter((d) => d.day >= period.first && d.day <= period.last);
  const measured = inYear.filter((d) => d.measured);
  const firstMeasured = measured[0];
  if (firstMeasured === undefined || measured.length < LOOK_BACK.minStoryDays) return null;
  const firstDay = firstMeasured.day;
  const lastDay = period.last;
  const until = measured[measured.length - 1]?.day ?? lastDay;
  const short = new Set(measured.map((d) => monthOf(d.day))).size < LOOK_BACK.minFullMonths;
  const run = longestMeasuredRun(inYear, year);
  const context: StoryContext = {
    input,
    today,
    firstDay,
    until,
    run,
    year,
    days: inYear,
    measured,
    sessions: input.sessions.filter((s) => s.day >= period.first && s.day <= period.last),
    strength: input.strength.filter((s) => s.day >= period.first && s.day <= period.last),
  };
  const body = (short ? shortSlides(context) : fullSlides(context)).filter((slide): slide is Slide => slide !== null);
  const total = body.length + 2;
  const opening = short ? shortOpeningSlide(measured, firstDay, until, total) : openingSlide(measured, period.days);
  const slides = [opening, ...body, closeSlide(measured.length, total, short)];
  return {
    year,
    short,
    slides,
    dials: monthDials(inYear, year, firstDay, lastDay, short ? null : run),
    facts: storyFacts(slides),
    measured: measured.length,
    firstDay,
    lastDay,
    source: sourceMix(measured),
  };
}

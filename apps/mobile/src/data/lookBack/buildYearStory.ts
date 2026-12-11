import type { StrengthSession } from '@openhoop/core';

import { dayCount, monthDials, yearPeriod } from './periods';
import { longestMeasuredRun, recordsSlide, runSlide, type MeasuredRun } from './records';
import { nightsSlide, sessionsSlide, weeksSlide } from './shortSlides';
import { bedtimeSlide, closeSlide, compareSlide, hrvSlide, loadSlide, openingSlide, otherWaySlide, shortOpeningSlide, sleepSlide, sourceMix, strengthSlide, trainingSlide } from './slides';
import { LOOK_BACK, type LookBackInput, type Slide, type Story, type StorySession, type StoryDay } from './types';

interface StoryContext {
  input: LookBackInput;
  today: string;
  firstDay: string;
  lastDay: string;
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
  return [nightsSlide(context.days, context.firstDay, context.lastDay), weeksSlide(context.measured, context.firstDay, context.lastDay), sessionsSlide(context.sessions, context.strength, context.year)];
}

function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function storyYears(input: LookBackInput, today: string): number[] {
  const years = new Set<number>();
  for (const day of input.days) {
    if (day.measured && day.day <= today) years.add(Number(day.day.slice(0, 4)));
  }
  return [...years].sort((a, b) => b - a);
}

export function buildYearStory(input: LookBackInput, year: number, today: string): Story | null {
  const period = yearPeriod(year, today);
  const inYear = input.days.filter((d) => d.day >= period.first && d.day <= period.last);
  const measured = inYear.filter((d) => d.measured);
  const firstMeasured = measured[0];
  if (firstMeasured === undefined || measured.length < LOOK_BACK.minStoryDays) return null;
  const firstDay = firstMeasured.day;
  const lastDay = period.last;
  const short = new Set(measured.map((d) => monthOf(d.day))).size < LOOK_BACK.minFullMonths;
  const run = longestMeasuredRun(inYear, year);
  const context: StoryContext = {
    input,
    today,
    firstDay,
    lastDay,
    run,
    year,
    days: inYear,
    measured,
    sessions: input.sessions.filter((s) => s.day >= period.first && s.day <= period.last),
    strength: input.strength.filter((s) => s.day >= period.first && s.day <= period.last),
  };
  const body = (short ? shortSlides(context) : fullSlides(context)).filter((slide): slide is Slide => slide !== null);
  const total = body.length + 2;
  const opening = short ? shortOpeningSlide(measured, firstDay, dayCount(firstDay, lastDay), total) : openingSlide(measured, period.days);
  return {
    year,
    short,
    slides: [opening, ...body, closeSlide(measured.length, total, short)],
    dials: monthDials(inYear, year, firstDay, lastDay, short ? null : run),
    facts: [],
    measured: measured.length,
    firstDay,
    lastDay,
    source: sourceMix(measured),
  };
}

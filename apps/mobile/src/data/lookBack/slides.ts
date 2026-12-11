import { clockFromNoon } from '../periodReport';
import { firstLastMonths, medianOf, monthlyMeans } from './periods';
import { LOOK_BACK, type Slide, type SourceMix, type StoryDay } from './types';

export function sourceMix(days: readonly StoryDay[]): SourceMix {
  const band = days.some((d) => d.source === 'band');
  const imported = days.some((d) => d.source === 'imported');
  if (band && imported) return 'both';
  return imported ? 'imported' : 'band';
}

export function openingSlide(measured: readonly StoryDay[], periodDays: number): Slide {
  return { kind: 'opening', measured: measured.length, periodDays, source: sourceMix(measured) };
}

export function shortOpeningSlide(measured: readonly StoryDay[], since: string, spanDays: number, slides: number): Slide {
  return { kind: 'shortOpening', spanDays, since, measured: measured.length, slides };
}

export function closeSlide(measured: number, slides: number, short: boolean): Slide {
  return { kind: 'close', measured, slides, short };
}

const BED_ROUND_MIN = 5;

export function sleepSlide(days: readonly StoryDay[]): Slide | null {
  const nights = days.flatMap((d) => (d.asleepS === null ? [] : [d.asleepS]));
  if (nights.length === 0) return null;
  const totalS = nights.reduce((sum, v) => sum + v, 0);
  const months = monthlyMeans(days, (d) => d.asleepS);
  let longestMonth = 1;
  let best = -1;
  months.forEach((value, index) => {
    if (value !== null && value > best) {
      best = value;
      longestMonth = index + 1;
    }
  });
  return { kind: 'sleep', totalS, nights: nights.length, meanS: totalS / nights.length, months, longestMonth };
}

export function bedtimeSlide(days: readonly StoryDay[]): Slide | null {
  const points = days.flatMap((d) => (d.bedFromNoonMin === null ? [] : [{ day: d.day, fromNoonMin: d.bedFromNoonMin }]));
  if (points.length < LOOK_BACK.minMonthNights) return null;
  const medianMin = clockFromNoon(Math.round(medianOf(points.map((p) => p.fromNoonMin))));
  const moved = firstLastMonths(days, (d) => d.bedFromNoonMin, LOOK_BACK.minMonthNights, medianOf);
  const shift = moved === null ? null : { first: moved.first.month, last: moved.last.month, minutes: Math.round((moved.last.value - moved.first.value) / BED_ROUND_MIN) * BED_ROUND_MIN };
  return { kind: 'bedtime', medianMin, points, shift };
}

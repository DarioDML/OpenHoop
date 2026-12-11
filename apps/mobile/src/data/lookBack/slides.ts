import type { Slide, SourceMix, StoryDay } from './types';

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

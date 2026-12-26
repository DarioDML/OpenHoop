import { LOAD_DISPLAY_MAX, LOAD_MAX, toDisplayLoadOrNull } from '@openhoop/analytics';

import type { Language } from '@/data/types';

import { formatNumber } from './format';

export { LOAD_DISPLAY_MAX, toDisplayLoadOrNull };

export function toDisplayLoad(load: number): number {
  return toDisplayLoadOrNull(load) ?? 0;
}

export function scaleLoadDifference(difference: number): number {
  return (difference * LOAD_DISPLAY_MAX) / LOAD_MAX;
}

export function formatLoad(load: number | null, language: Language): string {
  const shown = toDisplayLoadOrNull(load);
  return shown === null ? '–' : formatNumber(shown, 0, language);
}

export function displayLoadRange(low: number, high: number): { low: number; high: number } {
  return { low: toDisplayLoad(low), high: toDisplayLoad(high) };
}

export function displayLoadThreshold(threshold: number): number {
  return toDisplayLoad(threshold);
}

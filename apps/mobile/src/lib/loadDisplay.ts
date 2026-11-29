import { LOAD_MAX } from '@openhoop/analytics';

import type { Language } from '@/data/types';

import { formatNumber } from './format';

export const LOAD_DISPLAY_MAX = 100;

export function toDisplayLoad(load: number): number {
  if (!Number.isFinite(load)) return 0;
  return Math.min(LOAD_DISPLAY_MAX, Math.max(0, Math.round((load * LOAD_DISPLAY_MAX) / LOAD_MAX)));
}

export function scaleLoadDifference(difference: number): number {
  return (difference * LOAD_DISPLAY_MAX) / LOAD_MAX;
}

export function toDisplayLoadOrNull(load: number | null): number | null {
  return load === null || !Number.isFinite(load) ? null : toDisplayLoad(load);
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

import type { DayRecord } from '@openhoop/core';
import { isOneOf } from '@openhoop/protocol/guards';

import { metricValue } from '@/data/derived';
import type { StealthMetric } from '@/data/stealth';
import type { TermId } from '@/data/terms';
import type { ParityLevel } from '@/data/types';
import type { TranslationKey } from '@/i18n';
import { toDisplayLoad } from '@/lib/loadDisplay';
import { PARITY } from '@/ui/parity';

export const COACH_METRICS = ['readiness', 'sleepScore', 'load', 'hrv', 'restingHr'] as const;
export type CoachMetric = (typeof COACH_METRICS)[number];

export interface CoachMetricSpec {
  term: TermId;
  unitKey: TranslationKey | null;
  decimals: number;
  level: ParityLevel;
  range: string;
}

export const COACH_METRIC_SPECS: Readonly<Record<CoachMetric, CoachMetricSpec>> = {
  readiness: { term: 'readiness', unitKey: null, decimals: 0, level: PARITY.readiness, range: '0-100' },
  sleepScore: { term: 'sleepScore', unitKey: null, decimals: 0, level: PARITY.sleepScore, range: '0-100' },
  load: { term: 'load', unitKey: null, decimals: 0, level: PARITY.load, range: '0-100' },
  hrv: { term: 'hrv', unitKey: 'unit.ms', decimals: 0, level: PARITY.hrv, range: 'ms' },
  restingHr: { term: 'restingHr', unitKey: 'unit.bpm', decimals: 0, level: PARITY.restingHr, range: 'bpm' },
};

/** The coach columns Stealth mode leaves in: hidden scores never reach the prompt or the reply chips. */
export function shownCoachMetrics(hidden: readonly StealthMetric[]): CoachMetric[] {
  return COACH_METRICS.filter((metric) => !isOneOf(hidden, metric));
}

export function isCoachMetric(value: string): value is CoachMetric {
  return isOneOf(COACH_METRICS, value);
}

export function coachMetricValue(day: DayRecord, metric: CoachMetric): number | null {
  const value = metricValue(day, metric);
  return value !== null && Number.isFinite(value) ? value : null;
}

export function coachShownValue(metric: CoachMetric, value: number): number {
  return metric === 'load' ? toDisplayLoad(value) : value;
}

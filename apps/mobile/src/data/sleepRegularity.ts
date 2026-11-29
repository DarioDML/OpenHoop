import { sleepRegularityDaysNeeded, type SleepStateRun } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';
import { regularityRuns, regularityWindowEnd } from '@openhoop/core/regularity';

export type RegularityView = { value: number } | { reason: string; daysNeeded: number | null };

const BUILDING_REASONS: readonly string[] = ['needs-history', 'low-coverage'];

export function regularityInputs(days: readonly DayRecord[], index: number): { runs: SleepStateRun[]; windowEnd: number } | null {
  const day = days[index];
  if (day === undefined) return null;
  const windowEnd = regularityWindowEnd(day.start, day.sleep.periods);
  return { runs: regularityRuns(days.slice(0, index), day.sleep.stateRuns ?? [], windowEnd), windowEnd };
}

export function regularityView(days: readonly DayRecord[], index: number): RegularityView {
  const stored = days[index]?.sleep.regularity;
  if (stored === undefined) return { reason: 'no-data', daysNeeded: null };
  if (stored.value !== null) return { value: stored.value };
  const reason = stored.reason ?? 'no-data';
  const inputs = BUILDING_REASONS.includes(reason) ? regularityInputs(days, index) : null;
  return { reason, daysNeeded: inputs === null ? null : sleepRegularityDaysNeeded(inputs.runs, inputs.windowEnd) };
}

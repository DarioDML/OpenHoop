import type { DayRecord } from '@openhoop/core';

import type { HeartRatePoint } from './types';

const STEP_BPM = 10;
const MARGIN_BPM = 2;
const MIN_STEPS = 2;

export interface HeartRateScale {
  low: number;
  high: number;
  ticks: number[];
}

export interface NightHeartRate {
  lowest: HeartRatePoint | null;
  average: number | null;
  highest: number | null;
  scale: HeartRateScale | null;
}

function scaleOf(values: readonly number[]): HeartRateScale {
  const low = Math.floor((Math.min(...values) - MARGIN_BPM) / STEP_BPM) * STEP_BPM;
  const top = Math.ceil((Math.max(...values) + MARGIN_BPM) / STEP_BPM) * STEP_BPM;
  const high = Math.max(top, low + MIN_STEPS * STEP_BPM);
  const ticks: number[] = [];
  for (let tick = low; tick <= high; tick += STEP_BPM) ticks.push(tick);
  return { low, high, ticks };
}

export function nightHeartRate(points: readonly HeartRatePoint[], evening: number | null): NightHeartRate {
  const first = points[0];
  if (first === undefined) return { lowest: null, average: null, highest: null, scale: null };
  let lowest = first;
  let highest = first.hr;
  let sum = 0;
  for (const point of points) {
    if (point.hr < lowest.hr) lowest = point;
    if (point.hr > highest) highest = point.hr;
    sum += point.hr;
  }
  const values = evening === null ? [lowest.hr, highest] : [lowest.hr, highest, evening];
  return { lowest, average: sum / points.length, highest, scale: scaleOf(values) };
}

export function eveningAwakeHr(days: readonly DayRecord[], day: DayRecord): number | null {
  const before = days.find((d) => d.end === day.start);
  return before?.heartRate.awakeAvg ?? null;
}

export function eveningMissingReason(days: readonly DayRecord[], day: DayRecord): 'needs-history' | 'low-coverage' {
  return days.some((d) => d.end === day.start) ? 'low-coverage' : 'needs-history';
}

export function sleepingAverage(evening: number | null, dipPct: number | null, chartMean: number | null): number | null {
  if (evening !== null && dipPct !== null) return evening * (1 - dipPct / 100);
  return chartMean;
}

import { SRI_WINDOW_DAYS } from '@openhoop/analytics';
import type { SleepStateRun } from '@openhoop/analytics';
import type { DayRecord, SleepPeriodRecord } from '../store/types';

const DAY_S = 86_400;
const RUNS_SPAN_S = (SRI_WINDOW_DAYS + 1) * DAY_S;

export function regularityWindowEnd(start: number, periods: readonly Pick<SleepPeriodRecord, 'offset' | 'nap'>[]): number {
  const offsets = periods.filter((p) => !p.nap).map((p) => p.offset);
  return offsets.length === 0 ? start : Math.max(...offsets) + 1;
}

export function regularityRuns(history: readonly Pick<DayRecord, 'end' | 'sleep'>[], today: readonly SleepStateRun[], windowEnd: number): SleepStateRun[] {
  const from = windowEnd - RUNS_SPAN_S;
  const earlier: SleepStateRun[][] = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (h === undefined || h.end <= from) break;
    earlier.push(h.sleep.stateRuns ?? []);
  }
  return [...earlier.reverse().flat(), ...today];
}

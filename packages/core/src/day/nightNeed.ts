import type { DayRecord } from '../store/types';

export interface NightNeedInputs {
  debtMs: number;
  load: number;
  napMs: number;
}

export function nextNightNeedInputs(day: DayRecord | null): NightNeedInputs {
  if (day === null) return { debtMs: 0, load: 0, napMs: 0 };
  return {
    debtMs: day.sleep.debt.value === null ? 0 : Math.round(day.sleep.debt.value * 1000),
    load: day.load.value ?? 0,
    napMs: day.sleep.periods.reduce((sum, p) => (p.nap ? sum + p.asleepS * 1000 : sum), 0),
  };
}

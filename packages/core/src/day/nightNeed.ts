import type { DayRecord } from '../store/types';

const DAY_MS = 86_400_000;
const CARRY_OVER_DAYS = 2;

export interface NightNeedInputs {
  debtMs: number;
  load: number;
  napMs: number;
}

/** The stored day whose debt, Load and naps count for the night that ends on `day`. One day without the band is bridged; after a longer break nothing carries over. */
export function carryOverDay(previous: DayRecord | null, day: string): DayRecord | null {
  if (previous === null) return null;
  const days = (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${previous.day}T00:00:00Z`)) / DAY_MS;
  return days <= CARRY_OVER_DAYS ? previous : null;
}

export function nextNightNeedInputs(day: DayRecord | null): NightNeedInputs {
  if (day === null) return { debtMs: 0, load: 0, napMs: 0 };
  return {
    debtMs: day.sleep.debt.value === null ? 0 : Math.round(day.sleep.debt.value * 1000),
    load: day.load.value ?? 0,
    napMs: day.sleep.periods.reduce((sum, p) => (p.nap ? sum + p.asleepS * 1000 : sum), 0),
  };
}

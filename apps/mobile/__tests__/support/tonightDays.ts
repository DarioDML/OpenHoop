import { sleepNeedMs } from '@openhoop/analytics';
import type { DayRecord, Derived } from '@openhoop/core';

import { formatHm } from '@/data/dailyDerived';
import { createFixtureDays } from '@/data/fixtureSource';

import { FIXTURE_NOW } from './appData';

export const LAST_NIGHT_NEED_S = 7 * 3600 + 45 * 60;
const DEBT_S = 420;
const LOAD = 2.5;
export const TONIGHT_NEED_S = sleepNeedMs({ debtMs: DEBT_S * 1000, load: LOAD, napMs: 0 }) / 1000;
export const LAST_NIGHT_HM = formatHm(LAST_NIGHT_NEED_S);
export const TONIGHT_HM = formatHm(TONIGHT_NEED_S);

function derived(value: number): Derived {
  return { value, reason: null, coverage: 1, algo: 'test@1' };
}

export function tonightDays(): DayRecord[] {
  const days = createFixtureDays(FIXTURE_NOW);
  const last = days[days.length - 1];
  if (last === undefined) throw new Error('no fixture day');
  const today: DayRecord = {
    ...last,
    load: derived(LOAD),
    loadSoFar: null,
    sleep: { ...last.sleep, need: derived(LAST_NIGHT_NEED_S), debt: derived(DEBT_S), periods: last.sleep.periods.filter((p) => !p.nap) },
  };
  return [...days.slice(0, -1), today];
}

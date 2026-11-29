import { sleepRegularity, type SleepStateRun } from '@openhoop/analytics';
import type { DayRecord, Derived, SleepPeriodRecord } from '@openhoop/core';
import { regularityRuns, regularityWindowEnd } from '@openhoop/core/regularity';

import { createFixtureDays } from '@/data/fixtureSource';

import { FIXTURE_NOW } from './appData';

const HOUR_S = 3_600;
const MINUTE_S = 60;

export interface RegularityWeek {
  count?: number;
  missing?: readonly number[];
  lateNightH?: Readonly<Record<number, number>>;
  napAtH?: Readonly<Record<number, number>>;
}

function derivedOf(outcome: ReturnType<typeof sleepRegularity>): Derived {
  return outcome.ok
    ? { value: outcome.value, reason: null, coverage: outcome.coverage, algo: outcome.algo }
    : { value: null, reason: outcome.reason, coverage: null, algo: outcome.algo };
}

function runsFrom(start: number, end: number, asleepAt: (t: number) => boolean): SleepStateRun[] {
  const runs: [number, number, 0 | 1][] = [];
  for (let t = Math.ceil(start / MINUTE_S) * MINUTE_S; t < end; t += MINUTE_S) {
    const s: 0 | 1 = asleepAt(t) ? 1 : 0;
    const last = runs[runs.length - 1];
    if (last !== undefined && last[1] === t && last[2] === s) last[1] = t + MINUTE_S;
    else runs.push([t, t + MINUTE_S, s]);
  }
  return runs;
}

export function regularityDays(week: RegularityWeek = {}): DayRecord[] {
  const base = createFixtureDays(FIXTURE_NOW);
  const days = base.slice(base.length - (week.count ?? 14));
  const periodsOf = (i: number, day: DayRecord): SleepPeriodRecord[] => {
    const onset = day.start - HOUR_S + (week.lateNightH?.[i] ?? 0) * HOUR_S;
    const offset = day.start + 7 * HOUR_S - 1;
    const main: SleepPeriodRecord = { onset, offset, asleepS: offset - onset + 1, inBedS: offset - onset + 1, nap: false, source: 'detected', editId: null };
    const napH = week.napAtH?.[i];
    if (napH === undefined) return [main];
    const napOnset = day.start + napH * HOUR_S;
    return [main, { onset: napOnset, offset: napOnset + 2_399, asleepS: 2_400, inBedS: 2_400, nap: true, source: 'detected', editId: null }];
  };
  const periods = days.map((d, i) => periodsOf(i, d));
  const all = periods.flat();
  const asleepAt = (t: number): boolean => all.some((p) => t >= p.onset && t <= p.offset);
  const out: DayRecord[] = [];
  days.forEach((d, i) => {
    const own = periods[i] ?? [];
    const start = own[0]?.onset ?? d.start;
    const end = (periods[i + 1]?.[0]?.onset ?? d.start + 86_400 - HOUR_S);
    const stateRuns = week.missing?.includes(i) === true ? [] : runsFrom(start, end, asleepAt);
    const windowEnd = regularityWindowEnd(start, own);
    const regularity = derivedOf(sleepRegularity(regularityRuns(out, stateRuns, windowEnd), windowEnd));
    out.push({ ...d, start, end, sleep: { ...d.sleep, periods: own, stateRuns, regularity } });
  });
  return out;
}

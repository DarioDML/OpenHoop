import type { SleepStateRun } from '@openhoop/analytics';
import type { DayRecord, SleepPeriodRecord } from '@openhoop/core';

import { addDays } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';

import { FIXTURE_NOW } from './appData';

export interface StandOutValues {
  restingHr: number;
  hrv: number;
  respiratoryRate: number;
  skinTemp: number;
  spo2: number;
  asleepH: number;
  steps: number;
  load: number;
}

export const USUAL: StandOutValues = { restingHr: 50, hrv: 60, respiratoryRate: 14, skinTemp: 33, spo2: 97, asleepH: 7.5, steps: 8000, load: 8 };
export const SPREAD: StandOutValues = { restingHr: 2, hrv: 6, respiratoryRate: 0.5, skinTemp: 0.3, spo2: 1, asleepH: 0.5, steps: 1500, load: 1.5 };

export const FIRST_DAY = '2026-01-01';
export const HOUR_S = 3_600;
const ONSET_HOUR = -1;
const WAKE_HOUR = 7;

function template(): DayRecord {
  const base = createFixtureDays(FIXTURE_NOW)[10];
  if (base === undefined) throw new Error('the fixture has no day 10');
  return base;
}

const TEMPLATE = template();

/** The hour of the day in seconds since the epoch; hours below 0 lie on the evening before. */
export function clock(day: string, hour: number): number {
  return Date.parse(`${day}T00:00:00Z`) / 1000 + hour * HOUR_S;
}

/** What the band recorded, in hours of the day: asleep from 23:00 to 07:00, awake until 23:00. */
export interface Recording {
  wake: number;
  /** Hours the band recorded, each `[from, to]`; by default all of them. */
  recorded: readonly (readonly [number, number])[];
  /** When the last sample was taken; by default the start of the next night. */
  end: number;
}

const FULL: Recording = { wake: WAKE_HOUR, recorded: [[ONSET_HOUR, 24 + ONSET_HOUR]], end: 24 + ONSET_HOUR };

function runsOf(day: string, { wake, recorded, end }: Recording): SleepStateRun[] {
  return recorded.flatMap(([from, to]) => {
    const until = Math.min(to, end);
    const pieces: SleepStateRun[] = [];
    if (from < Math.min(wake, until)) pieces.push([clock(day, from), clock(day, Math.min(wake, until)), 1]);
    if (Math.max(from, wake) < until) pieces.push([clock(day, Math.max(from, wake)), clock(day, until), 0]);
    return pieces;
  });
}

export function standOutDay(day: string, values: Partial<StandOutValues> = {}, over: Partial<DayRecord> = {}, recording: Partial<Recording> = {}): DayRecord {
  const v = { ...USUAL, ...values };
  const rec = { ...FULL, ...recording };
  const main: SleepPeriodRecord = {
    onset: clock(day, ONSET_HOUR),
    offset: clock(day, rec.wake) - 1,
    asleepS: Math.round(v.asleepH * HOUR_S),
    inBedS: (rec.wake - ONSET_HOUR) * HOUR_S,
    nap: false,
    source: 'detected',
    editId: null,
  };
  return {
    ...TEMPLATE,
    day,
    start: clock(day, ONSET_HOUR),
    end: clock(day, rec.end),
    tzOffsetS: 0,
    flags: [],
    sleep: { ...TEMPLATE.sleep, periods: [main], asleepS: main.asleepS, stateRuns: runsOf(day, rec) },
    restingHr: { ...TEMPLATE.restingHr, value: v.restingHr, reason: null },
    hrv: { ...TEMPLATE.hrv, value: v.hrv, reason: null, coverage: 0.9 },
    respiratoryRate: { ...TEMPLATE.respiratoryRate, value: v.respiratoryRate, reason: null },
    skinTempC: { ...TEMPLATE.skinTempC, value: v.skinTemp, reason: null },
    spo2: { ...TEMPLATE.spo2, value: v.spo2, reason: null },
    load: { ...TEMPLATE.load, value: v.load, reason: null },
    steps: Math.round(v.steps),
    ...over,
  };
}

/** Days that step evenly around the usual values. The band was not yet recording before the first night, so that one is never compared. */
export function usualDays(count: number, first = FIRST_DAY): DayRecord[] {
  return Array.from({ length: count }, (_, i) => {
    const side = i % 2 === 0 ? 1 : -1;
    return standOutDay(addDays(first, i), {
      restingHr: USUAL.restingHr + side * SPREAD.restingHr,
      hrv: USUAL.hrv - side * SPREAD.hrv,
      respiratoryRate: USUAL.respiratoryRate + side * SPREAD.respiratoryRate,
      skinTemp: USUAL.skinTemp + side * SPREAD.skinTemp,
      spo2: USUAL.spo2 + side * SPREAD.spo2,
      asleepH: USUAL.asleepH + side * SPREAD.asleepH,
      steps: USUAL.steps + side * SPREAD.steps,
      load: USUAL.load + side * SPREAD.load,
    });
  });
}

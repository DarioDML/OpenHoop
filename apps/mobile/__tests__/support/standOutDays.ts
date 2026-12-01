import type { DayRecord } from '@openhoop/core';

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
export const SPREAD: StandOutValues = { restingHr: 2, hrv: 6, respiratoryRate: 0.5, skinTemp: 0.3, spo2: 1, asleepH: 0.5, steps: 1500, load: 3 };

export const FIRST_DAY = '2026-01-01';

function template(): DayRecord {
  const base = createFixtureDays(FIXTURE_NOW)[10];
  if (base === undefined) throw new Error('the fixture has no day 10');
  return base;
}

const TEMPLATE = template();

export function standOutDay(day: string, values: Partial<StandOutValues> = {}, over: Partial<DayRecord> = {}): DayRecord {
  const v = { ...USUAL, ...values };
  return {
    ...TEMPLATE,
    day,
    flags: [],
    sleep: { ...TEMPLATE.sleep, asleepS: Math.round(v.asleepH * 3600) },
    restingHr: { ...TEMPLATE.restingHr, value: v.restingHr, reason: null },
    hrv: { ...TEMPLATE.hrv, value: v.hrv, reason: null },
    respiratoryRate: { ...TEMPLATE.respiratoryRate, value: v.respiratoryRate, reason: null },
    skinTempC: { ...TEMPLATE.skinTempC, value: v.skinTemp, reason: null },
    spo2: { ...TEMPLATE.spo2, value: v.spo2, reason: null },
    load: { ...TEMPLATE.load, value: v.load, reason: null },
    steps: Math.round(v.steps),
    ...over,
  };
}

/** Days that step evenly around the usual values, so mean and spread are the same for every day. */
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

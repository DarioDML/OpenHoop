import type { VendorCycle, VendorSleep } from '@openhoop/core';

import { unixToIsoDate } from '@/lib/dates';

import { mergeSteps } from '../activityDerived';
import { wornDay } from '../derived';
import { bedtimePoints } from '../periodReport';
import { CYCLE_DAY_SHIFT_S, type LookBackSources, type StoryDay } from './types';

interface ImportedDay {
  sleep: VendorSleep | null;
  cycle: VendorCycle | null;
  nap: boolean;
}

const MINUTES_PER_DAY = 1440;
const NOON_MIN = 720;

function bedFromNoon(onset: number, tzOffsetS: number): number {
  const localSeconds = (((onset + tzOffsetS) % 86_400) + 86_400) % 86_400;
  const localMinutes = Math.floor(localSeconds / 60);
  return (localMinutes - NOON_MIN + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

function importedByDay(sources: LookBackSources): Map<string, ImportedDay> {
  const byDay = new Map<string, ImportedDay>();
  const entry = (day: string): ImportedDay => {
    const found = byDay.get(day);
    if (found !== undefined) return found;
    const created: ImportedDay = { sleep: null, cycle: null, nap: false };
    byDay.set(day, created);
    return created;
  };
  for (const sleep of sources.vendor.sleeps) {
    const target = entry(unixToIsoDate(sleep.wake, sleep.tzOffsetS));
    if (sleep.nap) {
      target.nap = true;
      continue;
    }
    if (target.sleep === null || (sleep.asleepMin ?? 0) > (target.sleep.asleepMin ?? 0)) target.sleep = sleep;
  }
  const cycles = [...sources.vendor.cycles].sort((a, b) => a.startT - b.startT);
  for (const cycle of cycles) {
    const target = entry(unixToIsoDate(cycle.startT + CYCLE_DAY_SHIFT_S, cycle.tzOffsetS));
    if (target.cycle === null) target.cycle = cycle;
  }
  return byDay;
}

export function mergeStoryDays(sources: LookBackSources): StoryDay[] {
  const steps = new Map<string, number>();
  for (const entry of mergeSteps(sources.days, sources.hcSteps)) {
    if (entry.steps !== null) steps.set(entry.day, entry.steps);
  }
  const band = new Map(sources.days.map((d) => [d.day, d]));
  const imported = importedByDay(sources);
  const keys = [...new Set([...band.keys(), ...imported.keys(), ...steps.keys()])].sort();
  const out: StoryDay[] = [];
  for (const day of keys) {
    const record = band.get(day);
    const foreign = imported.get(day);
    const daySteps = steps.get(day) ?? null;
    const load = record?.load.value ?? null;
    if (record !== undefined && wornDay(record)) {
      out.push({
        day,
        source: 'band',
        measured: true,
        asleepS: record.sleep.asleepS,
        bedFromNoonMin: bedtimePoints([record])[0]?.minutesFromNoon ?? null,
        hrvMs: record.hrv.value,
        restingHr: record.restingHr.value,
        load,
        steps: daySteps,
      });
    } else if (foreign !== undefined) {
      const { sleep, cycle } = foreign;
      const asleepMin = sleep?.asleepMin ?? null;
      out.push({
        day,
        source: 'imported',
        measured: sleep !== null || cycle !== null,
        asleepS: asleepMin === null ? null : asleepMin * 60,
        bedFromNoonMin: sleep === null ? null : bedFromNoon(sleep.onset, sleep.tzOffsetS),
        hrvMs: cycle?.hrvMs ?? null,
        restingHr: cycle?.restingHr ?? null,
        load,
        steps: daySteps,
      });
    } else if (daySteps !== null || load !== null) {
      out.push({ day, source: 'band', measured: false, asleepS: null, bedFromNoonMin: null, hrvMs: null, restingHr: null, load, steps: daySteps });
    }
  }
  return out;
}

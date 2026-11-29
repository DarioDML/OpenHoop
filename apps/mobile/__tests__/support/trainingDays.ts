import { ALGO, type HrrEvent } from '@openhoop/analytics';
import type { DayRecord, LoadTrendRecord, WorkoutRecord } from '@openhoop/core';

import { addDays } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';

import { FIXTURE_NOW } from './appData';

const DAY_S = 86_400;

export interface TrainingDay {
  dose?: number | null;
  trend?: Partial<LoadTrendRecord> | null;
  events?: HrrEvent[];
  workouts?: WorkoutRecord[];
}

export function trainingDays(specs: readonly TrainingDay[]): DayRecord[] {
  const base = createFixtureDays(FIXTURE_NOW);
  const template = base[base.length - 1];
  if (template === undefined) throw new Error('no fixture day');
  const count = specs.length;
  return specs.map((spec, i) => {
    const back = count - 1 - i;
    const start = template.start - back * DAY_S;
    const trend: LoadTrendRecord = { algo: ALGO.loadTrend, reason: 'needs-history', fatigue: null, fitness: null, state: null, ...(spec.trend ?? {}) };
    return {
      ...template,
      day: addDays(template.day, -back),
      start,
      end: start + DAY_S,
      loadDose: spec.dose === null || spec.dose === undefined ? { value: null, reason: 'low-coverage', coverage: null, algo: ALGO.load } : { value: spec.dose, reason: null, coverage: 1, algo: ALGO.load },
      loadTrend: trend,
      hrRecovery: { algo: ALGO.hrRecovery, events: spec.events ?? [] },
      workouts: spec.workouts ?? [],
    };
  });
}

export function event(stopT: number, peakHr: number, hrr60: number, hrr120: number): HrrEvent {
  return { stopT, peakHr, hrr60, hrr120 };
}

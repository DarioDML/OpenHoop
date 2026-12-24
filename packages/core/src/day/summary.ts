import { HR_DIP_MIN_AWAKE_S, measuredNothing, stepDelta } from '@openhoop/analytics';
import type { StepSample } from '@openhoop/analytics';
import type { DayRecord, HourSteps } from '../store/types';
import type { DayInputs } from './inputs';

const HOUR_S = 3_600;

export function countSteps(samples: readonly Omit<StepSample, 't'>[]): number | null {
  let previous: number | null = null;
  let total = 0;
  let seen = false;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s === undefined) continue;
    if (measuredNothing(s)) previous = null;
    if (s.steps === null) continue;
    seen = true;
    if (previous !== null) total += stepDelta(previous, s.steps);
    previous = s.steps;
  }
  return seen ? total : null;
}

export function stepsPerHour(samples: readonly StepSample[], tzOffsetS: number): HourSteps[] {
  const hours = new Map<number, number>();
  let previous: number | null = null;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s === undefined) continue;
    if (measuredNothing(s)) previous = null;
    if (s.steps === null) continue;
    const hour = Math.floor((s.t + tzOffsetS) / HOUR_S) * HOUR_S - tzOffsetS;
    hours.set(hour, (hours.get(hour) ?? 0) + (previous === null ? 0 : stepDelta(previous, s.steps)));
    previous = s.steps;
  }
  return [...hours.entries()].sort((a, b) => a[0] - b[0]).map(([t, steps]) => ({ t, steps }));
}

export function daySummary(d: DayInputs): Pick<DayRecord, 'steps' | 'stepsByHour' | 'heartRate'> {
  const samples = d.samples;
  const periods = d.periods;
  const nPeriods = periods.length;
  const tzOffsetS = d.tz;
  const from = d.start;
  const to = d.end;

  let hrMin: number | null = null;
  let hrMax: number | null = null;
  let hrSum = 0;
  let hrCount = 0;
  let awakeSum = 0;
  let awakeCount = 0;
  let previousSteps: number | null = null;
  let totalSteps = 0;
  let seenSteps = false;
  const hours = new Map<number, number>();

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s === undefined) continue;
    if (s.hr !== null) {
      const hr = s.hr;
      if (hrMin === null || hr < hrMin) hrMin = hr;
      if (hrMax === null || hr > hrMax) hrMax = hr;
      hrSum += hr;
      hrCount++;
      if (s.t >= from && s.t < to) {
        let sleeping = false;
        for (let p = 0; p < nPeriods; p++) {
          const per = periods[p];
          if (per !== undefined && s.t >= per.onset && s.t < per.offset + 1) {
            sleeping = true;
            break;
          }
        }
        if (!sleeping) {
          awakeSum += hr;
          awakeCount++;
        }
      }
    }
    if (measuredNothing(s)) previousSteps = null;
    if (s.steps !== null) {
      seenSteps = true;
      const delta = previousSteps === null ? 0 : stepDelta(previousSteps, s.steps);
      totalSteps += delta;
      const hour = Math.floor((s.t + tzOffsetS) / HOUR_S) * HOUR_S - tzOffsetS;
      hours.set(hour, (hours.get(hour) ?? 0) + delta);
      previousSteps = s.steps;
    }
  }

  return {
    steps: seenSteps ? totalSteps : null,
    stepsByHour: [...hours.entries()].sort((a, b) => a[0] - b[0]).map(([t, steps]) => ({ t, steps })),
    heartRate: {
      min: hrMin,
      avg: hrCount > 0 ? hrSum / hrCount : null,
      max: hrMax,
      awakeAvg: awakeCount >= HR_DIP_MIN_AWAKE_S ? awakeSum / awakeCount : null,
    },
  };
}

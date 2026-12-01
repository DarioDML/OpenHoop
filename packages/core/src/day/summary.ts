import { awakeMeanHr, measuredNothing, stepDelta } from '@openhoop/analytics';
import type { StepSample } from '@openhoop/analytics';
import type { DayRecord, HourSteps } from '../store/types';
import type { DayInputs } from './inputs';

const HOUR_S = 3_600;

export function countSteps(samples: readonly Omit<StepSample, 't'>[]): number | null {
  let previous: number | null = null;
  let total = 0;
  let seen = false;
  for (const s of samples) {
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
  for (const s of samples) {
    if (measuredNothing(s)) previous = null;
    if (s.steps === null) continue;
    const hour = Math.floor((s.t + tzOffsetS) / HOUR_S) * HOUR_S - tzOffsetS;
    hours.set(hour, (hours.get(hour) ?? 0) + (previous === null ? 0 : stepDelta(previous, s.steps)));
    previous = s.steps;
  }
  return [...hours.entries()].sort((a, b) => a[0] - b[0]).map(([t, steps]) => ({ t, steps }));
}

export function daySummary(d: DayInputs): Pick<DayRecord, 'steps' | 'stepsByHour' | 'heartRate'> {
  let hrMin: number | null = null;
  let hrMax: number | null = null;
  let hrSum = 0;
  let hrCount = 0;
  for (const s of d.samples) {
    if (s.hr === null) continue;
    hrMin = hrMin === null ? s.hr : Math.min(hrMin, s.hr);
    hrMax = hrMax === null ? s.hr : Math.max(hrMax, s.hr);
    hrSum += s.hr;
    hrCount++;
  }
  return {
    steps: countSteps(d.samples),
    stepsByHour: stepsPerHour(d.samples, d.tz),
    heartRate: {
      min: hrMin,
      avg: hrCount > 0 ? hrSum / hrCount : null,
      max: hrMax,
      awakeAvg: awakeMeanHr(
        d.samples,
        d.periods.map((p) => ({ start: p.onset, end: p.offset + 1 })),
        d.start,
        d.end,
      ),
    },
  };
}

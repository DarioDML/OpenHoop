import { ALGO } from '@openhoop/analytics';
import type { DayRecord, Derived } from '../src/index';

const DAY_S = 86_400;

function none(algo: string): Derived {
  return { value: null, reason: 'no-data', coverage: null, algo };
}

export function dayKeyAt(index: number): string {
  return new Date(Date.UTC(2026, 0, 1) + index * DAY_S * 1000).toISOString().slice(0, 10);
}

export function dayStartAt(index: number): number {
  return Date.UTC(2026, 0, 1) / 1000 + index * DAY_S - 3_600;
}

export function blankDay(index: number, overrides: Partial<DayRecord> = {}): DayRecord {
  const start = dayStartAt(index);
  return {
    deviceId: 1,
    day: dayKeyAt(index),
    start,
    end: start + DAY_S,
    tzOffsetS: 3_600,
    flags: [],
    sleep: {
      periods: [],
      asleepS: null,
      inBedS: null,
      need: none(ALGO.sleepNeed),
      debt: none(ALGO.sleepNeed),
      consistency: none(ALGO.sleepConsistency),
      score: none(ALGO.sleepScore),
    },
    hrv: none(ALGO.hrv),
    restingHr: none(ALGO.restingHr),
    respiratoryRate: none(ALGO.respiratory),
    spo2: none(ALGO.spo2),
    skinTempC: none(ALGO.skinTemp),
    skinTempDeviationC: none(ALGO.skinTemp),
    readiness: none(ALGO.readiness),
    readinessCalibrating: true,
    readinessContributions: null,
    load: none(ALGO.load),
    zoneSeconds: [0, 0, 0, 0, 0, 0],
    steps: null,
    heartRate: { min: null, avg: null, max: null },
    workouts: [],
    ...overrides,
  };
}

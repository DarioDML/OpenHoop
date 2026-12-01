import { ALGO } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';

import { createFixtureDays } from '@/data/fixtureSource';

export const FIRST_NIGHT_NOW_S = Date.UTC(2026, 10, 27, 9, 30) / 1000;
export const FIRST_NIGHT_SYNC_S = Date.UTC(2026, 10, 27, 9, 21) / 1000;

export function firstNightDay(over: Partial<DayRecord> = {}): DayRecord {
  const base = createFixtureDays(new Date(FIRST_NIGHT_NOW_S * 1000)).at(-1);
  if (base === undefined) throw new Error('fixture has no days');
  return {
    ...base,
    day: '2026-11-27',
    hrv: { ...base.hrv, value: 40, reason: null },
    restingHr: { ...base.restingHr, value: 55, reason: null },
    respiratoryRate: { ...base.respiratoryRate, value: 14, reason: null },
    spo2: { ...base.spo2, value: 97, reason: null },
    skinTempC: { ...base.skinTempC, value: 33.5, reason: null },
    skinTempDeviationC: { ...base.skinTempDeviationC, value: null, reason: 'needs-history' },
    sleep: { ...base.sleep, consistency: { ...base.sleep.consistency, value: null, reason: 'needs-history' } },
    readiness: { ...base.readiness, value: null, reason: 'needs-history', coverage: null },
    readinessCalibrating: true,
    readinessContributions: null,
    load: { ...base.load, value: null, reason: 'low-coverage' },
    loadSoFar: 4.6,
    loadValidMinutes: 482,
    stress: { algo: ALGO.stress, reason: 'low-coverage', baselineDays: 0, windows: [] },
    ...over,
  };
}

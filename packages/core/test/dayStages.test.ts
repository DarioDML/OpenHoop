import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALGO, DEFAULT_CALIBRATION } from '@openhoop/analytics';
import type { Profile, Sample } from '@openhoop/analytics';
import { SLOTS, activeVersions } from '../src/index';
import type { DayRecord, Derived } from '../src/index';
import { effortValues } from '../src/day/effort';
import type { DayInputs } from '../src/day/inputs';
import { nightValues } from '../src/day/night';
import type { GoldenDays } from './goldenDays';
import { goldenDays } from './goldenDays';
import { TZ_S, localMidnight } from './sampleFactory';

function isGolden(value: unknown): value is GoldenDays {
  if (typeof value !== 'object' || value === null) return false;
  const records: unknown = Reflect.get(value, 'records');
  const stageRows: unknown = Reflect.get(value, 'stageRows');
  return Array.isArray(records) && records.every((r) => typeof r === 'string') && Array.isArray(stageRows);
}

function readGolden(): GoldenDays {
  const parsed: unknown = JSON.parse(readFileSync(new URL('./fixtures/days-golden.json', import.meta.url), 'utf8'));
  if (!isGolden(parsed)) throw new Error('bad golden fixture');
  return parsed;
}

const START = localMidnight(10);
const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: null };

function none(algo: string): Derived {
  return { value: null, reason: 'no-data', coverage: null, algo };
}

function history(restingHr: number): DayRecord {
  return {
    deviceId: 1,
    day: '2026-03-01',
    start: START - 86_400,
    end: START,
    tzOffsetS: TZ_S,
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
    restingHr: { value: restingHr, reason: null, coverage: 1, algo: ALGO.restingHr },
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
  };
}

function sample(t: number, hr: number): Sample {
  return { t, hr, rr: [], steps: null, skinTempC: null, spo2Raw: null, state: 'WAKE', motionG: 0.1 };
}

function inputs(overrides: Partial<DayInputs>): DayInputs {
  return {
    key: '2026-03-12',
    start: START,
    end: START + 86_400,
    tz: TZ_S,
    zones: [{ from: 0, offsetS: TZ_S }],
    year: 2026,
    running: false,
    samples: [],
    main: null,
    measured: null,
    periods: [],
    stageEpochs: [],
    wear: [],
    activities: [],
    history: [],
    existing: null,
    profile: PROFILE,
    calibration: DEFAULT_CALIBRATION,
    slots: SLOTS,
    versions: activeVersions(SLOTS, {}),
    shadow: null,
    ...overrides,
  };
}

describe('day stages', () => {
  it('stored days match the golden fixture', async () => {
    const golden = readGolden();
    const now = await goldenDays();
    expect(now.records).toHaveLength(golden.records.length);
    now.records.forEach((record, i) => expect(record).toBe(golden.records[i]));
    expect(now.stageRows).toEqual(golden.stageRows);
  }, 120_000);

  it('nightValues without a main night gives no-sleep for hrv, its beat share, restingHr, respiratoryRate and spo2', () => {
    const samples = Array.from({ length: 600 }, (_, i) => sample(START + i, 60));
    const { part, restingHrTonight } = nightValues(inputs({ samples }));
    expect(part).toEqual({
      hrv: { value: null, reason: 'no-sleep', coverage: null, algo: ALGO.hrv },
      hrvBeatsRejected: { value: null, reason: 'no-sleep', coverage: null, algo: ALGO.hrv },
      restingHr: { value: null, reason: 'no-sleep', coverage: null, algo: ALGO.restingHr },
      respiratoryRate: { value: null, reason: 'no-sleep', coverage: null, algo: ALGO.respiratory },
      respiratoryClearShare: { value: null, reason: 'no-sleep', coverage: null, algo: ALGO.respiratory },
      spo2: { value: null, reason: 'no-sleep', coverage: null, algo: ALGO.spo2 },
    });
    expect(restingHrTonight).toBeNull();
  });

  it('effortValues takes the profile resting HR over the 14-night mean', () => {
    const samples = Array.from({ length: 600 }, (_, i) => sample(START + i, 108));
    const days = [history(60), history(60)];
    expect(effortValues(inputs({ samples, history: days, profile: { ...PROFILE, restingHr: 48 } }), null).zoneSeconds).toEqual([0, 600, 0, 0, 0, 0]);
    expect(effortValues(inputs({ samples, history: days }), null).zoneSeconds).toEqual([600, 0, 0, 0, 0, 0]);
  });
});

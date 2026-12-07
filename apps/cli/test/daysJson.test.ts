import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DayRecord, Derived } from '@openhoop/core';
import { buildDaysExport, METRICS } from '../src/daysJson';
import { resolveExportDir } from '../src/commands/export';

const given = (value: number): Derived => ({ value, reason: null, coverage: 1, algo: 'test@1' });
const gone = (reason: string | null): Derived => ({ value: null, reason, coverage: null, algo: 'test@1' });

function fullDay(day: string, overrides: Partial<DayRecord> = {}): DayRecord {
  return {
    deviceId: 1,
    day,
    start: 0,
    end: 86_400,
    tzOffsetS: 0,
    flags: [],
    sleep: {
      periods: [],
      asleepS: 25_200,
      inBedS: 28_800,
      need: given(28_800),
      debt: given(3_600),
      consistency: given(80),
      score: given(80),
    },
    hrv: given(50),
    restingHr: given(60),
    respiratoryRate: given(15),
    spo2: given(97),
    skinTempC: given(34),
    skinTempDeviationC: given(-0.5),
    readiness: given(60),
    readinessCalibrating: false,
    readinessContributions: null,
    load: given(10.5),
    zoneSeconds: [],
    steps: 8000,
    heartRate: { min: 50, avg: 70, max: 150 },
    workouts: [],
    ...overrides,
  };
}

const META = { generatedAt: new Date('2027-01-10T08:00:00Z'), appVersion: '9.9.9' };

describe('buildDaysExport', () => {
  it('writes the app values with their units, rounded as the app shows them', () => {
    const out = buildDaysExport([fullDay('2027-01-01')], META);
    expect(out.generated_at).toBe('2027-01-10T08:00:00.000Z');
    expect(out.app_version).toBe('9.9.9');
    expect(out.days).toEqual([
      {
        day: '2027-01-01',
        readiness: 60,
        sleep_score: 80,
        load: 50,
        time_asleep: 420,
        time_in_bed: 480,
        sleep_need: 480,
        sleep_debt: 60,
        hrv: 50,
        resting_heart_rate: 60,
        respiratory_rate: 15,
        blood_oxygen: 97,
        skin_temperature: 34,
        skin_temperature_change: -0.5,
        steps: 8000,
        reasons: {},
        flags: [],
      },
    ]);
  });

  it('defines every value a day carries, with a name, unit, level and meaning', () => {
    const out = buildDaysExport([fullDay('2027-01-01')], META);
    const valueKeys = Object.keys(out.days[0] ?? {}).filter((key) => !['day', 'reasons', 'flags'].includes(key));
    expect(Object.keys(out.metrics)).toEqual(valueKeys);
    expect(out.metrics).toBe(METRICS);
    for (const metric of Object.values(out.metrics)) {
      expect(metric.name.length).toBeGreaterThan(0);
      expect(metric.unit.length).toBeGreaterThan(0);
      expect(['A', 'B', 'C', 'D']).toContain(metric.level);
      expect(metric.meaning.length).toBeGreaterThan(0);
    }
  });

  it('keeps a missing value null and gives the reason when there is one', () => {
    const record = fullDay('2027-01-01', {
      sleep: {
        periods: [],
        asleepS: null,
        inBedS: null,
        need: gone('no-sleep'),
        debt: gone('no-sleep'),
        consistency: gone('no-sleep'),
        score: gone('no-sleep'),
      },
      load: gone('insufficient-data'),
      loadSoFar: 4,
      hrv: gone(null),
      steps: null,
      flags: ['partial-day'],
    });
    const [day] = buildDaysExport([record], META).days;
    expect(day).toMatchObject({
      sleep_score: null,
      time_asleep: null,
      time_in_bed: null,
      sleep_need: null,
      sleep_debt: null,
      load: null,
      hrv: null,
      steps: null,
      flags: ['partial-day'],
    });
    expect(day?.reasons).toEqual({
      sleep_score: 'no-sleep',
      time_asleep: 'no-sleep',
      time_in_bed: 'no-sleep',
      sleep_need: 'no-sleep',
      sleep_debt: 'no-sleep',
      load: 'insufficient-data',
      steps: 'no-data',
    });
  });

  it('hides a Readiness that is still calibrating, as the app does', () => {
    const [day] = buildDaysExport([fullDay('2027-01-01', { readinessCalibrating: true })], META).days;
    expect(day?.readiness).toBeNull();
    expect(day?.reasons.readiness).toBe('needs-history');
  });

  it('lists days oldest first', () => {
    const out = buildDaysExport([fullDay('2027-01-03'), fullDay('2027-01-01'), fullDay('2027-01-02')], META);
    expect(out.days.map((d) => d.day)).toEqual(['2027-01-01', '2027-01-02', '2027-01-03']);
  });
});

describe('resolveExportDir', () => {
  it('refuses a missing, empty or NUL path', () => {
    expect(() => resolveExportDir(undefined)).toThrow('--dir');
    expect(() => resolveExportDir('')).toThrow('--dir');
    expect(() => resolveExportDir('out\0')).toThrow('--dir');
  });

  it('returns the absolute folder', () => {
    expect(resolveExportDir('out')).toBe(resolve('out'));
  });
});

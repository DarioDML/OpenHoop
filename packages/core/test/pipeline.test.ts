import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO, STAGE_EPOCH_S, STAGE_MIN_COVERAGE, sleepNeedMs } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import { bindStore, dayKey, deleteDataBefore, exportCsv, newestFrameTime, nextNightNeedInputs, openStore, rebuildFromRaw, recomputeDays, saveAlgoChoice, stepsPerHour } from '../src/index';
import type { DayRecord, DeviceRow, SampleRow, Store, SyncStateRow } from '../src/index';
import { openStrictDriver } from './strictDriver';
import { TZ_S, awakeSamples, decodeRow, localMidnight, lyingAwakeSamples, nightSamples, simulateDays, stillSamples, toFrame } from './sampleFactory';

const HOUR_S = 3_600;
const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: null };
const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB:CC',
  name: 'WHOOP 5',
  model: '5.0',
  firmware: '50.43.2.0',
  serial: 'SN1',
  ownerSince: null,
  configSnapshot: null,
};

function syncState(deviceId: number): SyncStateRow {
  return {
    deviceId,
    lastEndToken: null,
    lastSyncAt: 1,
    newestSampleT: null,
    readPage: null,
    writePage: null,
    trimPage: null,
    totalPages: null,
  };
}

function range(rows: SampleRow[]): { from: number; to: number } {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) throw new Error('no rows');
  return { from: first.t, to: last.t + 1 };
}

describe('pipeline', () => {
  let store: Store;
  let deviceId: number;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
  });
  afterEach(async () => {
    await store.driver.close();
  });

  async function recompute(rows: SampleRow[], profile: Profile = PROFILE): Promise<DayRecord[]> {
    return recomputeDays(store, { deviceId, ...range(rows), profile, tzOffsetS: TZ_S });
  }

  async function storedDays(): Promise<DayRecord[]> {
    return store.listDays(deviceId, '0000-01-01', '9999-12-31');
  }

  describe('dayKey', () => {
    it('keys by the local calendar date', () => {
      expect(dayKey(0, 0)).toBe('1970-01-01');
      expect(dayKey(-1, 0)).toBe('1969-12-31');
      expect(dayKey(Date.UTC(2024, 1, 29, 23, 30) / 1000, 0)).toBe('2024-02-29');
      expect(dayKey(Date.UTC(2024, 1, 29, 23, 30) / 1000, TZ_S)).toBe('2024-03-01');
      expect(dayKey(Date.UTC(2026, 11, 31, 22, 59, 59) / 1000, TZ_S)).toBe('2026-12-31');
      expect(dayKey(Date.UTC(2026, 11, 31, 23, 0, 0) / 1000, TZ_S)).toBe('2027-01-01');
      expect(dayKey(Date.UTC(2026, 0, 1, 3, 0, 0) / 1000, -5 * HOUR_S)).toBe('2025-12-31');
    });
  });

  describe('recomputeDays', () => {
    describe('seven simulated days', () => {
      let weekStore: Store;
      let weekDevice: number;
      let rows: SampleRow[];
      let records: DayRecord[];
      const weekOpts = () => ({ deviceId: weekDevice, ...range(rows), profile: PROFILE, tzOffsetS: TZ_S });

      beforeAll(async () => {
        weekStore = await openStore(openStrictDriver());
        weekDevice = (await weekStore.upsertDevice(DEVICE)).id;
        rows = simulateDays(weekDevice, { days: 7, workoutDays: [2, 5] });
        await weekStore.insertSamples(rows);
        records = await recomputeDays(weekStore, weekOpts());
      });
      afterAll(async () => {
        await weekStore.driver.close();
      });

      it('stores no load so far once a day has its ten hours of heart rate', () => {
        const scored = records.filter((r) => r.load.value !== null);
        expect(scored.length).toBeGreaterThan(0);
        for (const r of scored) {
          expect(r.loadSoFar).toBeNull();
          expect(r.loadValidMinutes).toBeGreaterThanOrEqual(600);
        }
      });

      it('yields seven records that are all still calibrating', async () => {
        expect(records.map((r) => r.day)).toEqual([0, 1, 2, 3, 4, 5, 6].map((d) => dayKey(localMidnight(d), TZ_S)));
        for (const r of records) {
          expect(r.sleep.score).toMatchObject({ reason: null });
          expect(r.sleep.score.value).toBeGreaterThan(0);
          expect(r.hrv).toMatchObject({ reason: null });
          expect(r.hrv.value).toBeGreaterThan(20);
          expect(r.readiness).toEqual({ value: null, reason: 'needs-history', coverage: null, algo: ALGO.readiness });
          expect(r.readinessContributions).toBeNull();
          expect(r.load).toMatchObject({ reason: null });
          expect(r.load.value).toBeGreaterThanOrEqual(0);
          expect(r.restingHr.value).toBeCloseTo(52, 0);
          expect(r.respiratoryRate.value).toBeCloseTo(15, 0);
          expect(r.spo2.value).toBeGreaterThanOrEqual(96);
          expect(r.skinTempC.reason).toBeNull();
          expect(r.flags).toEqual([]);
          expect(r.tzOffsetS).toBe(TZ_S);
          expect(r.sleep.periods).toHaveLength(1);
          expect(r.sleep.periods[0]?.nap).toBe(false);
          expect(r.sleep.asleepS).toBe(8 * HOUR_S);
          expect(r.steps).toBe(28_800);
          expect((r.stepsByHour ?? []).reduce((sum, h) => sum + h.steps, 0)).toBe(r.steps);
          expect(r.stepsByHour?.every((h) => (h.t + TZ_S) % HOUR_S === 0)).toBe(true);
          expect(r.zoneSeconds).toHaveLength(6);
        }
        expect(records.map((r) => r.readinessCalibrating)).toEqual(records.map(() => true));
        expect(records[0]?.sleep.need.value).toBe(27_834);
        expect(records[0]?.sleep.consistency.reason).toBe('needs-history');
        expect(records[6]?.sleep.consistency.reason).toBeNull();
        expect(records[0]?.skinTempDeviationC.reason).toBe('needs-history');
        expect(records[4]?.skinTempDeviationC.reason).toBeNull();
        expect(await weekStore.listDays(weekDevice, '0000-01-01', '9999-12-31')).toEqual(records);
      });

      it('keeps the load on a workout day and detects the workout', () => {
        const day = records[2];
        expect(day?.workouts).toHaveLength(1);
        const workout = day?.workouts[0];
        expect(workout).toMatchObject({ source: 'auto', label: null, maxHr: 151 });
        expect(workout?.avgHr).toBeCloseTo(150, 0);
        expect((workout?.end ?? 0) - (workout?.start ?? 0) + 1).toBe(2_400);
        expect(day?.load.value).toBeGreaterThan(5);
        expect(day?.heartRate).toMatchObject({ min: 51, max: 151 });
        expect(day?.zoneSeconds.reduce((a, b) => a + b, 0)).toBe(24 * HOUR_S);
        expect(records[0]?.workouts).toEqual([]);
        expect(records[3]?.sleep.need.value).toBeGreaterThan(records[2]?.sleep.need.value ?? Infinity);
      });

      it('counts day and workout zones with custom floors from the profile', async () => {
        const floors = [50, 60, 70, 80, 145] as const;
        const custom = await recomputeDays(weekStore, { ...weekOpts(), profile: { ...PROFILE, zoneFloors: floors } });
        const day = custom[2];
        expect(day?.zoneSeconds.reduce((a, b) => a + b, 0)).toBe(24 * HOUR_S);
        expect(day?.zoneSeconds[5]).toBeGreaterThanOrEqual(2_400);
        expect(records[2]?.zoneSeconds[5]).toBe(0);
        expect(day?.workouts[0]?.zoneSeconds[5]).toBe(2_400);
        expect(records[2]?.workouts[0]?.zoneSeconds[5]).toBe(0);
        await recomputeDays(weekStore, weekOpts());
      });

      it('stores the sleep stages of the main night next to their totals', async () => {
        for (const r of records) {
          const stages = r.sleep.stages;
          expect(stages).toMatchObject({ algo: ALGO.stages, reason: null });
          expect(stages?.coverage).toBeGreaterThanOrEqual(STAGE_MIN_COVERAGE);
          const main = r.sleep.periods.find((p) => !p.nap);
          if (main === undefined || stages?.totals === null || stages?.totals === undefined) throw new Error('no staged night');
          const rows = await weekStore.sleepStagesBetween(weekDevice, main.onset, main.offset + 1);
          const total = stages.totals.wake + stages.totals.light + stages.totals.deep + stages.totals.rem;
          expect(rows.length * STAGE_EPOCH_S).toBe(total);
          expect(rows.every((e) => e.t >= main.onset && e.t + STAGE_EPOCH_S <= main.offset + 1)).toBe(true);
        }
        const before = await weekStore.sleepStagesBetween(weekDevice, 0, Number.MAX_SAFE_INTEGER);
        await recomputeDays(weekStore, weekOpts());
        expect(await weekStore.sleepStagesBetween(weekDevice, 0, Number.MAX_SAFE_INTEGER)).toEqual(before);
        const csv = (await exportCsv(weekStore, 'sleep_stages')).split('\r\n');
        expect(csv[0]).toBe('device_id,t,stage');
        expect(csv).toHaveLength(before.length + 2);
      });

      it('stores the active heart rate minutes the energy model needs', () => {
        const workoutDay = records[2]?.activeMinutes;
        expect(workoutDay).toMatchObject({ totalMinutes: 1_440, measuredMinutes: 1_440 });
        const active = (workoutDay?.activeHr ?? []).reduce((sum, bin) => sum + bin.minutes, 0);
        expect(active).toBeGreaterThanOrEqual(39);
        expect(active).toBeLessThanOrEqual(41);
        expect(workoutDay?.activeHr.every((bin) => bin.bpm >= (workoutDay.thresholdBpm ?? Infinity) - 0.5)).toBe(true);
        expect(records[0]?.activeMinutes?.activeHr).toEqual([]);
      });

      it('stores stress windows for awake time only, calibrating for the first three days', () => {
        expect(records.map((r) => (r.stress === undefined || r.stress === null ? 'missing' : r.stress.reason))).toEqual([
          'needs-history',
          'needs-history',
          'needs-history',
          null,
          null,
          null,
          null,
        ]);
        for (const r of records) {
          const windows = r.stress?.windows ?? [];
          expect(windows.length).toBeGreaterThan(100);
          const main = r.sleep.periods.find((p) => !p.nap);
          expect(windows.every((w) => main === undefined || w.t + 300 <= main.onset || w.t > main.offset)).toBe(true);
          expect(windows.every((w) => (w.score === null) === (r.stress?.reason !== null))).toBe(true);
        }
        const workout = records[5]?.workouts[0];
        expect(workout).toBeDefined();
        const near = (records[5]?.stress?.windows ?? []).filter(
          (w) => workout !== undefined && w.t + 300 > workout.start && w.t <= workout.end + 1_800,
        );
        expect(near).toEqual([]);
        expect(records[4]?.stress?.baselineDays).toBe(4);
      });

      it('exports the stress windows with the daily record', async () => {
        const csv = await exportCsv(weekStore, 'daily_metrics');
        expect(csv).toContain('""stress"":{""algo"":""stress.hr-hrv-z5m@2""');
        expect(csv).toContain('""reason"":""needs-history""');
      });

      it('recomputing the same range twice yields identical records', async () => {
        const stored = await weekStore.listDays(weekDevice, '0000-01-01', '9999-12-31');
        const again = await recomputeDays(weekStore, weekOpts());
        expect(again).toEqual(records);
        expect(JSON.stringify(again)).toBe(JSON.stringify(records));
        expect(await weekStore.listDays(weekDevice, '0000-01-01', '9999-12-31')).toEqual(stored);
      });

      it('recomputing from the middle matches the full run, using stored days as history', async () => {
        const tail = await recomputeDays(weekStore, { ...weekOpts(), from: localMidnight(4) + 12 * HOUR_S });
        expect(tail).toEqual(records.slice(4));
        expect(await weekStore.listDays(weekDevice, '0000-01-01', '9999-12-31')).toEqual(records);
      });
    });

    it.each([
      [0.05, 'low-coverage'],
      [0, 'missing-signal'],
    ])('a night with %f of its R-R intervals gives a reason for HRV and readiness, load stays ok', async (keep, reason) => {
      const rows = simulateDays(deviceId, { days: 5, rrKeepByDay: { 3: keep } });
      await store.insertSamples(rows);
      const records = await recompute(rows);
      const loose = records[3];
      expect(loose?.hrv).toMatchObject({ value: null, reason });
      expect(loose?.readiness).toMatchObject({ value: null, reason });
      expect(loose?.readinessContributions).toBeNull();
      expect(loose?.load).toMatchObject({ reason: null });
      expect(loose?.sleep.score).toMatchObject({ reason: null });
      expect(loose?.restingHr).toMatchObject({ reason: null });
      expect(records[4]?.hrv.reason).toBeNull();
      expect(records[4]?.readiness.reason).toBe('needs-history');
    });

    it('a day with no sleep has no-sleep reasons for the sleep values and still an ok load', async () => {
      const rows = simulateDays(deviceId, { days: 4, noNightDays: [2] });
      await store.insertSamples(rows);
      const records = await recompute(rows);
      expect(records.map((r) => r.day)).toEqual([0, 1, 2, 3].map((d) => dayKey(localMidnight(d), TZ_S)));
      const quiet = records[2];
      expect(quiet?.sleep.periods).toEqual([]);
      expect(quiet?.sleep.asleepS).toBeNull();
      for (const derived of [
        quiet?.sleep.need,
        quiet?.sleep.debt,
        quiet?.sleep.consistency,
        quiet?.sleep.score,
        quiet?.hrv,
        quiet?.restingHr,
        quiet?.respiratoryRate,
        quiet?.spo2,
        quiet?.skinTempC,
        quiet?.readiness,
      ]) {
        expect(derived).toMatchObject({ value: null, reason: 'no-sleep', coverage: null });
        expect(derived?.algo).toMatch(/@\d+$/);
      }
      expect(quiet?.load).toMatchObject({ reason: null });
      expect(quiet?.load.value).not.toBeNull();
      expect(quiet?.start).toBe(localMidnight(2));
      expect(records[1]?.end).toBe(localMidnight(2));
      expect(quiet?.flags).toEqual([]);
      expect(records[3]?.sleep.score.reason).toBeNull();
    });

    it('a nap reduces the next night need by its asleep time', async () => {
      const plain = simulateDays(deviceId, { days: 3 });
      await store.insertSamples(plain);
      const withoutNap = await recompute(plain);
      await store.clearDerived(deviceId);
      await store.deleteSamples(deviceId);

      const napped = simulateDays(deviceId, { days: 3, napDays: [1] });
      await store.insertSamples(napped);
      const withNap = await recompute(napped);

      const nap = withNap[1]?.sleep.periods.find((p) => p.nap);
      expect(nap).toBeDefined();
      expect(withNap[1]?.sleep.periods).toHaveLength(2);
      expect(withNap[1]?.sleep.asleepS).toBe(withoutNap[1]?.sleep.asleepS);
      expect(withNap[1]?.sleep.need.value).toBe(withoutNap[1]?.sleep.need.value);
      const drop = (withoutNap[2]?.sleep.need.value ?? 0) - (withNap[2]?.sleep.need.value ?? 0);
      expect(nap?.asleepS ?? 0).toBeGreaterThan(2_000);
      expect(drop).toBeCloseTo(nap?.asleepS ?? -1, 6);
    });

    describe('after days without the band', () => {
      const night = (day: number, hours: number): SampleRow[] => {
        const start = localMidnight(day) - HOUR_S;
        return [...nightSamples(deviceId, start, hours * HOUR_S, { seed: 100 + day }), ...awakeSamples(deviceId, start + hours * HOUR_S, HOUR_S)];
      };
      const nightsOn = async (nights: readonly [day: number, hours: number][]): Promise<DayRecord[]> => {
        const rows = nights.flatMap(([day, hours]) => night(day, hours));
        await store.insertSamples(rows);
        return recompute(rows);
      };

      it('a break of three weeks leaves no sleep debt and no bed times to compare with', async () => {
        const days = await nightsOn([[0, 8], [1, 4], [2, 4], [24, 8]]);
        expect(days[2]?.sleep.debt.value).toBeGreaterThan(0);
        const back = days[3];
        expect(back?.sleep.need.value).toBe(days[0]?.sleep.need.value);
        expect(back?.sleep.debt.value).toBe(days[0]?.sleep.debt.value);
        expect(back?.sleep.consistency.reason).toBe('needs-history');
        expect(back?.sleep.score.value).toBe(days[0]?.sleep.score.value);
      });

      it('one missing day keeps the sleep debt and the bed times', async () => {
        const days = await nightsOn([[0, 8], [1, 4], [3, 8]]);
        const back = days[2];
        expect(back?.sleep.need.value).toBeCloseTo(sleepNeedMs(nextNightNeedInputs(days[1] ?? null)) / 1000, 6);
        expect(back?.sleep.need.value).toBeGreaterThan(days[0]?.sleep.need.value ?? Infinity);
        expect(back?.sleep.consistency.reason).toBeNull();
      });

      it('two missing days drop the sleep debt', async () => {
        const days = await nightsOn([[0, 8], [1, 4], [4, 8]]);
        expect(days[2]?.sleep.need.value).toBe(days[0]?.sleep.need.value);
      });
    });

    it('a night crossing midnight belongs to the wake-up date', async () => {
      const night = nightSamples(deviceId, localMidnight(3) - 2 * HOUR_S, 8 * HOUR_S, { seed: 3 });
      const rows = [...night, ...awakeSamples(deviceId, localMidnight(3) + 6 * HOUR_S, 16 * HOUR_S)];
      await store.insertSamples(rows);
      const records = await recompute(rows);
      expect(records).toHaveLength(1);
      const record = records[0];
      const period = record?.sleep.periods[0];
      expect(record?.day).toBe(dayKey(localMidnight(3), TZ_S));
      expect(dayKey(period?.onset ?? 0, TZ_S)).toBe(dayKey(localMidnight(2), TZ_S));
      expect(dayKey(period?.offset ?? 0, TZ_S)).toBe(record?.day);
      expect(record?.start).toBe(period?.onset);
    });

    it('ends the night at the wake-up while the band still flags the wearer lying awake in bed as SLEEP, sync after sync', async () => {
      const wokeAt = localMidnight(3) + 10 * HOUR_S + 15 * 60;
      const firstSyncEnd = localMidnight(3) + 10 * HOUR_S + 59 * 60;
      const secondSyncEnd = localMidnight(3) + 11 * HOUR_S + 11 * 60;
      const night = nightSamples(deviceId, localMidnight(3) + HOUR_S, wokeAt - localMidnight(3) - HOUR_S, { seed: 4 });
      const firstSync = [...night, ...lyingAwakeSamples(deviceId, wokeAt, firstSyncEnd - wokeAt)];
      const secondSync = lyingAwakeSamples(deviceId, firstSyncEnd, secondSyncEnd - firstSyncEnd);
      const wakeOf = (records: DayRecord[]): number | undefined =>
        records.find((d) => d.day === dayKey(wokeAt, TZ_S))?.sleep.periods.filter((p) => !p.nap).at(-1)?.offset;

      await store.insertSamples(firstSync);
      const afterFirst = wakeOf(await recompute(firstSync));
      await store.insertSamples(secondSync);
      const afterSecond = wakeOf(
        await recomputeDays(store, { deviceId, from: firstSyncEnd - 2 * 86_400, to: secondSyncEnd, profile: PROFILE, tzOffsetS: TZ_S }),
      );

      expect(Math.abs((afterFirst ?? 0) - wokeAt)).toBeLessThanOrEqual(60);
      expect(afterSecond).toBe(afterFirst);
    });

    it('keeps the time in bed before and after the sleep on the night', async () => {
      const walkAt = localMidnight(3) + HOUR_S - 40 * 60;
      const stillAt = localMidnight(3) + HOUR_S - 12 * 60;
      const sleepAt = localMidnight(3) + HOUR_S;
      const wokeAt = sleepAt + 8 * HOUR_S;
      const upAt = wokeAt + 30 * 60;
      const walk = awakeSamples(deviceId, walkAt, 10 * 60);
      const lastSteps = walk.at(-1)?.steps ?? null;
      const phone = awakeSamples(deviceId, walkAt + 10 * 60, stillAt - walkAt - 10 * 60).map((s) => ({ ...s, steps: lastSteps }));
      const rows = [
        ...walk,
        ...phone,
        ...stillSamples(deviceId, stillAt, sleepAt - stillAt),
        ...nightSamples(deviceId, sleepAt, wokeAt - sleepAt, { seed: 6 }),
        ...lyingAwakeSamples(deviceId, wokeAt, upAt - wokeAt),
        ...awakeSamples(deviceId, upAt, 4 * HOUR_S),
      ];
      await store.insertSamples(rows);
      await recompute(rows);
      const record = (await storedDays()).find((d) => d.day === dayKey(sleepAt, TZ_S));
      const main = record?.sleep.periods.find((p) => !p.nap);
      expect(main?.bedOnset).toBe((walk.at(-1)?.t ?? 0) + 1);
      expect(main?.sleepOnset).toBeGreaterThanOrEqual(stillAt);
      expect(main?.sleepOnset).toBeLessThanOrEqual(sleepAt);
      expect(Math.abs((main?.bedOffset ?? 0) - upAt)).toBeLessThanOrEqual(150);
      expect(main?.onset).toBe(stillAt);
      expect(Math.abs((main?.offset ?? 0) - wokeAt)).toBeLessThanOrEqual(60);
      expect(record?.sleep.inBedS).toBe((main?.bedOffset ?? 0) - (main?.bedOnset ?? 0) + 1);
    });

    it('starts the night when the wearer lay still, before the band flagged sleep', async () => {
      const stillAt = localMidnight(3) + HOUR_S - 12 * 60;
      const sleepAt = localMidnight(3) + HOUR_S;
      const rows = [
        ...stillSamples(deviceId, stillAt, sleepAt - stillAt),
        ...nightSamples(deviceId, sleepAt, 8 * HOUR_S, { seed: 5 }),
        ...awakeSamples(deviceId, sleepAt + 8 * HOUR_S, 4 * HOUR_S),
      ];
      await store.insertSamples(rows);
      const record = (await recompute(rows)).find((d) => d.day === dayKey(sleepAt, TZ_S));
      const main = record?.sleep.periods.find((p) => !p.nap);
      expect(main?.onset).toBe(stillAt);
      expect(record?.start).toBe(stillAt);
      expect(record?.sleep.inBedS).toBe((main?.offset ?? 0) - stillAt + 1);
      expect(record?.sleep.asleepS).toBe(record?.sleep.inBedS);
    });

    it.each([
      ['a counter wrapping from 65530 to 4', (i: number) => (i < 100 ? 65_530 : 4), 10],
      ['a counter reset from 500 to 0', (i: number) => (i < 100 ? 500 : i < 200 ? 0 : 20), 20],
    ])('counts steps for %s', async (_name, counter, expected) => {
      const rows = awakeSamples(deviceId, localMidnight(0), 24 * HOUR_S).map((s, i) => ({ ...s, steps: counter(i) }));
      await store.insertSamples(rows);
      const records = await recompute(rows);
      expect(records).toHaveLength(1);
      expect(records[0]?.steps).toBe(expected);
    });

    it('keeps a stored day without samples when every day is recomputed for a new record version', async () => {
      const rows = [...awakeSamples(deviceId, localMidnight(0), 24 * HOUR_S), ...awakeSamples(deviceId, localMidnight(2), 24 * HOUR_S)];
      await store.insertSamples(rows);
      const computed = await recompute(rows);
      const gap = dayKey(localMidnight(1), TZ_S);
      expect(computed.map((r) => r.day)).not.toContain(gap);
      const template = computed[0];
      if (template === undefined) throw new Error('no day');
      const { stepsByHour: _dropped, ...older } = template;
      await store.replaceDay({ ...older, day: gap, start: localMidnight(1), end: localMidnight(2) });
      const before = await store.getDay(deviceId, gap);
      expect(before?.stepsByHour).toBeUndefined();
      await recomputeDays(store, { deviceId, from: 0, to: Number.MAX_SAFE_INTEGER, profile: PROFILE, tzOffsetS: TZ_S });
      expect(await store.getDay(deviceId, gap)).toEqual(before);
      const others = (await storedDays()).filter((d) => d.day !== gap);
      expect(others.length).toBeGreaterThan(0);
      expect(others.every((d) => Array.isArray(d.stepsByHour))).toBe(true);
    });

    it('splits the step count over local clock hours', async () => {
      const start = localMidnight(0) + 7 * HOUR_S + 1_800;
      const rows = awakeSamples(deviceId, localMidnight(0), 24 * HOUR_S).map((s) => ({ ...s, steps: s.t < start ? 100 : 100 + Math.floor((s.t - start) / 60) }));
      await store.insertSamples(rows);
      const records = await recompute(rows);
      const byHour = records[0]?.stepsByHour ?? [];
      expect(byHour.reduce((sum, h) => sum + h.steps, 0)).toBe(records[0]?.steps);
      expect(byHour.find((h) => h.t === localMidnight(0) + 6 * HOUR_S)?.steps).toBe(0);
      expect(byHour.find((h) => h.t === localMidnight(0) + 7 * HOUR_S)?.steps).toBe(29);
      expect(byHour.find((h) => h.t === localMidnight(0) + 8 * HOUR_S)?.steps).toBe(60);
    });

    it('flags the days touched by a chunk whose clock offset exceeds 120 seconds', async () => {
      const rows = simulateDays(deviceId, { days: 4 });
      const skewedFrom = localMidnight(2) - 2 * HOUR_S;
      const skewedTo = localMidnight(2);
      const nearFrom = localMidnight(3) + 2 * HOUR_S;
      const nearTo = nearFrom + HOUR_S;
      const inside = (r: SampleRow, a: number, b: number): boolean => r.t >= a && r.t < b;
      const commit = (a: number, b: number, clockOffsetS: number | null): Promise<number> =>
        store.commitChunk(
          { deviceId, endToken: null, frames: [], clockOffsetS, receivedAt: 1 },
          rows.filter((r) => inside(r, a, b)),
          { events: [], console: [], unknownFrames: 0, syncState: syncState(deviceId) },
        );
      await commit(skewedFrom, skewedTo, 3 * HOUR_S);
      await commit(nearFrom, nearTo, 100);
      await store.insertSamples(rows.filter((r) => !inside(r, skewedFrom, skewedTo) && !inside(r, nearFrom, nearTo)));

      const records = await recompute(rows);
      expect(records.map((r) => r.flags)).toEqual([[], ['clock-offset'], ['clock-offset'], []]);
    });

    it('treats a negative offset beyond 120 seconds as a clock offset too', async () => {
      const rows = simulateDays(deviceId, { days: 2 });
      await store.commitChunk(
        { deviceId, endToken: null, frames: [], clockOffsetS: -3_600, receivedAt: 1 },
        rows,
        { events: [], console: [], unknownFrames: 0, syncState: syncState(deviceId) },
      );
      const records = await recompute(rows);
      expect(records.map((r) => r.flags)).toEqual([['clock-offset'], ['clock-offset']]);
    });

    it('looks up chunk clock offsets with one query per day, not one per chunk', async () => {
      const queries: string[] = [];
      const inner = openStrictDriver();
      const counted = await openStore({ ...inner, all: (sql, params) => (queries.push(sql), inner.all(sql, params)) });
      const id = (await counted.upsertDevice(DEVICE)).id;
      const rows = simulateDays(id, { days: 2 });
      const { from, to } = range(rows);
      const skewedHour = localMidnight(1) + 10 * HOUR_S;
      for (let start = from; start < to; start += HOUR_S) {
        await counted.commitChunk(
          { deviceId: id, endToken: null, frames: [], clockOffsetS: start === skewedHour ? 600 : 5, receivedAt: 1 },
          rows.filter((r) => r.t >= start && r.t < start + HOUR_S),
          { events: [], console: [], unknownFrames: 0, syncState: syncState(id) },
        );
      }
      queries.length = 0;
      const records = await recomputeDays(counted, { deviceId: id, from, to, profile: PROFILE, tzOffsetS: TZ_S });
      expect(records.map((r) => r.flags.includes('clock-offset'))).toEqual([false, true]);
      expect(queries.filter((sql) => sql.includes('raw_chunks')).length).toBeLessThanOrEqual(records.length);
      await counted.driver.close();
    });

    it('flags partial-day for a day with six hours of data', async () => {
      const rows = awakeSamples(deviceId, localMidnight(0) + 8 * HOUR_S, 6 * HOUR_S, { workout: { offsetS: HOUR_S, durationS: 1_800, hr: 150 } });
      await store.insertSamples(rows);
      const records = await recompute(rows);
      expect(records).toHaveLength(1);
      expect(records[0]?.flags).toEqual(['partial-day']);
      expect(records[0]?.load).toMatchObject({ value: null, reason: 'low-coverage' });
      expect(records[0]?.sleep.score.reason).toBe('no-sleep');
      expect(records[0]?.loadValidMinutes).toBe(360);
      expect(records[0]?.loadSoFar).toBeGreaterThan(0);
      expect(records[0]?.loadSoFar).toBeLessThanOrEqual(21);
    });

    it('prefers history over hrm for the same second and uses hrm where history is missing', async () => {
      const rows = simulateDays(deviceId, { days: 1 });
      const holeFrom = localMidnight(0) + 12 * HOUR_S;
      const holeTo = holeFrom + 60;
      const history = rows.filter((r) => r.t < holeFrom || r.t >= holeTo);
      const hrm: SampleRow[] = [
        ...rows.filter((r) => r.t >= holeFrom - 100 && r.t < holeFrom).map((r) => ({ ...r, source: 'hrm' as const, hr: 200 })),
        ...rows.filter((r) => r.t >= holeFrom && r.t < holeTo).map((r) => ({ ...r, source: 'hrm' as const, hr: 120 })),
      ];
      await store.insertSamples([...history, ...hrm]);
      const records = await recomputeDays(store, { deviceId, ...range(rows), profile: PROFILE, tzOffsetS: TZ_S });
      expect(records[0]?.heartRate.max).toBe(120);
    });

    it('on an empty store a range late in the data starts early enough for the carried values', async () => {
      const rows = simulateDays(deviceId, { days: 5 });
      await store.insertSamples(rows);
      const late = await recomputeDays(store, {
        deviceId,
        from: localMidnight(4) + 12 * HOUR_S,
        to: range(rows).to,
        profile: PROFILE,
        tzOffsetS: TZ_S,
      });
      expect(late).toHaveLength(5);
      const stored = await storedDays();
      expect(stored).toHaveLength(5);
      expect(stored[4]?.sleep.consistency.reason).toBeNull();
      expect(stored[0]?.sleep.consistency.reason).toBe('needs-history');
    });

    it('returns nothing without samples or for an empty range', async () => {
      expect(await recomputeDays(store, { deviceId, from: 0, to: 1_000_000, profile: PROFILE, tzOffsetS: TZ_S })).toEqual([]);
      await store.insertSamples(simulateDays(deviceId, { days: 1 }));
      expect(await recomputeDays(store, { deviceId, from: 100, to: 100, profile: PROFILE, tzOffsetS: TZ_S })).toEqual([]);
    });

    it('keeps manual workouts of a recomputed day', async () => {
      const rows = simulateDays(deviceId, { days: 2 });
      await store.insertSamples(rows);
      const first = await recompute(rows);
      const day = first[1];
      if (day === undefined) throw new Error('missing day');
      const manual = { start: day.start + 40_000, end: day.start + 42_000, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: 120, maxHr: 130, source: 'manual' as const, label: 'run' };
      await store.replaceDay({ ...day, workouts: [manual] });
      const again = await recompute(rows);
      expect(again[1]?.workouts).toEqual([manual]);
    });
  });

  describe('sleep edits', () => {
    const DAY_S = 24 * HOUR_S;

    async function recomputeAfterEdit(onset: number): Promise<DayRecord[]> {
      await recomputeDays(store, { deviceId, from: onset - DAY_S, to: Number.MAX_SAFE_INTEGER, profile: PROFILE, tzOffsetS: TZ_S });
      return storedDays();
    }

    function nightOf(day: DayRecord | undefined): DayRecord['sleep']['periods'][number] {
      const period = day?.sleep.periods.find((p) => !p.nap);
      if (period === undefined) throw new Error('missing night');
      return period;
    }

    it('a shortened night recomputes debt, score and readiness from that day on, and reverting restores the detected days', async () => {
      await saveAlgoChoice(store, 'readiness', CANDIDATE_ALGO.readinessV1);
      const rows = simulateDays(deviceId, { days: 6 });
      await store.insertSamples(rows);
      const original = await recompute(rows);
      const night = nightOf(original[3]);
      const onset = night.onset;
      const offset = night.offset + 1 - 2 * HOUR_S;
      const id = await store.saveSleepEdit({ id: null, deviceId, targetOnset: night.onset, targetOffset: night.offset, onset, offset, createdAt: 1, removed: false });

      const edited = await recomputeAfterEdit(onset);
      const day = edited[3];
      expect(day?.sleep.periods).toEqual([{ onset, offset, asleepS: 6 * HOUR_S, inBedS: 6 * HOUR_S, nap: false, source: 'edited', editId: id }]);
      expect(day?.sleep.asleepS).toBe(6 * HOUR_S);
      expect(day?.sleep.need.value).toBe(original[3]?.sleep.need.value);
      expect(day?.sleep.debt.value).toBeGreaterThan(original[3]?.sleep.debt.value ?? Infinity);
      expect(day?.sleep.score.value).toBeLessThan(original[3]?.sleep.score.value ?? -Infinity);
      expect(day?.readiness.reason).toBeNull();
      expect(day?.readiness.value).not.toBe(original[3]?.readiness.value);
      expect(day?.hrv.reason).toBeNull();
      expect(edited[4]?.sleep.need.value).toBeGreaterThan(original[4]?.sleep.need.value ?? Infinity);
      expect(edited.slice(0, 3)).toEqual(original.slice(0, 3));
      expect(await recompute(rows)).toEqual(edited);

      expect(await store.deleteSleepEdit(deviceId, id)).toBe(true);
      expect(await recomputeAfterEdit(onset)).toEqual(original);
    });

    it('stores on each day the need of the night that ended it, and the next night carries the debt, Load and naps of that day', async () => {
      const rows = simulateDays(deviceId, { days: 6, workoutDays: [3], napDays: [3] });
      await store.insertSamples(rows);
      const original = await recompute(rows);
      const night = nightOf(original[3]);
      await store.saveSleepEdit({ id: null, deviceId, targetOnset: night.onset, targetOffset: night.offset, onset: night.onset, offset: night.offset + 1 - 2 * HOUR_S, createdAt: 1, removed: false });

      const edited = await recomputeAfterEdit(night.onset);
      const day = edited[3];
      const next = edited[4];
      if (day === undefined || next === undefined || day.sleep.need.value === null || day.sleep.debt.value === null) throw new Error('missing day');
      expect(day.sleep.need.value).toBe(original[3]?.sleep.need.value);
      expect(day.sleep.debt.value).toBeCloseTo((day.sleep.need.value - 6 * HOUR_S) / 2, 2);
      const nap = day.sleep.periods.find((p) => p.nap);
      expect(nap).toBeDefined();
      expect(day.load.value).toBeGreaterThan(5);

      const inputs = nextNightNeedInputs(day);
      expect(inputs).toEqual({ debtMs: Math.round(day.sleep.debt.value * 1000), load: day.load.value, napMs: (nap?.asleepS ?? 0) * 1000 });
      expect(sleepNeedMs(inputs) / 1000).toBe(next.sleep.need.value);
      expect(next.sleep.need.value).not.toBe(day.sleep.need.value);
      expect(nextNightNeedInputs(null)).toEqual({ debtMs: 0, load: 0, napMs: 0 });
    });

    it('an earlier onset moves the day boundary and counts the added time as asleep', async () => {
      const rows = simulateDays(deviceId, { days: 4 });
      await store.insertSamples(rows);
      const original = await recompute(rows);
      const night = nightOf(original[2]);
      const onset = night.onset - HOUR_S;
      await store.saveSleepEdit({ id: null, deviceId, targetOnset: night.onset, targetOffset: night.offset, onset, offset: night.offset + 1, createdAt: 1, removed: false });

      const edited = await recomputeAfterEdit(onset);
      expect(edited[2]?.start).toBe(onset);
      expect(edited[1]?.end).toBe(onset);
      expect(edited[2]?.sleep.asleepS).toBe(9 * HOUR_S);
      expect(edited[2]?.restingHr.value).toBeCloseTo(original[2]?.restingHr.value ?? 0, 6);
      expect(edited[1]?.sleep.periods.every((p) => p.source === 'detected')).toBe(true);
    });

    it('a night moved away from all measured sleep keeps its times but gives no night values', async () => {
      const rows = simulateDays(deviceId, { days: 3 });
      await store.insertSamples(rows);
      const original = await recompute(rows);
      const night = nightOf(original[2]);
      const onset = localMidnight(2) + 8 * HOUR_S;
      await store.saveSleepEdit({ id: null, deviceId, targetOnset: night.onset, targetOffset: night.offset, onset, offset: onset + 6 * HOUR_S, createdAt: 1, removed: false });

      const edited = await recomputeAfterEdit(onset);
      expect(edited[2]?.start).toBe(onset);
      expect(edited[2]?.sleep.asleepS).toBe(6 * HOUR_S);
      expect(edited[2]?.sleep.score.reason).toBeNull();
      for (const value of [edited[2]?.hrv, edited[2]?.restingHr, edited[2]?.respiratoryRate, edited[2]?.spo2, edited[2]?.skinTempC, edited[2]?.readiness]) {
        expect(value).toMatchObject({ value: null, reason: 'missing-signal' });
      }
      expect(edited[1]?.sleep.periods.map((p) => p.source)).toEqual(['detected']);
    });

    it('a nap added by hand right after waking stays a nap and lowers the next night need', async () => {
      const rows = simulateDays(deviceId, { days: 3 });
      await store.insertSamples(rows);
      const original = await recompute(rows);
      const night = nightOf(original[1]);
      const onset = night.offset + 1 + 30 * 60;
      const id = await store.saveSleepEdit({ id: null, deviceId, targetOnset: null, targetOffset: null, onset, offset: onset + 2_700, createdAt: 1, removed: false });

      const edited = await recomputeAfterEdit(onset);
      expect(edited[1]?.sleep.periods).toEqual([
        { ...night },
        { onset, offset: onset + 2_700, asleepS: 2_700, inBedS: 2_700, nap: true, source: 'manual', editId: id },
      ]);
      expect(edited[1]?.sleep.asleepS).toBe(original[1]?.sleep.asleepS);
      const drop = (original[2]?.sleep.need.value ?? 0) - (edited[2]?.sleep.need.value ?? 0);
      expect(drop).toBeCloseTo(2_700, 6);
    });

    it('a deleted night leaves no sleep and comes back when restored, with its readings kept', async () => {
      const rows = simulateDays(deviceId, { days: 4 });
      await store.insertSamples(rows);
      const original = await recompute(rows);
      const night = nightOf(original[2]);
      const id = await store.saveSleepEdit({ id: null, deviceId, targetOnset: night.onset, targetOffset: night.offset, onset: night.onset, offset: night.offset + 1, createdAt: 1, removed: true });

      const removed = await recomputeAfterEdit(night.onset);
      expect(removed[2]?.sleep.periods.filter((p) => !p.nap)).toEqual([]);
      expect(removed[2]?.sleep.asleepS).toBeNull();
      expect(removed[2]?.sleep.score.reason).toBe('no-sleep');
      expect(await store.samplesBetween(deviceId, night.onset, night.offset + 1)).not.toEqual([]);
      expect(removed[0]).toEqual(original[0]);

      expect(await store.deleteSleepEdit(deviceId, id)).toBe(true);
      expect(await recomputeAfterEdit(night.onset)).toEqual(original);
    });

    it('a nap promoted to main sleep starts the day and undoing the edit restores the detected days', async () => {
      const rows = simulateDays(deviceId, { days: 4, napDays: [2] });
      await store.insertSamples(rows);
      const original = await recompute(rows);
      const nap = original[2]?.sleep.periods.find((p) => p.nap);
      if (nap === undefined) throw new Error('missing nap');
      const night = nightOf(original[2]);
      const id = await store.saveSleepEdit({ id: null, deviceId, targetOnset: nap.onset, targetOffset: nap.offset, onset: nap.onset, offset: nap.offset + 1, createdAt: 1, removed: false, role: 'main' });

      const promoted = await recomputeAfterEdit(nap.onset);
      const index = promoted.findIndex((d) => d.start === nap.onset);
      expect(index).toBeGreaterThan(0);
      expect(promoted[index]?.sleep.periods.find((p) => !p.nap)).toMatchObject({ onset: nap.onset, source: 'edited', editId: id });
      const before = promoted[index - 1];
      expect(before?.end).toBe(nap.onset);
      expect(before?.sleep.periods.find((p) => p.onset === night.onset)).toMatchObject({ nap: true, source: 'detected' });

      expect(await store.deleteSleepEdit(deviceId, id)).toBe(true);
      expect(await recomputeAfterEdit(nap.onset)).toEqual(original);
    });

    it('a night demoted to a nap no longer starts its day and undoing the edit restores the detected days', async () => {
      const rows = simulateDays(deviceId, { days: 4 });
      await store.insertSamples(rows);
      const original = await recompute(rows);
      const night = nightOf(original[2]);
      const id = await store.saveSleepEdit({ id: null, deviceId, targetOnset: night.onset, targetOffset: night.offset, onset: night.onset, offset: night.offset + 1, createdAt: 1, removed: false, role: 'nap' });

      const demoted = await recomputeAfterEdit(night.onset);
      const all = demoted.flatMap((d) => d.sleep.periods);
      expect(all.find((p) => p.onset === night.onset)).toMatchObject({ nap: true, source: 'edited', editId: id });
      expect(demoted.find((d) => d.day === original[2]?.day)?.start).toBe(localMidnight(2));

      await store.saveSleepEdit({ id, deviceId, targetOnset: night.onset, targetOffset: night.offset, onset: night.onset, offset: night.offset + 1, createdAt: 1, removed: false });
      const cleared = await recomputeAfterEdit(night.onset);
      expect(cleared[2]?.sleep.periods.find((p) => !p.nap)).toMatchObject({ onset: night.onset, source: 'edited' });

      expect(await store.deleteSleepEdit(deviceId, id)).toBe(true);
      expect(await recomputeAfterEdit(night.onset)).toEqual(original);
    });

    it('keeps a nap added after the newest reading', async () => {
      const rows = simulateDays(deviceId, { days: 2 });
      await store.insertSamples(rows);
      await recompute(rows);
      const newest = rows[rows.length - 1]?.t ?? 0;
      const onset = newest + 600;
      await store.saveSleepEdit({ id: null, deviceId, targetOnset: null, targetOffset: null, onset, offset: onset + 1_800, createdAt: 1, removed: false });

      const edited = await recomputeAfterEdit(onset);
      const last = edited[edited.length - 1];
      expect(last?.sleep.periods.find((p) => p.source === 'manual')).toMatchObject({ onset, asleepS: 1_800, nap: true });
      expect(last?.end).toBe(onset + 1_800);
    });
  });

  describe('rebuildFromRaw', () => {
    it('reproduces identical records from the raw frame archive', async () => {
      const rows = simulateDays(deviceId, { days: 2, workoutDays: [1] });
      const chunkSeconds = 4 * HOUR_S;
      const corrupted = 5_000;
      let archived = 0;
      for (let from = 0; from < rows.length; from += chunkSeconds) {
        const part = rows.slice(from, from + chunkSeconds);
        const frames = part.map((row, i) => toFrame(row, from + i));
        const stored: SampleRow[] = [];
        frames.forEach((frame, i) => {
          if (from + i === corrupted) {
            const bad = frame.slice();
            bad[14] = (bad[14] ?? 0) ^ 0xff;
            frames[i] = bad;
            return;
          }
          const row = decodeRow(deviceId, frame);
          if (row !== null) stored.push(row);
        });
        await store.commitChunk(
          { deviceId, endToken: null, frames, clockOffsetS: 0, receivedAt: 1 },
          stored,
          { events: [], console: [], unknownFrames: 0, syncState: syncState(deviceId) },
        );
        archived += stored.length;
      }
      const hrm: SampleRow = { ...(rows[100] as SampleRow), source: 'hrm', hr: 99, rr: [] };
      await store.insertSamples([hrm]);

      const opts = { deviceId, ...range(rows), profile: PROFILE, tzOffsetS: TZ_S };
      const before = await recomputeDays(store, opts);
      expect(before).toHaveLength(2);
      const countBefore = await store.sampleRange(deviceId);

      await store.deleteSamples(deviceId, 'history');
      await store.clearDerived(deviceId);
      expect(await store.sampleRange(deviceId)).toMatchObject({ count: 1 });
      expect(await storedDays()).toEqual([]);

      const rebuilt = await rebuildFromRaw(store, deviceId);
      expect(rebuilt).toEqual({ chunks: 12, samples: archived, signalRange: null });
      expect(archived).toBe(rows.length - 1);
      expect(await store.sampleRange(deviceId)).toEqual(countBefore);

      const after = await recomputeDays(store, opts);
      expect(after).toEqual(before);
      expect(await storedDays()).toEqual(before);
      expect(JSON.stringify(after)).toBe(JSON.stringify(before));
      const kept = await store.samplesBetween(deviceId, hrm.t, hrm.t + 1);
      expect(kept.map((s) => s.source)).toEqual(['history', 'hrm']);
    });

    it('is idempotent, drops stale derived days and keeps history that has no raw chunk', async () => {
      const rows = simulateDays(deviceId, { days: 1 });
      const frames = rows.slice(0, 600).map((row, i) => toFrame(row, i));
      const backed = frames.map((frame) => decodeRow(deviceId, frame)).filter((row): row is SampleRow => row !== null);
      await store.commitChunk(
        { deviceId, endToken: null, frames, clockOffsetS: null, receivedAt: 1 },
        backed,
        { events: [], console: [], unknownFrames: 0, syncState: syncState(deviceId) },
      );
      await store.insertSamples(rows.slice(600));
      await recompute(rows);
      expect(await storedDays()).toHaveLength(1);

      expect(await rebuildFromRaw(store, deviceId)).toEqual({ chunks: 1, samples: 600, signalRange: null });
      expect(await storedDays()).toEqual([]);
      expect(await rebuildFromRaw(store, deviceId)).toEqual({ chunks: 1, samples: 600, signalRange: null });
      expect(await store.sampleRange(deviceId)).toMatchObject({ count: rows.length });
    });

    it('never writes records from before the device owner_since', async () => {
      const rows = simulateDays(deviceId, { days: 1 }).slice(0, 10);
      const frames = rows.map((row, i) => toFrame(row, i));
      await store.commitChunk(
        { deviceId, endToken: null, frames, clockOffsetS: null, receivedAt: 1 },
        [],
        { events: [], console: [], unknownFrames: 0, syncState: syncState(deviceId) },
      );
      await store.upsertDevice({ ...DEVICE, ownerSince: (rows[4] as SampleRow).t });
      expect(await rebuildFromRaw(store, deviceId)).toEqual({ chunks: 1, samples: 6, signalRange: null });
    });
  });

  describe('wear', () => {
    async function wearEvents(events: { t: number; event: 9 | 10 }[]): Promise<void> {
      await store.commitChunk({ deviceId, endToken: null, frames: [Uint8Array.of(events.length)], clockOffsetS: 0, receivedAt: 1 }, [], {
        events: events.map((e) => ({ deviceId, t: e.t, event: e.event, name: e.event === 9 ? 'WRIST_ON' : 'WRIST_OFF', payloadHex: '' })),
        console: [],
        unknownFrames: 0,
        syncState: syncState(deviceId),
      });
    }

    it('records how long the band was worn each day', async () => {
      const rows = simulateDays(deviceId, { days: 2 });
      await store.insertSamples(rows);
      const on = (rows[0] as SampleRow).t;
      const off = on + 30 * HOUR_S;
      await wearEvents([
        { t: on, event: 9 },
        { t: off, event: 10 },
      ]);
      const days = await recompute(rows);
      expect(days.length).toBeGreaterThan(0);
      for (const day of days) {
        const worn = Math.max(0, Math.min(off, day.end) - Math.max(on, day.start));
        const known = day.end - Math.max(on, day.start);
        expect(day.worn).toEqual({ value: worn, reason: null, coverage: known / (day.end - day.start), algo: 'wear.time@1' });
      }
    });

    it('does not count seconds in which the band measured nothing because it was off the skin', async () => {
      const rows = simulateDays(deviceId, { days: 2 });
      const from = (rows[0] as SampleRow).t + 20 * HOUR_S;
      const blank = rows.map((r): SampleRow =>
        r.t >= from && r.t < from + HOUR_S ? { ...r, hr: null, rr: [], steps: null, skinTempC: null, spo2Raw: null, state: null, motionG: null } : r,
      );
      await store.insertSamples(blank);
      await wearEvents([{ t: (rows[0] as SampleRow).t, event: 9 }]);
      const days = await recompute(blank);
      const total = days.reduce((sum, d) => sum + (d.worn?.value ?? 0), 0);
      const span = days.reduce((sum, d) => sum + d.end - Math.max(d.start, (rows[0] as SampleRow).t), 0);
      expect(total).toBe(span - HOUR_S);
    });

    it('says there is no wear data for a day without wear events', async () => {
      const rows = simulateDays(deviceId, { days: 1 });
      await store.insertSamples(rows);
      const [day] = await recompute(rows);
      expect(day?.worn).toEqual({ value: null, reason: 'no-data', coverage: null, algo: 'wear.time@1' });
    });

    it('does not count SLEEP while the band says it is off the wrist', async () => {
      const rows = simulateDays(deviceId, { days: 2 });
      await store.insertSamples(rows);
      const before = (await recompute(rows)).find((d) => (d.sleep.asleepS ?? 0) > 4 * HOUR_S);
      const night = before?.sleep.periods[0];
      if (before === undefined || night === undefined) throw new Error('no night to test');
      await wearEvents([
        { t: night.onset - 60, event: 10 },
        { t: night.onset + 3 * HOUR_S, event: 9 },
      ]);
      await store.clearDerived(deviceId);
      const after = (await recompute(rows)).find((d) => d.day === before.day);
      expect(after?.sleep.asleepS ?? 0).toBeLessThanOrEqual((before.sleep.asleepS ?? 0) - 10_000);
    });
  });

  describe('deleteDataBefore', () => {
    it('removes older samples and wholly older raw chunks, keeps a straddling chunk, and rebuild stays clean', async () => {
      const rows = simulateDays(deviceId, { days: 1 }).slice(0, 30);
      const chunks = [rows.slice(0, 10), rows.slice(10, 20), rows.slice(20, 30)];
      const ids: number[] = [];
      let index = 0;
      for (const part of chunks) {
        const frames = part.map((row) => toFrame(row, index++));
        ids.push(
          await store.commitChunk(
            { deviceId, endToken: null, frames, clockOffsetS: 0, receivedAt: 1 },
            part,
            { events: [], console: [], unknownFrames: 0, syncState: syncState(deviceId) },
          ),
        );
      }
      expect(newestFrameTime(chunks[0]?.map((row, i) => toFrame(row, i)) ?? [])).toBe((rows[9] as SampleRow).t);
      const cut = (rows[15] as SampleRow).t;
      await recompute(rows);

      const result = await store.driver.transaction(async (tx) => {
        const inner = bindStore(tx);
        await inner.upsertDevice({ ...DEVICE, ownerSince: cut });
        return deleteDataBefore(inner, deviceId, cut);
      });

      expect(result).toEqual({ samples: 15, events: 0, console: 0, chunks: 1 });
      expect(await store.listChunkIds(deviceId)).toEqual([ids[1], ids[2]]);
      expect(await store.sampleRange(deviceId)).toEqual({ first: cut, last: (rows[29] as SampleRow).t, count: 15 });
      expect(await storedDays()).toEqual([]);
      expect(await rebuildFromRaw(store, deviceId)).toEqual({ chunks: 2, samples: 15, signalRange: null });
    });
  });
});

describe('stepsPerHour', () => {
  it('attributes each counter step to the local hour it was counted in', () => {
    const tz = 1_800;
    const hour = Date.UTC(2026, 2, 2, 9) / 1000 - tz;
    const samples = [
      { t: hour - 10, steps: 65_530 },
      { t: hour + 5, steps: 4 },
      { t: hour + 3_599, steps: 54 },
      { t: hour + 3_600, steps: null },
      { t: hour + 3_700, steps: 60 },
    ];
    expect(stepsPerHour(samples, tz)).toEqual([
      { t: hour - HOUR_S, steps: 0 },
      { t: hour, steps: 60 },
      { t: hour + HOUR_S, steps: 6 },
    ]);
  });

  it('returns no hours without step readings', () => {
    expect(stepsPerHour([{ t: 0, steps: null }], 0)).toEqual([]);
  });
});

describe('stepsPerHour across a clock change', () => {
  it('uses the one offset of the recompute, so a 25-hour day keeps every step in its own bucket', () => {
    const tz = 7_200;
    const start = Date.UTC(2026, 9, 25, 0) / 1000 - tz;
    const samples = Array.from({ length: 25 * 60 }, (_, i) => ({ t: start + i * 60, steps: i }));
    const hours = stepsPerHour(samples, tz);
    expect(hours).toHaveLength(25);
    expect(hours.reduce((sum, h) => sum + h.steps, 0)).toBe(25 * 60 - 1);
    expect(hours.every((h) => (h.t + tz) % HOUR_S === 0)).toBe(true);
    expect(new Set(hours.map((h) => h.t)).size).toBe(25);
  });

  it('aligns buckets to local hours for offsets that are not whole hours', () => {
    const tz = 19_800;
    const hours = stepsPerHour([{ t: 1_800 - tz + 100, steps: 1 }, { t: 1_800 - tz + 200, steps: 5 }], tz);
    expect(hours).toEqual([{ t: -tz, steps: 4 }]);
  });
});

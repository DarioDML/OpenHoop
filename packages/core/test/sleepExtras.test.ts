import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO, DEFAULT_CALIBRATION, sleepRegularity, sleepScoreRaw } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import { DAY_RECORD_VERSION, SLOTS, activeVersions, buildReport, openStore, recomputeDays, regularityRuns, regularityWindowEnd, shadowDays } from '../src/index';
import type { DayRecord, Derived, DeviceRow, FitRow, SampleRow, Store, VendorSleep } from '../src/index';
import type { DayInputs } from '../src/day/inputs';
import { sleepScores } from '../src/day/sleepScores';
import { blankDay, dayKeyAt, dayStartAt } from './dayFactory';
import { openStrictDriver } from './strictDriver';
import { TZ_S, simulateDays } from './sampleFactory';

const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: null };
const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB:CC',
  name: 'Band',
  model: '5.0',
  firmware: '50.43.2.0',
  serial: 'SN1',
  ownerSince: null,
  configSnapshot: null,
};

function range(rows: SampleRow[]): { from: number; to: number } {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) throw new Error('no rows');
  return { from: first.t, to: last.t + 1 };
}

function day(records: readonly DayRecord[], i: number): DayRecord {
  const record = records[i];
  if (record === undefined) throw new Error(`missing day ${i}`);
  return record;
}

describe('sleep regularity, bank and heart-rate dip per day', () => {
  let store: Store;
  let records: DayRecord[];
  let deviceId: number;
  let rows: SampleRow[];

  beforeAll(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
    rows = simulateDays(deviceId, { days: 9 });
    await store.insertSamples(rows);
    await recomputeDays(store, { deviceId, ...range(rows), profile: PROFILE, tzOffsetS: TZ_S });
    records = await store.listDays(deviceId, '0000-01-01', '9999-12-31');
  }, 120_000);
  afterAll(async () => {
    await store.driver.close();
  });

  it('bumps the day record version for the new values', () => {
    expect(DAY_RECORD_VERSION).toBeGreaterThanOrEqual(12);
  });

  it('stores state runs that cover the day window', () => {
    const d = day(records, 3);
    const runs = d.sleep.stateRuns ?? [];
    expect(runs.length).toBeGreaterThan(0);
    const first = runs[0];
    const last = runs[runs.length - 1];
    expect(first?.[0]).toBe(Math.ceil(d.start / 60) * 60);
    expect(last?.[1]).toBe(Math.ceil(d.end / 60) * 60);
    const asleepS = runs.reduce((sum, [start, end, asleep]) => sum + (asleep === 1 ? end - start : 0), 0);
    expect(asleepS).toBeGreaterThan(7 * 3600);
    for (let i = 1; i < runs.length; i++) expect(runs[i]?.[0]).toBe(runs[i - 1]?.[1]);
  });

  it('stores the index from the seventh night', () => {
    for (let i = 0; i < 6; i++) expect(day(records, i).sleep.regularity).toMatchObject({ value: null, reason: 'needs-history', algo: ALGO.sleepRegularity });
    for (const i of [6, 7, 8]) {
      const regularity = day(records, i).sleep.regularity;
      expect(regularity).toMatchObject({ reason: null, algo: ALGO.sleepRegularity });
      expect(regularity?.value).toBeGreaterThan(98);
      expect(regularity?.coverage).toBeGreaterThan(0.7);
    }
  });

  it('stores the bank and the dip', () => {
    for (let i = 0; i < 6; i++) expect(day(records, i).sleep.bank).toMatchObject({ value: null, reason: 'needs-history', algo: ALGO.sleepBank });
    const bank = day(records, 8).sleep.bank;
    expect(bank).toMatchObject({ reason: null, algo: ALGO.sleepBank, coverage: 9 / 14 });
    expect(bank?.value).toBeGreaterThanOrEqual(0);

    expect(day(records, 0).sleep.hrDip).toMatchObject({ value: null, reason: 'low-coverage', algo: ALGO.hrDip });
    const previous = day(records, 4);
    const today = day(records, 5);
    expect(previous.heartRate.awakeAvg).toBeGreaterThan(70);
    expect(previous.heartRate.awakeAvg).toBeLessThan(85);
    const dip = today.sleep.hrDip;
    expect(dip).toMatchObject({ reason: null, algo: ALGO.hrDip });
    expect(dip?.value).toBeGreaterThan(25);
    expect(dip?.value).toBeLessThan(40);
  });

  it('older records without state runs still parse and count as missing minutes', () => {
    const today = day(records, 8);
    const windowEnd = regularityWindowEnd(today.start, today.sleep.periods);
    const history = records.slice(0, 8).map((r, i) => (i === 7 ? r : { ...r, sleep: { ...r.sleep, stateRuns: undefined } }));
    const runs = regularityRuns(history, today.sleep.stateRuns ?? [], windowEnd);
    expect(runs.length).toBeGreaterThan(0);
    expect(sleepRegularity(runs, windowEnd)).toMatchObject({ ok: false, reason: 'needs-history' });
    const full = regularityRuns(records.slice(0, 8), today.sleep.stateRuns ?? [], windowEnd);
    expect(sleepRegularity(full, windowEnd)).toMatchObject({ ok: true });
  });

  it('the developer tool lists the fitted Sleep-score version', async () => {
    const days = await shadowDays(store, { deviceId, ...range(rows), profile: PROFILE, tzOffsetS: TZ_S });
    const fittedEntries = days.flatMap((d) => (d.values.sleepScore ?? []).filter((v) => v.algo === CANDIDATE_ALGO.sleepScore));
    expect(fittedEntries).toHaveLength(days.length);
    expect(fittedEntries[3]?.features).toMatchObject({ base: expect.any(Number), eff: expect.any(Number) });
    const sleeps: VendorSleep[] = records.map((r) => {
      const main = r.sleep.periods.find((p) => !p.nap);
      if (main === undefined) throw new Error('no main night');
      return {
        onset: main.onset,
        wake: main.offset + 1,
        tzOffsetS: TZ_S,
        day: r.day,
        nap: false,
        performancePct: 80,
        asleepMin: null,
        inBedMin: null,
        lightMin: null,
        deepMin: null,
        remMin: null,
        awakeMin: null,
        efficiencyPct: null,
        consistencyPct: null,
        respiratoryRate: null,
      };
    });
    const report = buildReport(days, { cycles: [], sleeps, workouts: [], journal: [] }, SLOTS);
    const sleepScore = report.metrics.find((m) => m.metric === 'sleepScore');
    expect(sleepScore?.versions.map((v) => [v.algo, v.kind])).toContainEqual([CANDIDATE_ALGO.sleepScore, 'fitted']);
  }, 120_000);
});

describe('Sleep score with efficiency (fitted, developer only)', () => {
  const fitted = SLOTS.sleepScore.fitted.find((f) => f.algo === CANDIDATE_ALGO.sleepScore);
  if (fitted === undefined) throw new Error('no fitted Sleep-score version');
  const rowsOf = (n: number, eff: (i: number) => number): FitRow[] =>
    Array.from({ length: n }, (_, i) => ({ features: { base: 60 + i, eff: eff(i) }, reference: 60 + i + 0.4 * eff(i) }));

  it('the fitted weight is recovered', () => {
    expect(fitted.fit(rowsOf(12, (i) => i - 5))).toMatchObject({ w: expect.closeTo(0.4, 9) });
  });

  it('needs 10 rows and some spread in efficiency', () => {
    expect(fitted.fit(rowsOf(9, (i) => i - 5))).toBeNull();
    expect(fitted.fit(rowsOf(12, () => 0))).toBeNull();
  });

  it('predict clamps to 0-100', () => {
    expect(fitted.predict({ base: 70, eff: 5 }, { w: 0.4 })).toBeCloseTo(72, 9);
    expect(fitted.predict({ base: 98, eff: 10 }, { w: 0.4 })).toBe(100);
    expect(fitted.predict({ base: 2, eff: -10 }, { w: 0.4 })).toBe(0);
    expect(fitted.predict({ base: 70 }, { w: 0.4 })).toBeNull();
  });

  it('features are the raw score and efficiency against 85 %', () => {
    const input = { asleepMs: 27e6, needMs: 30e6, consistency: 70, efficiency: 90, calibration: DEFAULT_CALIBRATION };
    expect(fitted.features(input)).toEqual({ base: sleepScoreRaw(input, DEFAULT_CALIBRATION), eff: 5 });
    expect(fitted.features({ ...input, efficiency: null })).toBeNull();
  });
});

describe("sleep bank against each night's own need", () => {
  const HOUR = 3_600;
  const known = (value: number): Derived => ({ value, reason: null, coverage: 1, algo: ALGO.sleepNeed });
  const history = Array.from({ length: 13 }, (_, i) =>
    blankDay(i, {
      sleep: { ...blankDay(i).sleep, need: known(8 * HOUR + (i === 0 ? 0 : HOUR / 2)), debt: known(HOUR / 2), asleepS: 7 * HOUR },
    }),
  );

  it('leaves out the debt carried into each night', () => {
    const d: DayInputs = {
      key: dayKeyAt(13),
      start: dayStartAt(13),
      end: dayStartAt(13) + 86_400,
      tz: 3_600,
      zones: [{ from: 0, offsetS: 3_600 }],
      year: 2026,
      running: false,
      samples: [],
      main: null,
      measured: null,
      periods: [],
      stageEpochs: [],
      wear: [],
      activities: [],
      history,
      existing: null,
      profile: PROFILE,
      calibration: DEFAULT_CALIBRATION,
      slots: SLOTS,
      versions: activeVersions(SLOTS, {}),
      shadow: null,
    };
    const expected = Array.from({ length: 13 }, (_, i) => Math.exp(-(i + 2) / 4) * HOUR).reduce((a, b) => a + b, 0);
    expect(sleepScores(d).bank).toMatchObject({ reason: null, value: expect.closeTo(expected, 6), coverage: 13 / 14 });
  });
});

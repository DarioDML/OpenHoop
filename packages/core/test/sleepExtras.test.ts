import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALGO, sleepRegularity } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import { DAY_RECORD_VERSION, openStore, recomputeDays, regularityRuns, regularityWindowEnd } from '../src/index';
import type { DayRecord, DeviceRow, SampleRow, Store } from '../src/index';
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

  beforeAll(async () => {
    store = await openStore(openStrictDriver());
    const deviceId = (await store.upsertDevice(DEVICE)).id;
    const rows = simulateDays(deviceId, { days: 9 });
    await store.insertSamples(rows);
    await recomputeDays(store, { deviceId, ...range(rows), profile: PROFILE, tzOffsetS: TZ_S });
    records = await store.listDays(deviceId, '0000-01-01', '9999-12-31');
  }, 120_000);
  afterAll(async () => {
    await store.driver.close();
  });

  it('bumps the day record version for the new values', () => {
    expect(DAY_RECORD_VERSION).toBe(12);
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
});

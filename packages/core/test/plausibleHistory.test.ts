import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALGO } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import { openStore, recomputeDays } from '../src/index';
import type { DayRecord, Derived, DeviceRow, SampleRow, Store } from '../src/index';
import { blankDay } from './dayFactory';
import { openStrictDriver } from './strictDriver';
import { TZ_S, simulateDays } from './sampleFactory';

const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: null };
const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA:BB:CC', name: 'Band', model: '5.0', firmware: '50.43.2.0', serial: 'SN1', ownerSince: null, configSnapshot: null };
const NIGHTS = 40;
const LAST_HISTORY_INDEX = 58;

function measured(value: number, algo: string): Derived {
  return { value, reason: null, coverage: 1, algo };
}

function historyDay(deviceId: number, i: number, restingHr: Derived): DayRecord {
  const sign = i % 2 === 1 ? 1 : -1;
  const blank = blankDay(LAST_HISTORY_INDEX - NIGHTS + 1 + i, { deviceId });
  return {
    ...blank,
    sleep: { ...blank.sleep, score: measured(80, ALGO.sleepScore) },
    hrv: measured(60 * (1 + 0.05 * sign), ALGO.hrv),
    restingHr,
    respiratoryRate: measured(14 + 0.3 * sign, ALGO.respiratory),
    skinTempC: measured(34 + 0.1 * sign, ALGO.skinTemp),
  };
}

interface Seeded {
  store: Store;
  days: DayRecord[];
}

async function seeded(restingHrOf: (i: number) => Derived): Promise<Seeded> {
  const store = await openStore(openStrictDriver());
  const deviceId = (await store.upsertDevice(DEVICE)).id;
  for (let i = 0; i < NIGHTS; i++) await store.replaceDay(historyDay(deviceId, i, restingHrOf(i)));
  const rows: SampleRow[] = simulateDays(deviceId, { days: 2 });
  await store.insertSamples(rows);
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) throw new Error('no rows');
  await recomputeDays(store, { deviceId, from: first.t, to: last.t + 1, profile: PROFILE, tzOffsetS: TZ_S });
  return { store, days: await store.listDays(deviceId, '2026-03-01', '9999-12-31') };
}

describe('stored values that cannot be right stay out of baselines', () => {
  let implausible: Seeded;
  let missing: Seeded;
  const odd = (i: number): boolean => i % 4 === 0;

  beforeAll(async () => {
    implausible = await seeded((i) => (odd(i) ? measured(240, ALGO.restingHr) : measured(55 + (i % 2), ALGO.restingHr)));
    missing = await seeded((i) => (odd(i) ? { value: null, reason: 'no-data', coverage: null, algo: ALGO.restingHr } : measured(55 + (i % 2), ALGO.restingHr)));
  }, 240_000);

  afterAll(async () => {
    for (const s of [implausible, missing]) await s.store.driver.close();
  });

  it('a resting heart rate of 240 bpm counts as no value, and the stored history keeps it', async () => {
    expect(implausible.days.length).toBeGreaterThan(0);
    const pick = (d: DayRecord): unknown => [d.readiness.value, d.offNight?.signals, d.load.value, d.hrvTrend?.meanLn];
    expect(implausible.days.map(pick)).toEqual(missing.days.map(pick));
    const stored = await implausible.store.listDays(implausible.days[0]?.deviceId ?? 0, '0000-01-01', '2026-02-28');
    expect(stored.filter((d) => d.restingHr.value === 240)).toHaveLength(NIGHTS / 4);
  });
});

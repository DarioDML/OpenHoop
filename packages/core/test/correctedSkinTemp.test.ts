import { afterEach, describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO } from '@openhoop/analytics';
import { openStore, plausibleDay, recomputeDays, saveAlgoChoice } from '../src/index';
import type { DayRecord, DeviceRow, Store } from '../src/index';
import { blankDay } from './dayFactory';
import { TZ_S, simulateDays } from './sampleFactory';
import { openStrictDriver } from './strictDriver';

const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA:BB:CC', name: 'Band', model: '5.0', firmware: '1', serial: 'S', ownerSince: null, configSnapshot: null };
const ROOM = [25, 28, 26, 29, 27, 30, 24, 28, 26, 27];
const SKIN_AT_27 = 32.4;
const SLOPE = 0.5;
const TONIGHT_ROOM = 29;

describe('skin temperature change corrected with the second sensor', () => {
  let store: Store;
  afterEach(async () => {
    await store.driver.close();
  });

  async function night(options: { nights?: number; auxC?: number | null; corrected?: boolean } = {}): Promise<DayRecord> {
    const { nights = 10, auxC = TONIGHT_ROOM, corrected = true } = options;
    store = await openStore(openStrictDriver());
    const deviceId = (await store.upsertDevice(DEVICE)).id;
    for (let i = 0; i < nights; i++) {
      const room = ROOM[i % ROOM.length] ?? 27;
      await store.replaceDay({
        ...blankDay(i - nights, { deviceId }),
        skinTempC: { value: SKIN_AT_27 + SLOPE * (room - 27), reason: null, coverage: 1, algo: ALGO.skinTemp },
        skinTempAuxC: room,
      });
    }
    const rows = simulateDays(deviceId, { days: 1 }).map((row) => ({ ...row, auxTempC: auxC }));
    await store.insertSamples(rows);
    if (corrected) await saveAlgoChoice(store, 'skinTemp', CANDIDATE_ALGO.skinTempCorrected);
    await recomputeDays(store, { deviceId, from: rows[0]?.t ?? 0, to: (rows.at(-1)?.t ?? 0) + 1, profile: { maxHr: null, birthYear: 1990, restingHr: null }, tzOffsetS: TZ_S });
    const day = (await store.listDays(deviceId, '2026-03-02', '9999-12-31'))[0];
    if (day === undefined) throw new Error('no day');
    return day;
  }

  it('takes out what the second sensor explains and keeps the measured temperature', async () => {
    const day = await night();
    const measured = day.skinTempC.value ?? 0;
    expect(day.skinTempAuxC).toBeCloseTo(TONIGHT_ROOM, 9);
    expect(day.skinTempDeviationC).toMatchObject({ reason: null, algo: 'temp.night-mean@3' });
    expect(day.skinTempDeviationC.value).toBeCloseTo(measured - (SKIN_AT_27 + SLOPE * (TONIGHT_ROOM - 27)), 1);
    await store.driver.close();
    const standard = await night({ corrected: false });
    expect(standard.skinTempC.value).toBe(measured);
    expect(standard.skinTempDeviationC.value).toBeCloseTo((day.skinTempDeviationC.value ?? 0) + 1, 0);
    expect(standard.offNight).toEqual(day.offNight);
  });

  it('gives no change before seven nights', async () => {
    expect((await night({ nights: 6 })).skinTempDeviationC).toMatchObject({ value: null, reason: 'needs-history' });
  });

  it('gives no change when tonight has no second temperature', async () => {
    const day = await night({ auxC: null });
    expect(day.skinTempAuxC).toBeNull();
    expect(day.skinTempC.value).not.toBeNull();
    expect(day.skinTempDeviationC).toMatchObject({ value: null, reason: 'missing-signal' });
  });

  it('sets the second temperature aside with an impossible night', async () => {
    const day = await night();
    const impossible = plausibleDay({ ...day, sleep: { ...day.sleep, periods: day.sleep.periods.map((p) => (p.nap ? p : { ...p, offset: p.onset + 40 * 3_600 })) } });
    expect(impossible.skinTempC.value).toBeNull();
    expect(impossible.skinTempAuxC).toBeNull();
  });
});

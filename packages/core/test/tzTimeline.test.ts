import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { localDayStart, noteTzOffset, openStore, parseTzTimeline, serializeTzTimeline, tzOffsetAt, tzOffsetsBetween, tzTimelineKey, wipeAllData } from '../src/index';
import type { DeviceRow, Store, TzTimeline } from '../src/index';
import { blankDay, dayStartAt } from './dayFactory';
import { lcg } from './sampleFactory';
import { openStrictDriver } from './strictDriver';

const HOUR_S = 3_600;
const DAY_S = 24 * HOUR_S;
const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA:BB:CC', name: 'Band', model: '5.0', firmware: null, serial: null, ownerSince: null, configSnapshot: null };

describe('the stored history of time zones', () => {
  let store: Store;
  let deviceId: number;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
  });
  afterEach(async () => {
    await store.driver.close();
  });

  const stored = async (id = deviceId): Promise<TzTimeline | null> => parseTzTimeline(await store.getSetting(tzTimelineKey(id)));
  const constant = (hours: number) => (): number => hours * HOUR_S;

  it('starts from the offsets the stored days carry, before the offset of today', async () => {
    for (let i = 0; i < 6; i++) await store.replaceDay(blankDay(i, { deviceId, tzOffsetS: (i < 3 ? 1 : -8) * HOUR_S }));
    const now = dayStartAt(20);
    await noteTzOffset(store, deviceId, now, constant(9));
    expect(await stored()).toEqual([
      { from: dayStartAt(0), offsetS: HOUR_S },
      { from: dayStartAt(3), offsetS: -8 * HOUR_S },
      { from: now, offsetS: 9 * HOUR_S },
    ]);
  });

  it('is filled from the stored days once and keeps what it knows when they change', async () => {
    await store.replaceDay(blankDay(0, { deviceId }));
    await noteTzOffset(store, deviceId, dayStartAt(1), constant(1));
    const first = await stored();
    await store.replaceDay(blankDay(0, { deviceId, tzOffsetS: -8 * HOUR_S }));
    await noteTzOffset(store, deviceId, dayStartAt(2), constant(1));
    expect(await stored()).toEqual(first);
  });

  it('leaves out stored days that lie in the future', async () => {
    await store.replaceDay(blankDay(0, { deviceId }));
    await store.replaceDay(blankDay(40, { deviceId, tzOffsetS: 5 * HOUR_S }));
    await noteTzOffset(store, deviceId, dayStartAt(1), constant(1));
    expect(await stored()).toEqual([{ from: dayStartAt(0), offsetS: HOUR_S }]);
  });

  it('starts with the offset of today on a band without days', async () => {
    await noteTzOffset(store, deviceId, dayStartAt(3), constant(2));
    expect(await stored()).toEqual([{ from: dayStartAt(3), offsetS: 2 * HOUR_S }]);
  });

  it('writes only when the offset changed, and nothing for a phone whose date went back', async () => {
    await noteTzOffset(store, deviceId, dayStartAt(3), constant(2));
    let writes = 0;
    const counting = { ...store, setSetting: (key: string, value: string) => (writes++, store.setSetting(key, value)) };
    await noteTzOffset(counting, deviceId, dayStartAt(4), constant(2));
    await noteTzOffset(counting, deviceId, dayStartAt(1), constant(0));
    expect(writes).toBe(0);
    await noteTzOffset(counting, deviceId, dayStartAt(5), constant(3));
    expect(writes).toBe(1);
  });

  it('notices a new zone again after a change that was noted under a wrong date in the future', async () => {
    await store.replaceDay(blankDay(0, { deviceId }));
    await noteTzOffset(store, deviceId, dayStartAt(1), constant(1));
    await noteTzOffset(store, deviceId, dayStartAt(400), constant(5));
    await noteTzOffset(store, deviceId, dayStartAt(2), constant(1));
    expect(await stored()).toEqual([{ from: dayStartAt(0), offsetS: HOUR_S }]);
    await noteTzOffset(store, deviceId, dayStartAt(3), constant(-8));
    expect(await stored()).toEqual([
      { from: dayStartAt(0), offsetS: HOUR_S },
      { from: dayStartAt(3), offsetS: -8 * HOUR_S },
    ]);
  });

  it('keeps a real trip when the date of the phone goes back to before it', async () => {
    for (let i = 0; i < 6; i++) await store.replaceDay(blankDay(i, { deviceId, tzOffsetS: (i < 3 ? 1 : 9) * HOUR_S }));
    await noteTzOffset(store, deviceId, dayStartAt(6), constant(9));
    const trip = await stored();
    await noteTzOffset(store, deviceId, dayStartAt(1), constant(9));
    expect(await stored()).toEqual(trip);
  });

  it('keeps the zones of the stored days when the clock of the phone was never set', async () => {
    for (let i = 0; i < 6; i++) await store.replaceDay(blankDay(i, { deviceId, tzOffsetS: (i < 3 ? 1 : 9) * HOUR_S }));
    await noteTzOffset(store, deviceId, 5_000, constant(0));
    expect(await stored()).toEqual([
      { from: dayStartAt(0), offsetS: HOUR_S },
      { from: dayStartAt(3), offsetS: 9 * HOUR_S },
    ]);
  });

  it('keeps one history per band', async () => {
    const other = (await store.upsertDevice({ ...DEVICE, bleId: 'DD:EE:FF' })).id;
    await store.replaceDay(blankDay(0, { deviceId }));
    await store.replaceDay(blankDay(0, { deviceId: other, tzOffsetS: 9 * HOUR_S }));
    for (const id of [deviceId, other]) await noteTzOffset(store, id, dayStartAt(1), constant(1));
    expect(await stored()).toEqual([{ from: dayStartAt(0), offsetS: HOUR_S }]);
    expect(await stored(other)).toEqual([
      { from: dayStartAt(0), offsetS: 9 * HOUR_S },
      { from: dayStartAt(1), offsetS: HOUR_S },
    ]);
  });

  it('dates a clock change at home from the night it happened, also when the app is opened days later', async () => {
    const change = Date.UTC(2026, 2, 29, 1) / 1000;
    const brussels = (t: number): number => (t < change ? 1 : 2) * HOUR_S;
    await noteTzOffset(store, deviceId, change - 10 * DAY_S, brussels);
    await noteTzOffset(store, deviceId, change + 3 * DAY_S + 4_321, brussels);
    expect(await stored()).toEqual([
      { from: change - 10 * DAY_S, offsetS: HOUR_S },
      { from: change, offsetS: 2 * HOUR_S },
    ]);
  });

  it('dates a trip from the moment it was noticed, also shortly after a clock change there', async () => {
    const change = Date.UTC(2026, 2, 29, 1) / 1000;
    const athens = (t: number): number => (t < change ? 2 : 3) * HOUR_S;
    await noteTzOffset(store, deviceId, change - 10 * DAY_S, constant(1));
    await noteTzOffset(store, deviceId, change + DAY_S, athens);
    expect((await stored())?.[1]).toEqual({ from: change + DAY_S, offsetS: 3 * HOUR_S });
  });

  it('starts over from the stored days when the setting cannot be read', async () => {
    for (const broken of ['', 'x', '{}', '[]', '[[1]]', '[[1,"2"]]', '[[5,0],[5,3600]]', '[[1,900000]]']) expect(parseTzTimeline(broken)).toBeNull();
    await store.replaceDay(blankDay(0, { deviceId, tzOffsetS: 5 * HOUR_S }));
    await store.setSetting(tzTimelineKey(deviceId), '[[5,0],[5,3600]]');
    await noteTzOffset(store, deviceId, dayStartAt(1), constant(5));
    expect(await stored()).toEqual([{ from: dayStartAt(0), offsetS: 5 * HOUR_S }]);
  });

  it('is gone after deleting all data', async () => {
    await noteTzOffset(store, deviceId, dayStartAt(3), constant(2));
    await wipeAllData(store.driver);
    expect(await store.getSetting(tzTimelineKey(deviceId))).toBeNull();
  });
});

describe('where local days start', () => {
  const midnight = (day: number, hours: number): number => day * DAY_S - hours * HOUR_S;

  it('is midnight without a change, and before the first one', () => {
    expect(localDayStart([{ from: 0, offsetS: HOUR_S }], 20_000)).toBe(midnight(20_000, 1));
    expect(localDayStart([{ from: midnight(20_010, 1), offsetS: HOUR_S }], 20_000)).toBe(midnight(20_000, 1));
  });

  it('gives a longer day after a flight west and a shorter one after a flight east', () => {
    const noon = midnight(20_000, 1) + 12 * HOUR_S;
    const west: TzTimeline = [{ from: 0, offsetS: HOUR_S }, { from: noon, offsetS: -8 * HOUR_S }];
    expect(localDayStart(west, 20_001) - localDayStart(west, 20_000)).toBe(33 * HOUR_S);
    const east: TzTimeline = [{ from: 0, offsetS: HOUR_S }, { from: noon, offsetS: 9 * HOUR_S }];
    expect(localDayStart(east, 20_001) - localDayStart(east, 20_000)).toBe(16 * HOUR_S);
  });

  it('never starts a day before the one before it, whatever the zones', () => {
    const rand = lcg(7);
    for (let run = 0; run < 300; run++) {
      const timeline = [{ from: midnight(20_000, 0), offsetS: Math.round(rand() * 26 - 12) * HOUR_S }];
      let at = timeline[0]?.from ?? 0;
      for (let i = 0; i < 6; i++) {
        at += 1 + Math.floor(rand() * 2 * DAY_S);
        timeline.push({ from: at, offsetS: Math.round(rand() * 26 - 12) * HOUR_S });
      }
      const starts = Array.from({ length: 20 }, (_, i) => localDayStart(timeline, 19_995 + i));
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
      starts.forEach((start, i) => expect(Math.floor((start + tzOffsetAt(timeline, start)) / DAY_S)).toBeGreaterThanOrEqual(19_995 + i));
    }
  });

  it('lists the offsets in force in a stretch of time', () => {
    const timeline: TzTimeline = [{ from: 100, offsetS: 0 }, { from: 200, offsetS: HOUR_S }, { from: 300, offsetS: 2 * HOUR_S }];
    expect(tzOffsetsBetween(timeline, 150, 200)).toEqual([0, HOUR_S]);
    expect(tzOffsetsBetween(timeline, 0, 50)).toEqual([0]);
    expect(parseTzTimeline(serializeTzTimeline(timeline))).toEqual(timeline);
  });
});

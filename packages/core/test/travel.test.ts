import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Profile } from '@openhoop/analytics';
import { noteTzOffset, openStore, recomputeDays, serializeTzTimeline, tzTimelineKey } from '../src/index';
import type { DayRecord, DeviceRow, SampleRow, Store, TzTimeline } from '../src/index';
import { awakeSamples, nightSamples } from './sampleFactory';
import { openStrictDriver } from './strictDriver';

const HOUR_S = 3_600;
const DAY_S = 24 * HOUR_S;
const HOME = HOUR_S;
const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: null };
const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA:BB:CC', name: 'Band', model: '5.0', firmware: null, serial: null, ownerSince: null, configSnapshot: null };

const midnight = (day: number, offsetS: number): number => Date.UTC(2026, 2, 1 + day) / 1000 - offsetS;
const keyOf = (day: number): string => new Date(Date.UTC(2026, 2, 1 + day)).toISOString().slice(0, 10);
const keys = (count: number, from = 0): string[] => Array.from({ length: count }, (_, i) => keyOf(from + i));

describe('days and nights across time zones', () => {
  let store: Store;
  let deviceId: number;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
  });
  afterEach(async () => {
    await store.driver.close();
  });

  /** A night from 23:00 to 07:00 local time that belongs to this day, with an hour awake after it. */
  function night(day: number, offsetS: number, hours = 8): SampleRow[] {
    const start = midnight(day, offsetS) - HOUR_S;
    return [...nightSamples(deviceId, start, hours * HOUR_S, { seed: 100 + day }), ...awakeSamples(deviceId, start + hours * HOUR_S, HOUR_S)];
  }

  async function sleep(days: readonly number[], offsetS: number): Promise<void> {
    for (const day of days) await store.insertSamples(night(day, offsetS));
  }

  const note = (nowS: number, offsetS: number): Promise<void> => noteTzOffset(store, deviceId, nowS, () => offsetS);
  const recompute = (tzOffsetS: number, from = 0): Promise<DayRecord[]> => recomputeDays(store, { deviceId, from, to: Number.MAX_SAFE_INTEGER, profile: PROFILE, tzOffsetS });
  const stored = (): Promise<DayRecord[]> => store.listDays(deviceId, '0000-01-01', '9999-12-31');
  const mainNights = (days: readonly DayRecord[]): string[] => days.filter((d) => d.sleep.periods.some((p) => !p.nap)).map((d) => d.day);
  const span = (count: number, from = 0): number[] => Array.from({ length: count }, (_, i) => from + i);

  function expectNoGapOrOverlap(days: readonly DayRecord[]): void {
    for (const [i, day] of days.entries()) {
      expect(day.end).toBeGreaterThan(day.start);
      const next = days[i + 1];
      if (next !== undefined) expect(next.start).toBe(day.end);
    }
  }

  it('keeps ten nights at home when every day is calculated again nine hours further west', async () => {
    await sleep(span(10), HOME);
    const before = await recompute(HOME);
    expect(mainNights(before)).toEqual(keys(10));
    await note(midnight(10, HOME), -8 * HOUR_S);
    await recompute(-8 * HOUR_S);
    expect(await stored()).toEqual(before);
  }, 120_000);

  for (const [name, away] of [['west', -8 * HOUR_S], ['east', 9 * HOUR_S]] as const) {
    it(`keeps the nights of a trip ${name} when every day is calculated again at home, without a gap or overlap`, async () => {
      await sleep(span(4), HOME);
      await note(midnight(0, HOME), HOME);
      await recompute(HOME);
      await note(midnight(3, HOME) + 20 * HOUR_S, away);
      await sleep(span(4, 5), away);
      await note(midnight(8, away) + 20 * HOUR_S, HOME);
      await sleep(span(2, 10), HOME);
      for (const day of [4, 9]) await store.insertSamples(awakeSamples(deviceId, midnight(day, HOME) + 12 * HOUR_S, HOUR_S));
      await recompute(HOME);
      const days = await stored();
      expect(mainNights(days)).toEqual([...keys(4), ...keys(4, 5), ...keys(2, 10)]);
      expect(days.filter((d) => d.sleep.periods.some((p) => p.nap))).toEqual([]);
      expectNoGapOrOverlap(days);
      expect(days.find((d) => d.day === keyOf(6))?.tzOffsetS).toBe(away);
      expect(days.find((d) => d.day === keyOf(10))?.tzOffsetS).toBe(HOME);
      const again = (await recompute(HOME, midnight(9, HOME))).map((d) => d.day);
      expect(again).toContain(keyOf(11));
      expect(await stored()).toEqual(days);
    }, 120_000);
  }

  it('keeps a night abroad when the app is opened only after waking up', async () => {
    await sleep(span(3), HOME);
    await note(midnight(0, HOME), HOME);
    await sleep([4], -8 * HOUR_S);
    await note(midnight(4, -8 * HOUR_S) + 8 * HOUR_S, -8 * HOUR_S);
    await recompute(-8 * HOUR_S);
    const days = await stored();
    expect(mainNights(days)).toEqual([...keys(3), keyOf(4)]);
    expect(days.find((d) => d.day === keyOf(4))?.tzOffsetS).toBe(-8 * HOUR_S);
  }, 120_000);

  it('keeps the last night at home when the phone changes zone a few hours after waking up', async () => {
    await sleep(span(3), HOME);
    await note(midnight(0, HOME), HOME);
    await note(midnight(2, HOME) + 9 * HOUR_S, -8 * HOUR_S);
    await recompute(-8 * HOUR_S);
    expect(mainNights(await stored())).toEqual(keys(3));
  }, 120_000);

  for (const [name, hours] of [['forward', 1], ['back', -1]] as const) {
    it(`gives full consistency for the same bed times when the clocks go ${name}`, async () => {
      const later = HOME + hours * HOUR_S;
      const change = midnight(3, HOME) + 2 * HOUR_S;
      const clock = (t: number): number => (t < change ? HOME : later);
      await sleep(span(3), HOME);
      const bed = midnight(3, HOME) - HOUR_S;
      const wake = midnight(3, later) + 7 * HOUR_S;
      await store.insertSamples([...nightSamples(deviceId, bed, wake - bed, { seed: 103 }), ...awakeSamples(deviceId, wake, HOUR_S)]);
      await sleep(span(2, 4), later);
      await noteTzOffset(store, deviceId, midnight(0, HOME), clock);
      await noteTzOffset(store, deviceId, midnight(4, later) + 12 * HOUR_S, clock);
      await recompute(later);
      const days = await stored();
      expect(mainNights(days)).toEqual(keys(6));
      expect(days.map((d) => d.tzOffsetS)).toEqual([HOME, HOME, HOME, later, later, later]);
      for (const day of days.slice(3)) expect(day.sleep.consistency.value).toBeCloseTo(100, 0);
      expectNoGapOrOverlap(days);
    }, 120_000);
  }

  it('gives every moment to exactly one day, whatever the phone did with its zone', async () => {
    const at = midnight(0, 0);
    const jumps: TzTimeline[] = [
      [{ from: at, offsetS: -10 * HOUR_S }, { from: at + 3 * DAY_S, offsetS: 14 * HOUR_S }],
      [{ from: at, offsetS: 14 * HOUR_S }, { from: at + 3 * DAY_S, offsetS: -12 * HOUR_S }, { from: at + 3 * DAY_S + 5 * HOUR_S, offsetS: 13 * HOUR_S }],
      [{ from: at, offsetS: 9 * HOUR_S }, { from: at + 2 * DAY_S + 20 * HOUR_S, offsetS: -10 * HOUR_S }],
    ];
    await sleep(span(6), 9 * HOUR_S);
    const bounds = await store.sampleBounds(deviceId);
    for (const timeline of jumps) {
      await store.setSetting(tzTimelineKey(deviceId), serializeTzTimeline(timeline));
      await recompute(0);
      const days = await stored();
      expect(days[days.length - 1]?.end).toBe((bounds?.last ?? 0) + 1);
      expect(days[0]?.start).toBeLessThanOrEqual(bounds?.first ?? 0);
      const byStart = [...days].sort((a, b) => a.start - b.start);
      expect(byStart).toEqual(days);
      for (const [i, day] of days.entries()) expect(day.end).toBeLessThanOrEqual(days[i + 1]?.start ?? Number.POSITIVE_INFINITY);
      const asleepS = days.flatMap((d) => d.sleep.periods).reduce((sum, p) => sum + p.asleepS, 0);
      expect(asleepS).toBe(6 * 8 * HOUR_S);
    }
  }, 240_000);

  describe('with a stored day that cannot be read', () => {
    const damage = (day: number): Promise<unknown> => store.driver.run('UPDATE daily_metrics SET record = ? WHERE device_id = ? AND day = ?', ['{"day":', deviceId, keyOf(day)]);

    it('still notes the time zone from the other days', async () => {
      await sleep(span(3), HOME);
      await recompute(HOME);
      await damage(1);
      await note(midnight(4, HOME), HOME);
      expect(await store.getSetting(tzTimelineKey(deviceId))).toBe(serializeTzTimeline([{ from: midnight(0, HOME) - HOUR_S, offsetS: HOME }]));
    });

    it('works that day out again and gives the same days as before', async () => {
      await sleep(span(4), HOME);
      const before = await recompute(HOME);
      await damage(1);
      await recompute(HOME, midnight(1, HOME));
      expect(await stored()).toEqual(before);
    });

    it('leaves the row of a day without readings alone and finishes the others', async () => {
      await sleep(span(3), HOME);
      const before = await recompute(HOME);
      const last = before.at(-1);
      if (last === undefined) throw new Error('No day was calculated');
      await store.replaceDay({ ...last, day: keyOf(6) });
      await damage(6);
      await recompute(HOME);
      expect(await stored()).toEqual(before);
      expect(await store.driver.all('SELECT record FROM daily_metrics WHERE day = ?', [keyOf(6)])).toEqual([{ record: '{"day":' }]);
    });
  });
});

describe('day records that a new calculation no longer gives', () => {
  let store: Store;
  let deviceId: number;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
  });
  afterEach(async () => {
    await store.driver.close();
  });

  const nights = (count: number, offsetS: number): SampleRow[] =>
    Array.from({ length: count }, (_, day) => {
      const start = midnight(day, offsetS) - HOUR_S;
      return [...nightSamples(deviceId, start, 8 * HOUR_S, { seed: 100 + day }), ...awakeSamples(deviceId, start + 8 * HOUR_S, HOUR_S)];
    }).flat();
  const recompute = (tzOffsetS: number): Promise<DayRecord[]> => recomputeDays(store, { deviceId, from: 0, to: Number.MAX_SAFE_INTEGER, profile: PROFILE, tzOffsetS });
  const stored = (): Promise<DayRecord[]> => store.listDays(deviceId, '0000-01-01', '9999-12-31');

  it('are removed, so the first night does not count twice', async () => {
    await store.insertSamples(nights(3, 9 * HOUR_S));
    const right = await recompute(9 * HOUR_S);
    await recompute(-8 * HOUR_S);
    await recompute(9 * HOUR_S);
    expect(await stored()).toEqual(right);
    await recompute(14 * HOUR_S);
    await recompute(9 * HOUR_S);
    expect(await stored()).toEqual(right);
    for (const table of ['sleeps', 'workouts']) {
      const rows = await store.driver.all<{ day: string }>(`SELECT DISTINCT day FROM ${table} WHERE device_id = ?`, [deviceId]);
      expect(right.map((d) => d.day)).toEqual(expect.arrayContaining(rows.map((r) => r.day)));
    }
  }, 120_000);

  it('stay when they hold a workout added by hand, or no reading is left to calculate them from', async () => {
    await store.insertSamples(nights(3, HOME));
    const days = await recompute(HOME);
    const first = days[0];
    if (first === undefined) throw new Error('no day');
    const manual = { start: first.start + 100, end: first.start + 2_000, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: 120, maxHr: 130, source: 'manual' as const, label: 'run' };
    await store.replaceDay({ ...first, day: keyOf(-1), workouts: [manual] });
    await store.replaceDay({ ...first, day: keyOf(-20), start: first.start - 20 * DAY_S, end: first.end - 20 * DAY_S });
    await recompute(HOME);
    expect((await stored()).map((d) => d.day)).toEqual([keyOf(-20), keyOf(-1), ...keys(3)]);
  }, 120_000);

  it('leaves sleep edits alone and counts them on the day that takes over', async () => {
    await store.insertSamples(nights(3, 9 * HOUR_S));
    const right = await recompute(9 * HOUR_S);
    const main = right[0]?.sleep.periods[0];
    if (main === undefined) throw new Error('no night');
    await store.saveSleepEdit({ id: null, deviceId, targetOnset: main.onset, targetOffset: main.offset, onset: main.onset, offset: main.offset + 1 - HOUR_S, createdAt: 1, removed: false });
    const edits = await store.listSleepEdits(deviceId);
    await recompute(-8 * HOUR_S);
    const days = await recompute(9 * HOUR_S);
    expect(await store.listSleepEdits(deviceId)).toEqual(edits);
    expect((await stored()).map((d) => d.day)).toEqual(keys(3));
    expect(days[0]?.sleep.periods[0]).toMatchObject({ source: 'edited', asleepS: 7 * HOUR_S });
  }, 120_000);
});

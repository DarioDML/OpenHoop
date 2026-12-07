import { CANDIDATE_ALGO, ALGO } from '@openhoop/analytics';
import type { Profile } from '@openhoop/analytics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_HR_SLOT, OBSERVED_MAX_KEY, SLOTS, bindActivityStore, calculationPreview, maxHrFor, nextObservedMax, observedMaxHr, observedMaxUpdate, openStore, parseObservedMaxHr } from '../src/index';
import type { ActivityInput, ActivityMetricsRecord, DeviceRow, SampleRow, Store } from '../src/index';
import { TZ_S, awakeSamples, localMidnight, nightSamples } from './sampleFactory';
import { openStrictDriver } from './strictDriver';

const T0 = 1_800_000_000;
const EMPTY: ActivityMetricsRecord = { activeS: 0, load: null, loadReason: 'no-data', zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: null, maxHr: null, hrSeconds: 0, activeMinutes: null };
const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA', name: 'Band', model: '5.0', firmware: '1', serial: 'S', ownerSince: null, configSnapshot: null };

function rows(deviceId: number, start: number, seconds: number, hr: (i: number) => number): SampleRow[] {
  return Array.from({ length: seconds }, (_, i) => ({
    deviceId,
    t: start + i,
    source: 'history' as const,
    hr: hr(i),
    rr: [],
    steps: null,
    skinTempC: null,
    spo2Raw: null,
    state: null,
    motionG: null,
    chunkId: null,
  }));
}

function activity(deviceId: number, start: number, seconds: number, over: Partial<ActivityInput> = {}): ActivityInput {
  return { deviceId, source: 'manual', detectedStart: null, type: 'running', start, end: start + seconds, paused: [], note: null, ...over };
}

describe('observed maximum heart rate', () => {
  let store: Store;
  let deviceId: number;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
  });
  afterEach(async () => {
    await store.driver.close();
  });

  it('takes the highest plausible activity peak', async () => {
    const activities = bindActivityStore(store.driver);
    await store.insertSamples([...rows(deviceId, T0, 1_200, () => 176), ...rows(deviceId, T0 + 7_200, 1_200, (i) => (i >= 600 && i < 700 ? 184.6 : 150))]);
    await activities.save(activity(deviceId, T0, 1_200), EMPTY, 1);
    const second = await activities.save(activity(deviceId, T0 + 7_200, 1_200), EMPTY, 2);
    expect(await observedMaxHr(store, deviceId, 40)).toEqual({ bpm: 184, activityId: second.id, at: T0 + 7_200 + 600 });
  });

  it('rejects an implausible peak and knows nothing without activities', async () => {
    const activities = bindActivityStore(store.driver);
    expect(await observedMaxHr(store, deviceId, 40)).toBeNull();
    await store.insertSamples(rows(deviceId, T0, 1_200, () => 215));
    await activities.save(activity(deviceId, T0, 1_200), EMPTY, 1);
    expect(await observedMaxHr(store, deviceId, 40)).toBeNull();
    expect(await observedMaxHr(store, deviceId, null)).toMatchObject({ bpm: 215 });
  });

  it('a scan since a time leaves out activities that ended before it', async () => {
    const activities = bindActivityStore(store.driver);
    await store.insertSamples([...rows(deviceId, T0, 1_200, () => 190), ...rows(deviceId, T0 + 7_200, 1_200, () => 170)]);
    await activities.save(activity(deviceId, T0, 1_200), EMPTY, 1);
    await activities.save(activity(deviceId, T0 + 7_200, 1_200), EMPTY, 2);
    expect(await observedMaxHr(store, deviceId, null, T0 + 5_000)).toMatchObject({ bpm: 170 });
    expect(await observedMaxHr(store, deviceId, null)).toMatchObject({ bpm: 190 });
  });

  it('a partial scan only raises the stored value; a full scan replaces it', () => {
    const stored = { bpm: 186, activityId: 1, at: 10 };
    expect(nextObservedMax(stored, { bpm: 180, activityId: 2, at: 20 }, false)).toBe(stored);
    expect(nextObservedMax(stored, { bpm: 190, activityId: 2, at: 20 }, false)).toEqual({ bpm: 190, activityId: 2, at: 20 });
    expect(nextObservedMax(stored, null, false)).toBe(stored);
    expect(nextObservedMax(stored, null, true)).toBeNull();
    expect(nextObservedMax(stored, { bpm: 180, activityId: 2, at: 20 }, true)).toEqual({ bpm: 180, activityId: 2, at: 20 });
    expect(nextObservedMax(null, null, false)).toBeNull();
  });

  it('a full scan is always written so the next start does not scan again', () => {
    const stored = { bpm: 186, activityId: 1, at: 10 };
    expect(observedMaxUpdate(null, null, true)).toEqual({ next: null, write: true, changed: false });
    expect(observedMaxUpdate(stored, { ...stored }, true)).toEqual({ next: stored, write: true, changed: false });
    expect(observedMaxUpdate(stored, null, false)).toEqual({ next: stored, write: false, changed: false });
    expect(observedMaxUpdate(stored, { bpm: 190, activityId: 2, at: 20 }, false)).toEqual({ next: { bpm: 190, activityId: 2, at: 20 }, write: true, changed: true });
    expect(observedMaxUpdate(stored, { bpm: 186, activityId: 3, at: 30 }, true)).toEqual({ next: { bpm: 186, activityId: 3, at: 30 }, write: true, changed: false });
  });

  it('reads a stored value only when it is a plausible observation', () => {
    expect(parseObservedMaxHr(JSON.stringify({ bpm: 184, activityId: 3, at: 99 }))).toEqual({ bpm: 184, activityId: 3, at: 99 });
    expect(parseObservedMaxHr(JSON.stringify({ bpm: 260, activityId: 3, at: 99 }))).toBeNull();
    expect(parseObservedMaxHr(JSON.stringify({ bpm: '184', activityId: 3, at: 99 }))).toBeNull();
    expect(parseObservedMaxHr('[1,2]')).toBeNull();
    expect(parseObservedMaxHr('')).toBeNull();
    expect(parseObservedMaxHr(null)).toBeNull();
    expect(OBSERVED_MAX_KEY).toBe('hrmax.observed');
  });

  it('ignores a stored activity longer than 24 h', async () => {
    const activities = bindActivityStore(store.driver);
    await store.insertSamples(rows(deviceId, T0, 1_200, () => 190));
    const long = await activities.save(activity(deviceId, T0, 1_200), EMPTY, 1);
    await store.driver.run('UPDATE activities SET end = ? WHERE id = ?', [T0 + 24 * 3_600 + 1, long.id]);
    expect(await observedMaxHr(store, deviceId, 30)).toBeNull();
  });

  it('ignores deleted activities and paused stretches', async () => {
    const activities = bindActivityStore(store.driver);
    await store.insertSamples([
      ...rows(deviceId, T0, 1_800, (i) => (i >= 600 && i < 900 ? 200 : 160)),
      ...rows(deviceId, T0 + 7_200, 1_200, () => 195),
    ]);
    await activities.save(activity(deviceId, T0, 1_800, { paused: [{ start: T0 + 590, end: T0 + 910 }] }), EMPTY, 1);
    const deleted = await activities.save(activity(deviceId, T0 + 7_200, 1_200), EMPTY, 2);
    await activities.setDeleted(deleted.id, 5, 5);
    expect(await observedMaxHr(store, deviceId, 30)).toMatchObject({ bpm: 160 });
  });
});

describe('the max-HR alternative', () => {
  const base: Profile = { maxHr: null, birthYear: 1986, restingHr: null };

  it('offers Use my highest recorded heart rate beside the profile value', () => {
    expect(MAX_HR_SLOT.current.algo).toBe(ALGO.maxHr);
    expect(MAX_HR_SLOT.candidates.map((c) => c.algo)).toEqual([CANDIDATE_ALGO.maxHr]);
  });

  it('an explicit profile max wins', () => {
    const alternative = MAX_HR_SLOT.candidates[0];
    expect(alternative?.run({ profile: { ...base, maxHr: 190, observedMaxHr: 201 }, year: 2026 })).toBe(190);
  });

  it('only raises the formula', () => {
    const alternative = MAX_HR_SLOT.candidates[0];
    expect(alternative?.run({ profile: { ...base, observedMaxHr: 186 }, year: 2026 })).toBe(186);
    expect(alternative?.run({ profile: { ...base, observedMaxHr: 175 }, year: 2026 })).toBeCloseTo(180, 9);
    expect(alternative?.run({ profile: { ...base, observedMaxHr: null }, year: 2026 })).toBeCloseTo(180, 9);
    expect(MAX_HR_SLOT.current.run({ profile: { ...base, observedMaxHr: 186 }, year: 2026 })).toBeCloseTo(180, 9);
  });

  it('maxHrFor follows the stored choice', () => {
    const profile: Profile = { ...base, observedMaxHr: 186 };
    expect(maxHrFor(profile, 2026, {})).toBeCloseTo(180, 9);
    expect(maxHrFor(profile, 2026, { maxHr: CANDIDATE_ALGO.maxHr })).toBe(186);
    expect(maxHrFor(profile, 2026, { maxHr: CANDIDATE_ALGO.maxHr }, SLOTS)).toBe(186);
  });
});

describe('the max-HR preview on a store', () => {
  let store: Store;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
  });
  afterEach(async () => {
    await store.driver.close();
  });

  it('the preview of Use my highest recorded heart rate returns two Load series', async () => {
    const deviceId = (await store.upsertDevice(DEVICE)).id;
    const samples: SampleRow[] = [];
    const activities = bindActivityStore(store.driver);
    for (let d = 0; d < 2; d++) {
      const nightStart = localMidnight(d) - 3_600;
      const awakeStart = nightStart + 8 * 3_600;
      samples.push(...nightSamples(deviceId, nightStart, 8 * 3_600, { seed: 100 + d }));
      samples.push(...awakeSamples(deviceId, awakeStart, 16 * 3_600, { workout: { offsetS: 10 * 3_600, durationS: 300, hr: 150 } }));
      await activities.save(activity(deviceId, awakeStart + 10 * 3_600, 300), EMPTY, 1);
    }
    await store.insertSamples(samples);
    const last = samples[samples.length - 1]?.t ?? 0;
    const profile: Profile = { maxHr: null, birthYear: 1936, restingHr: null };
    const preview = await calculationPreview(store, {
      deviceId,
      profile,
      tzOffsetS: TZ_S,
      metric: 'maxHr',
      optionAlgo: CANDIDATE_ALGO.maxHr,
      nowS: last + 60,
      reference: null,
    });
    expect(preview.inUseAlgo).toBe(ALGO.maxHr);
    const paired = preview.points.filter((p) => p.inUse !== null && p.option !== null);
    expect(paired.length).toBeGreaterThan(0);
    for (const p of paired) expect(p.option).not.toBeCloseTo(p.inUse ?? 0, 3);
  }, 60_000);
});

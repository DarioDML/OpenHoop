import { ALGO, CANDIDATE_ALGO } from '@openhoop/analytics';
import type { HrPoint, Profile } from '@openhoop/analytics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calculationPreview, metricsFromPoints, openStore, recomputeDays } from '../src/index';
import type { DeviceRow, SampleRow, Store } from '../src/index';
import { TZ_S, awakeSamples, localMidnight, nightSamples } from './sampleFactory';
import { openStrictDriver } from './strictDriver';

const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA', name: 'Band', model: '5.0', firmware: '1', serial: 'S', ownerSince: null, configSnapshot: null };
const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: 50 };

function twoDays(deviceId: number): SampleRow[] {
  const samples: SampleRow[] = [];
  for (let d = 0; d < 2; d++) {
    const nightStart = localMidnight(d) - 3_600;
    const awakeStart = nightStart + 8 * 3_600;
    samples.push(...nightSamples(deviceId, nightStart, 8 * 3_600, { seed: 300 + d }));
    samples.push(...awakeSamples(deviceId, awakeStart, 16 * 3_600, { workout: { offsetS: 6 * 3_600, durationS: 3_600, hr: 160 } }));
  }
  return samples;
}

describe('the Load curve choice', () => {
  let store: Store;
  let deviceId: number;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
  });
  afterEach(async () => {
    await store.driver.close();
  });

  it('previews the sigmoid curve beside the current Load', async () => {
    const samples = twoDays(deviceId);
    await store.insertSamples(samples);
    const last = samples[samples.length - 1]?.t ?? 0;
    const preview = await calculationPreview(store, { deviceId, profile: PROFILE, tzOffsetS: TZ_S, metric: 'load', optionAlgo: CANDIDATE_ALGO.load, nowS: last + 60, reference: null });
    expect(preview.inUseAlgo).toBe(ALGO.load);
    const paired = preview.points.filter((p) => p.inUse !== null && p.option !== null);
    expect(paired.length).toBeGreaterThan(0);
    for (const p of paired) {
      expect(p.option).toBeGreaterThanOrEqual(0);
      expect(p.option).toBeLessThanOrEqual(21);
    }
  }, 60_000);

  it('stores days with the chosen curve after a recompute', async () => {
    const samples = twoDays(deviceId);
    await store.insertSamples(samples);
    const opts = { deviceId, from: 0, to: Number.MAX_SAFE_INTEGER, profile: PROFILE, tzOffsetS: TZ_S };
    await recomputeDays(store, { ...opts, choices: { load: CANDIDATE_ALGO.load } });
    const sigmoid = (await store.listDays(deviceId, '0000-01-01', '9999-12-31')).filter((d) => d.load.value !== null);
    expect(sigmoid.length).toBeGreaterThan(0);
    for (const d of sigmoid) expect(d.load.algo).toBe(CANDIDATE_ALGO.load);
    await recomputeDays(store, { ...opts, choices: {} });
    const current = (await store.listDays(deviceId, '0000-01-01', '9999-12-31')).filter((d) => d.load.value !== null);
    for (const d of current) expect(d.load.algo).toBe(ALGO.load);
  }, 60_000);
});

describe('activity metrics', () => {
  it('follow the Load curve named by the reference', () => {
    const points: HrPoint[] = Array.from({ length: 1_800 }, (_, i) => ({ t: 1_000 + i, hr: 165 }));
    const window = { start: 1_000, end: 2_800 };
    const current = metricsFromPoints(points, window, [], { rest: 50, max: 190 });
    const sigmoid = metricsFromPoints(points, window, [], { rest: 50, max: 190, loadAlgo: CANDIDATE_ALGO.load });
    expect(current.load).not.toBeNull();
    expect(sigmoid.load).not.toBeNull();
    expect(sigmoid.load).not.toBeCloseTo(current.load ?? 0, 3);
  });
});

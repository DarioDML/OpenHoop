import type { Profile } from '@openhoop/analytics';
import { openStore, recomputeDays } from '../src/index';
import type { DeviceRow, SampleRow } from '../src/index';
import { openStrictDriver } from './strictDriver';
import { TZ_S, simulateDays } from './sampleFactory';

export const GOLDEN_PROFILE: Profile = { maxHr: null, birthYear: 1990, restingHr: null };

const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB:CC',
  name: 'Band',
  model: '5.0',
  firmware: '50.43.2.0',
  serial: 'SN1',
  ownerSince: null,
  configSnapshot: null,
};

export interface GoldenDays {
  records: string[];
  stageRows: { day: string; count: number; hash: number }[];
}

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

function span(rows: SampleRow[]): { from: number; to: number } {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) throw new Error('no rows');
  return { from: first.t, to: last.t + 1 };
}

export async function goldenDays(): Promise<GoldenDays> {
  const store = await openStore(openStrictDriver());
  try {
    const deviceId = (await store.upsertDevice(DEVICE)).id;
    const rows = simulateDays(deviceId, { days: 6, workoutDays: [2], napDays: [3], noNightDays: [4] });
    await store.insertSamples(rows);
    const opts = { deviceId, ...span(rows), profile: GOLDEN_PROFILE, tzOffsetS: TZ_S };
    const first = await recomputeDays(store, opts);
    const day = first[1];
    if (day === undefined) throw new Error('missing day');
    const manual = { start: day.start + 40_000, end: day.start + 42_000, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: 120, maxHr: 130, source: 'manual' as const, label: 'run' };
    await store.replaceDay({ ...day, workouts: [manual] });
    await recomputeDays(store, opts);
    const stored = await store.listDays(deviceId, '0000-01-01', '9999-12-31');
    const stageRows: GoldenDays['stageRows'] = [];
    for (const record of stored) {
      const epochs = await store.sleepStagesBetween(deviceId, record.start, record.end);
      stageRows.push({ day: record.day, count: epochs.length, hash: fnv1a(JSON.stringify(epochs)) });
    }
    return { records: stored.map((r) => JSON.stringify(r)), stageRows };
  } finally {
    await store.driver.close();
  }
}

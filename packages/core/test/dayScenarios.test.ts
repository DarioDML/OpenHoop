import { describe, expect, it } from 'vitest';
import { openStore, recomputeDays, serializeTzTimeline, tzTimelineKey } from '../src/index';
import type { DayRecord, Derived, DeviceRow, EventRow, StageEpochRow, Store } from '../src/index';
import { RECOMPUTE_BACK_S, SCENARIO_PROFILE, dayScenarios } from './dayScenarios';
import type { ScenarioData, Stretch } from './dayScenarios';
import { openStrictDriver } from './strictDriver';

const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB:CC',
  name: 'Band',
  model: '5.0',
  firmware: '50.43.2.0',
  serial: 'SN1',
  ownerSince: null,
  configSnapshot: null,
};
const DEVICE_ID = 1;
const WEAR_EVENT = { on: 9, off: 10 } as const;
const SCENARIOS = dayScenarios(DEVICE_ID);

interface Stored {
  days: DayRecord[];
  stages: StageEpochRow[];
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

async function storeOf(scenario: ScenarioData): Promise<Store> {
  const store = await openStore(openStrictDriver());
  const { id } = await store.upsertDevice(DEVICE);
  if (id !== DEVICE_ID) throw new Error('unexpected device id');
  for (const day of scenario.history ?? []) await store.replaceDay(day);
  const events: EventRow[] = (scenario.wear ?? []).map(({ t, phase }) => ({ deviceId: id, t, event: WEAR_EVENT[phase], name: `WRIST_${phase}`, payloadHex: '' }));
  const syncState = { deviceId: id, lastEndToken: null, lastSyncAt: null, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null };
  if (events.length > 0) await store.commitHistory([], { events, console: [], syncState });
  return store;
}

async function recompute(store: Store, { rows, tzOffsetS, zones }: Stretch): Promise<DayRecord[]> {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) throw new Error('no rows');
  if (zones !== undefined) await store.setSetting(tzTimelineKey(DEVICE_ID), serializeTzTimeline(zones));
  return recomputeDays(store, { deviceId: DEVICE_ID, from: first.t - RECOMPUTE_BACK_S, to: last.t + 1, profile: SCENARIO_PROFILE, tzOffsetS });
}

async function stored(store: Store): Promise<Stored> {
  return {
    days: await store.listDays(DEVICE_ID, '0000-01-01', '9999-12-31'),
    stages: await store.sleepStagesBetween(DEVICE_ID, 0, Number.MAX_SAFE_INTEGER),
  };
}

/** Twelve digits: the last bits of a sine or a logarithm may differ between platforms. */
function text(value: unknown, indent?: number): string {
  return JSON.stringify(value, (_, v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(12)) : v), indent);
}

const shown = (d: Derived | undefined): number | string | null => (d === undefined ? null : (d.value ?? d.reason));

function digest({ days, stages }: Stored, earlier: number): unknown {
  return days.slice(earlier).map((d) => ({
    day: d.day,
    window: [d.start, d.end],
    tzOffsetS: d.tzOffsetS,
    flags: d.flags,
    periods: d.sleep.periods.map((p) => [p.onset, p.offset, p.asleepS, p.nap ? 'nap' : 'night']),
    need: shown(d.sleep.need),
    debt: shown(d.sleep.debt),
    consistency: shown(d.sleep.consistency),
    sleepScore: shown(d.sleep.score),
    bank: shown(d.sleep.bank),
    hrv: shown(d.hrv),
    hrvBeatsRejected: shown(d.hrvBeatsRejected),
    hrvTrend: d.hrvTrend === undefined ? null : (d.hrvTrend.status ?? d.hrvTrend.reason),
    restingHr: shown(d.restingHr),
    readiness: shown(d.readiness),
    contributions: d.readinessContributions,
    offNight: d.offNight === undefined ? null : (d.offNight.reason ?? d.offNight.level),
    load: shown(d.load),
    loadSoFar: d.loadSoFar ?? null,
    loadDose: shown(d.loadDose),
    loadMinutes: d.loadValidMinutes ?? null,
    loadTrend: d.loadTrend === undefined ? null : (d.loadTrend.state ?? d.loadTrend.reason),
    worn: shown(d.worn),
    record: fnv1a(text(d)),
    stages: fnv1a(text(stages.filter((e) => e.t >= d.start && e.t < d.end))),
  }));
}

describe('day scenarios', () => {
  it.each(SCENARIOS)('$name: every value stays what it was, and a second run changes nothing', async ({ name, build }) => {
    const scenario = build();
    const store = await storeOf(scenario);
    try {
      for (const stretch of scenario.stretches) {
        await store.insertSamples(stretch.rows);
        await recompute(store, stretch);
      }
      const once = await stored(store);
      await expect(`${text(digest(once, scenario.history?.length ?? 0), 1)}\n`).toMatchFileSnapshot(`./fixtures/day-scenarios/${name.replaceAll(/[^a-z0-9]+/gi, '-')}.json`);

      const last = scenario.stretches[scenario.stretches.length - 1];
      if (last === undefined) throw new Error('no stretch');
      await recompute(store, last);
      expect(await stored(store)).toEqual(once);
    } finally {
      await store.driver.close();
    }
  });
});

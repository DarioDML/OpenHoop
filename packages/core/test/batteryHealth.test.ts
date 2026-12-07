import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { latestBandStatus, latestBatteryHealth, openStore, parseHealthDump } from '../src/index';
import type { ConsoleRow, DeviceRow, EventRow, Store, SyncStateRow } from '../src/index';
import { openStrictDriver } from './strictDriver';

const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB:CC',
  name: 'MG',
  model: 'MG',
  firmware: '50.43.2.0',
  serial: null,
  ownerSince: null,
  configSnapshot: null,
};

const T0 = 1_795_700_000;
const BOOT = 15;
const LEVEL = 3;
const GAUGE = 63;

const DUMP = [
  '  0,   1740: SUPERVISOR: Listener enabled',
  'Health Register Value Dump :',
  '  State of Health       -> 91 percent ',
  '  Full Charge Capacity  -> 185.20 mAh ',
  '  Cycle Count           -> 57 cycle(s) ',
  '  Max Vcell             -> 4.45 V ',
  '  Min Vcell             -> 3.55 V ',
  '',
].join('\n');

function u16(value: number): string {
  return (value & 0xff).toString(16).padStart(2, '0') + ((value >> 8) & 0xff).toString(16).padStart(2, '0');
}

function level(socPercent: number): string {
  return `02${u16(Math.round(socPercent * 10))}0000${u16(4000)}${'00'.repeat(13)}`;
}

function gauge(remainingMah: number): string {
  return `03${u16(0xff68)}${u16(0xffd0)}${u16(314)}${u16(302)}${u16(Math.round(remainingMah * 10))}00`;
}

function fragments(deviceId: number, t: number, text: string, firstSequence = 250): ConsoleRow[] {
  const rows: ConsoleRow[] = [];
  for (let i = 0; i * 50 < text.length; i++) rows.push({ deviceId, t, sequence: (firstSequence + i) % 256, text: text.slice(i * 50, (i + 1) * 50) });
  return rows;
}

function syncState(deviceId: number): SyncStateRow {
  return { deviceId, lastEndToken: null, lastSyncAt: 1, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null };
}

describe('parseHealthDump', () => {
  it('reads the three figures the band prints at boot', () => {
    expect(parseHealthDump(DUMP)).toEqual({ stateOfHealthPercent: 91, fullChargeMah: 185.2, cycleCount: 57 });
  });

  it('reads nothing from a dump that is cut short or out of range', () => {
    expect(parseHealthDump(DUMP.slice(0, DUMP.indexOf('Cycle Count')))).toBeNull();
    expect(parseHealthDump(DUMP.replace('91 percent', '191 percent'))).toBeNull();
    expect(parseHealthDump(DUMP.replace('185.20 mAh', '0.00 mAh'))).toBeNull();
    expect(parseHealthDump('SUPERVISOR: SOC report: 40.20')).toBeNull();
  });
});

describe('latestBatteryHealth', () => {
  let store: Store;
  let deviceId: number;
  let chunk = 0;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    deviceId = (await store.upsertDevice(DEVICE)).id;
  });
  afterEach(async () => {
    await store.driver.close();
  });

  async function commit(list: { t: number; event: number; payloadHex?: string }[], console: ConsoleRow[] = []): Promise<void> {
    const events: EventRow[] = list.map((e) => ({ deviceId, t: e.t, event: e.event, name: `E${e.event}`, payloadHex: e.payloadHex ?? '' }));
    chunk += 1;
    await store.commitChunk({ deviceId, endToken: null, frames: [Uint8Array.of(chunk)], clockOffsetS: 0, receivedAt: 1 }, [], {
      events,
      console,
      unknownFrames: 0,
      syncState: syncState(deviceId),
    });
  }

  function reading(t: number, socPercent: number, fullChargeMah: number): { t: number; event: number; payloadHex: string }[] {
    return [
      { t, event: LEVEL, payloadHex: level(socPercent) },
      { t, event: GAUGE, payloadHex: gauge((fullChargeMah * socPercent) / 100) },
    ];
  }

  it('knows nothing before the band sent a fuel gauge report or a boot log', async () => {
    expect(await latestBatteryHealth(store, deviceId)).toBeNull();
    expect((await latestBandStatus(store, deviceId)).battery).toBeNull();
  });

  it('reads health, capacity and cycles from the boot log, joined across its fragments', async () => {
    await commit([{ t: T0, event: BOOT }], fragments(deviceId, T0 + 26, DUMP));
    expect(await latestBatteryHealth(store, deviceId)).toEqual({
      percent: 91,
      estimated: false,
      fullChargeMah: 185.2,
      fullChargeAt: T0 + 26,
      cycleCount: 57,
      reportedAt: T0 + 26,
    });
    expect((await latestBandStatus(store, deviceId)).battery?.percent).toBe(91);
  });

  it('gives the full charge capacity alone when no boot log was kept', async () => {
    await commit(reading(T0, 62.5, 180));
    expect(await latestBatteryHealth(store, deviceId)).toEqual({
      percent: null,
      estimated: false,
      fullChargeMah: 180,
      fullChargeAt: T0,
      cycleCount: null,
      reportedAt: null,
    });
  });

  it('keeps the boot percentage while newer reports agree with it within rounding', async () => {
    await commit([{ t: T0, event: BOOT }], fragments(deviceId, T0 + 26, DUMP));
    await commit([...reading(T0 + 3_600, 40.2, 185.2), ...reading(T0 + 7_200, 39.4, 184.9)]);
    expect(await latestBatteryHealth(store, deviceId)).toMatchObject({ percent: 91, estimated: false, fullChargeAt: T0 + 7_200, cycleCount: 57, reportedAt: T0 + 26 });
  });

  it('lowers the percentage when the band later reports a smaller full charge', async () => {
    await commit([{ t: T0, event: BOOT }], fragments(deviceId, T0 + 26, DUMP));
    await commit([...reading(T0 + 86_400, 80, 176), ...reading(T0 + 90_000, 78, 176), ...reading(T0 + 93_600, 76, 176)]);
    expect(await latestBatteryHealth(store, deviceId)).toEqual({
      percent: 86,
      estimated: true,
      fullChargeMah: 176,
      fullChargeAt: T0 + 93_600,
      cycleCount: 57,
      reportedAt: T0 + 26,
    });
  });

  it('treats a full charge within one percent of the boot figure as the same, and beyond it as a change', async () => {
    await commit([{ t: T0, event: BOOT }], fragments(deviceId, T0 + 26, DUMP.replace('185.20 mAh', '200.00 mAh')));
    await commit(reading(T0 + 3_600, 50, 198));
    expect(await latestBatteryHealth(store, deviceId)).toMatchObject({ percent: 91, estimated: false, fullChargeMah: 198 });
    await commit(reading(T0 + 7_200, 50, 196));
    await commit(reading(T0 + 7_300, 50, 196));
    await commit(reading(T0 + 7_400, 50, 196));
    expect(await latestBatteryHealth(store, deviceId)).toMatchObject({ percent: 89, estimated: true, fullChargeMah: 196 });
  });

  it('never estimates more than 100 percent when the full charge grows', async () => {
    await commit([{ t: T0, event: BOOT }], fragments(deviceId, T0 + 26, DUMP.replace('91 percent', '99 percent')));
    await commit(reading(T0 + 3_600, 50, 195));
    expect(await latestBatteryHealth(store, deviceId)).toMatchObject({ percent: 100, estimated: true, fullChargeMah: 195 });
  });

  it('ignores a report from the same second as the boot log', async () => {
    await commit([{ t: T0, event: BOOT }, ...reading(T0 + 26, 50, 150)], fragments(deviceId, T0 + 26, DUMP));
    expect(await latestBatteryHealth(store, deviceId)).toMatchObject({ percent: 91, estimated: false, fullChargeMah: 185.2, fullChargeAt: T0 + 26 });
  });

  it('ignores reports from before the boot log and levels too low to divide by', async () => {
    await commit(reading(T0 - 600, 70, 150));
    await commit([{ t: T0, event: BOOT }], fragments(deviceId, T0 + 26, DUMP));
    await commit(reading(T0 + 600, 4, 120));
    expect(await latestBatteryHealth(store, deviceId)).toMatchObject({ percent: 91, fullChargeMah: 185.2, fullChargeAt: T0 + 26 });
  });

  it('keeps the last good capacity through a long stretch of low battery', async () => {
    await commit([...reading(T0, 60, 180), ...reading(T0 + 600, 58, 180), ...reading(T0 + 1_200, 56, 180)]);
    await commit(Array.from({ length: 60 }, (_, index) => reading(T0 + 2_000 + index * 30, 10, 180)).flat());
    expect(await latestBatteryHealth(store, deviceId)).toMatchObject({ percent: null, fullChargeMah: 180, fullChargeAt: T0 + 1_200 });
  });

  it('reads a dump with another console line printed between its lines', async () => {
    const interleaved = DUMP.replace('  Full Charge', ' 31, 1750: SUPERVISOR: SOC report: 40.20\n  Full Charge');
    await commit([{ t: T0, event: BOOT }], fragments(deviceId, T0 + 26, interleaved));
    expect(await latestBatteryHealth(store, deviceId)).toMatchObject({ percent: 91, fullChargeMah: 185.2, cycleCount: 57 });
  });

  it('skips a boot whose log lost the dump and falls back to the boot before it', async () => {
    await commit([{ t: T0, event: BOOT }], fragments(deviceId, T0 + 26, DUMP));
    const broken = fragments(deviceId, T0 + 5_026, DUMP).filter((_, index) => index !== 2);
    await commit([{ t: T0 + 5_000, event: BOOT }], broken);
    expect(await latestBatteryHealth(store, deviceId)).toMatchObject({ percent: 91, reportedAt: T0 + 26 });
  });

  it('does not pair a level with a fuel gauge report from another second, or read an unknown revision', async () => {
    await commit([
      { t: T0, event: LEVEL, payloadHex: level(50) },
      { t: T0 + 30, event: GAUGE, payloadHex: gauge(90) },
      { t: T0 + 60, event: LEVEL, payloadHex: level(50) },
      { t: T0 + 60, event: GAUGE, payloadHex: `04${gauge(90).slice(2)}` },
    ]);
    expect(await latestBatteryHealth(store, deviceId)).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  GATT,
  encodeBiometric,
  encodeConsole,
  encodeEvent,
  encodeImu,
  encodeMetadata,
  encodePackSocPayload,
  toHex,
} from '@openhoop/protocol';
import {
  Session,
  deleteDataBefore,
  forgetHistoryProof,
  imuBetween,
  loadClockRestart,
  openStore,
  pruneRawBefore,
  rebuildFromRaw,
  recomputeDays,
  rememberClockRestart,
  syncBandClock,
  syncHistory,
} from '../src/index';
import type { DeviceRow, SampleRow, Store, SyncResult } from '../src/index';
import type { Emit, Outgoing } from './fakeTransport';
import { FakeTransport, VirtualClock, helloBody, historyComplete, rangeBody, reply, token } from './fakeTransport';
import { openStrictDriver } from './strictDriver';

const BOUGHT_S = 1_799_990_400;
const HOUR_S = 3_600;
const DAY_S = 86_400;
const STILL = [Array.from({ length: 100 }, () => 0), Array.from({ length: 100 }, () => 0), Array.from({ length: 100 }, () => 4_096)] as [number[], number[], number[]];

const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB',
  name: 'WHOOP',
  model: '5.0',
  firmware: '50.38.1.0',
  serial: null,
  ownerSince: BOUGHT_S,
  configSnapshot: null,
};

type Kind = 'heart' | 'imu' | 'event' | 'pack' | 'console';

interface Stored {
  frame: Uint8Array;
  /** When it really happened, which only the test knows. */
  realS: number;
}

const PER_CHUNK = 10;

/** A band that hands over its records oldest first, drops what is acknowledged and keeps the dates it gave them. */
class Band {
  offsetS = 0;
  takesTime = true;
  dropAfterChunks: number | null = null;
  dropBeforeAck = false;
  private records: Stored[] = [];
  private index = 0;
  private served = 0;

  constructor(readonly clock: VirtualClock) {}

  nowS(): number {
    return Math.floor(this.clock.now() / 1000);
  }

  /** The battery ran empty and the clock starts again near zero. */
  restart(): void {
    this.offsetS = 1 - this.nowS();
  }

  /** One record a minute. */
  wear(minutes: number, kind: Kind = 'heart'): void {
    for (let i = 0; i < minutes; i++) {
      this.clock.advance(60_000);
      this.add(kind);
    }
  }

  add(kind: Kind): void {
    const realS = this.nowS();
    const unixS = realS + this.offsetS;
    this.index += 1;
    const recordIndex = this.index;
    const frames: Record<Kind, () => Uint8Array> = {
      heart: () => encodeBiometric({ recordIndex, unixS, heartRate: 60 + (recordIndex % 7), rrMs: [900], stepCounter: recordIndex, bandState: 'STILL' }),
      imu: () => encodeImu({ recordIndex, unixS, accel: STILL, gyro: STILL }),
      event: () => encodeEvent({ event: 9, unixS }),
      pack: () => encodeEvent({ event: 20, unixS, payload: encodePackSocPayload(50), packetType: 54 }),
      console: () => encodeConsole({ consoleSequence: recordIndex & 0xff, unixS, text: 'line\n' }),
    };
    this.records.push({ frame: frames[kind](), realS });
  }

  get waiting(): number {
    return this.records.length;
  }

  private serve(emit: Emit, transport: FakeTransport): void {
    if (this.dropAfterChunks !== null && this.served >= this.dropAfterChunks) {
      transport.dropLink();
      return;
    }
    const part = this.records.slice(0, PER_CHUNK);
    if (part.length === 0) {
      emit(GATT.dataFromStrap, historyComplete(this.nowS()));
      return;
    }
    emit(GATT.dataFromStrap, encodeMetadata({ meta: 'HISTORY_START', unixS: this.nowS() }));
    for (const { frame } of part) emit(GATT.dataFromStrap, frame);
    emit(GATT.dataFromStrap, encodeMetadata({ meta: 'HISTORY_END', unixS: this.nowS(), endToken: token(this.index - this.records.length) }));
  }

  async connect(): Promise<Session> {
    this.served = 0;
    const transport = new FakeTransport();
    transport.handler = (out: Outgoing, emit: Emit) => {
      switch (out.command) {
        case 145:
          emit(GATT.cmdFromStrap, reply(out, 1, helloBody({ unixS: this.nowS() + this.offsetS })));
          return;
        case 11: {
          const body = new Uint8Array(8);
          new DataView(body.buffer).setUint32(0, this.nowS() + this.offsetS, true);
          emit(GATT.cmdFromStrap, reply(out, 1, body));
          return;
        }
        case 10:
          if (this.takesTime) this.offsetS = new DataView(out.args.buffer, out.args.byteOffset).getUint32(0, true) - this.nowS();
          emit(GATT.cmdFromStrap, reply(out, 1));
          return;
        case 34:
          emit(GATT.cmdFromStrap, reply(out, 1, rangeBody({ writePage: 1_000 + this.records.length, trimPage: 1_000 })));
          return;
        case 22:
          emit(GATT.cmdFromStrap, reply(out, 1));
          this.serve(emit, transport);
          return;
        case 23:
          if (this.dropBeforeAck) {
            transport.dropLink();
            return;
          }
          this.records = this.records.slice(PER_CHUNK);
          this.served += 1;
          this.serve(emit, transport);
          return;
        default:
          emit(GATT.cmdFromStrap, reply(out, 1));
      }
    };
    const session = new Session(transport, { clock: this.clock });
    await session.open();
    return session;
  }
}

let store: Store;
let deviceId: number;
let clock: VirtualClock;
let band: Band;

beforeEach(async () => {
  store = await openStore(openStrictDriver());
  deviceId = (await store.upsertDevice(DEVICE)).id;
  clock = new VirtualClock((BOUGHT_S + HOUR_S) * 1000);
  band = new Band(clock);
});
afterEach(async () => {
  await store.driver.close();
});

/** What the app does at every sync: set a wrong clock first, then read the history. */
async function sync(): Promise<SyncResult> {
  const session = await band.connect();
  await syncBandClock(session, clock.now(), {
    beforeSet: (offsetS) => rememberClockRestart(store, deviceId, offsetS, band.nowS()),
  });
  return syncHistory(session, store, { deviceId });
}

async function samples(): Promise<SampleRow[]> {
  return store.samplesBetween(deviceId, 0, Number.MAX_SAFE_INTEGER);
}

const times = async (): Promise<number[]> => (await samples()).map((s) => s.t);

/** An owned band that was read to its end and worn since. */
async function ownedBand(): Promise<void> {
  band.wear(20);
  expect((await sync()).stoppedBy).toBe('complete');
  band.wear(10);
}

function minutesFrom(startS: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => startS + 60 * (i + 1));
}

describe('history recorded after the band clock restarted', () => {
  it('is stored at the time it really happened', async () => {
    await ownedBand();
    const start = band.nowS();
    band.restart();
    band.wear(45);
    const result = await sync();
    expect(result).toMatchObject({ stoppedBy: 'complete', samples: 55, discardedBeforeOwner: 0 });
    expect((await times()).slice(-45)).toEqual(minutesFrom(start, 45));
    expect(band.waiting).toBe(0);
    expect(await loadClockRestart(store, deviceId)).toBeNull();
    expect((await store.getSyncState(deviceId))?.newestSampleT).toBe(start + 45 * 60);
  });

  it('is stored completely when the link drops halfway and the next sync finds a clock that is right', async () => {
    await ownedBand();
    const start = band.nowS();
    band.restart();
    band.wear(45);
    band.dropAfterChunks = 3;
    expect((await sync()).stoppedBy).toBe('disconnect');
    expect(await loadClockRestart(store, deviceId)).not.toBeNull();
    band.dropAfterChunks = null;
    band.wear(5);
    expect((await sync()).stoppedBy).toBe('complete');
    expect((await times()).slice(-50)).toEqual(minutesFrom(start, 50));
    expect(await loadClockRestart(store, deviceId)).toBeNull();
  });

  it('is stored once when the link drops before the acknowledgement', async () => {
    await ownedBand();
    const start = band.nowS();
    band.restart();
    band.wear(45);
    band.dropBeforeAck = true;
    expect((await sync()).stoppedBy).toBe('disconnect');
    band.dropBeforeAck = false;
    expect((await sync()).stoppedBy).toBe('complete');
    expect((await times()).slice(-45)).toEqual(minutesFrom(start, 45));
    expect(new Set(await times()).size).toBe(75);
  });

  it('keeps the same time for motion, events, battery pack events and console lines', async () => {
    await ownedBand();
    band.restart();
    const at: Record<Kind, number> = { heart: 0, imu: 0, event: 0, pack: 0, console: 0 };
    for (const kind of ['heart', 'imu', 'event', 'pack', 'console'] as const) {
      band.wear(1, kind);
      at[kind] = band.nowS();
    }
    await sync();
    expect((await times()).at(-1)).toBe(at.heart);
    expect((await imuBetween(store.driver, deviceId, at.imu, at.imu + 1)).map((s) => s.t)).toEqual([at.imu]);
    expect((await store.eventsOf(deviceId, [9])).map((e) => e.t)).toEqual([at.event]);
    expect((await store.listPackEvents(deviceId, 5)).map((e) => e.t)).toEqual([at.pack]);
    expect(await store.driver.all('SELECT t FROM console_log')).toEqual([{ t: at.console }]);
  });

  it('is the same after a full rebuild from the raw records', async () => {
    await ownedBand();
    band.restart();
    band.wear(12);
    band.wear(3, 'imu');
    band.wear(1, 'pack');
    await sync();
    const before = await samples();
    const motion = (await imuBetween(store.driver, deviceId, 0, clock.now())).map((s) => s.t);
    await store.driver.run('DELETE FROM battery_pack_events');
    await rebuildFromRaw(store, deviceId);
    expect(await samples()).toEqual(before);
    expect((await imuBetween(store.driver, deviceId, 0, clock.now())).map((s) => s.t)).toEqual(motion);
    expect((await store.listPackEvents(deviceId, 5)).map((e) => e.t)).toEqual([band.nowS()]);
  });

  it('does not mark its days as days with a wrong clock', async () => {
    await ownedBand();
    band.restart();
    band.wear(45);
    await sync();
    const days = await recomputeDays(store, { deviceId, from: 0, to: Number.MAX_SAFE_INTEGER, profile: { maxHr: 190, birthYear: null, restingHr: null }, tzOffsetS: 0 });
    expect(days).toHaveLength(1);
    expect(days[0]?.flags).not.toContain('clock-offset');
  });

  it('stays when older raw data is removed, also when a chunk holds only motion', async () => {
    await ownedBand();
    await sync();
    const start = band.nowS();
    band.restart();
    band.wear(10);
    band.wear(10, 'imu');
    await sync();
    const chunks = await store.listChunkIds(deviceId);
    const pruned = await pruneRawBefore(store, deviceId, start + 1);
    expect(pruned.chunks).toBe(3);
    expect(await store.listChunkIds(deviceId)).toEqual(chunks.slice(-2));
    await deleteDataBefore(store, deviceId, start + 1);
    expect(await store.listChunkIds(deviceId)).toEqual(chunks.slice(-2));
    expect(await times()).toEqual(minutesFrom(start, 10));
    await deleteDataBefore(store, deviceId, band.nowS() + 1);
    expect(await store.listChunkIds(deviceId)).toEqual([]);
  });
});

describe('two restarts', () => {
  it('places only the records of the last one when the first was not read to its end', async () => {
    await ownedBand();
    band.restart();
    band.wear(30);
    band.dropAfterChunks = 2;
    await sync();
    band.dropAfterChunks = null;
    const known = await times();
    const dated = band.nowS();
    band.wear(5);
    const second = band.nowS();
    band.restart();
    band.wear(20);
    expect((await sync()).stoppedBy).toBe('complete');
    expect(await times()).toEqual([...known, ...minutesFrom(dated, 5), ...minutesFrom(second, 20)]);
  });

  it('stores nothing after the second when no dated record lies in between', async () => {
    await ownedBand();
    band.restart();
    band.wear(30);
    band.dropAfterChunks = 2;
    await sync();
    band.dropAfterChunks = null;
    const known = await times();
    clock.advance(HOUR_S * 1000);
    band.restart();
    band.wear(20);
    expect((await sync()).stoppedBy).toBe('complete');
    expect(await times()).toEqual(known);
  });

  it('treats a clock that would not take the time as the same restart', async () => {
    await ownedBand();
    const start = band.nowS();
    band.restart();
    band.wear(10);
    band.takesTime = false;
    await expect(sync()).rejects.toThrow('still off');
    band.wear(10);
    band.takesTime = true;
    await sync();
    expect((await times()).slice(-20)).toEqual(minutesFrom(start, 20));
  });
});

describe('records of a previous owner', () => {
  it('are never stored when the clock restarted before the band changed hands', async () => {
    clock = new VirtualClock((BOUGHT_S - 40 * DAY_S) * 1000);
    band = new Band(clock);
    band.wear(20);
    band.restart();
    band.wear(35);
    clock.advance(41 * DAY_S * 1000);
    band.dropAfterChunks = 2;
    expect((await sync()).stoppedBy).toBe('disconnect');
    band.dropAfterChunks = null;
    expect((await sync()).stoppedBy).toBe('complete');
    expect(await times()).toEqual([]);
    expect(await store.listChunkIds(deviceId)).toEqual([]);
  });

  it('are not stored, nor anything else without a real date, before a sync has read the band to its end', async () => {
    band.wear(5);
    band.restart();
    band.wear(30);
    const dated = (await sync()).samples;
    expect(dated).toBe(5);
    expect(await times()).toHaveLength(5);
  });

  it('count again as possible after the owner date changed or the band was paired again', async () => {
    for (const change of [
      () => store.upsertDevice({ ...DEVICE, ownerSince: BOUGHT_S + 60 }),
      () => forgetHistoryProof(store.driver, deviceId),
    ]) {
      await sync();
      band.wear(5);
      await sync();
      band.restart();
      band.wear(30);
      await change();
      const known = await times();
      await sync();
      expect(await times()).toEqual(known);
    }
  });

  it('are not proven gone by an answer without history while the band says it holds some', async () => {
    band.wear(5);
    const session = await band.connect();
    const waiting = band.waiting;
    const transport = new FakeTransport();
    transport.handler = (out, emit) => {
      if (out.command === 145) emit(GATT.cmdFromStrap, reply(out, 1, helloBody({ unixS: band.nowS() })));
      else if (out.command === 34) emit(GATT.cmdFromStrap, reply(out, 1, rangeBody({ writePage: 1_040, trimPage: 1_000 })));
      else {
        emit(GATT.cmdFromStrap, reply(out, 1));
        if (out.command === 22) emit(GATT.dataFromStrap, historyComplete(band.nowS()));
      }
    };
    const withheld = new Session(transport, { clock });
    await withheld.open();
    expect((await syncHistory(withheld, store, { deviceId })).stoppedBy).toBe('complete');
    await session.close();
    expect(waiting).toBe(5);
    band.restart();
    band.wear(30);
    await sync();
    expect(await times()).toHaveLength(5);
  });
});

it('writes frames unchanged, so the raw record stays what the band sent', async () => {
  await ownedBand();
  band.restart();
  band.wear(1);
  await sync();
  const id = (await store.listChunkIds(deviceId)).at(-1) ?? -1;
  const meta = await store.getChunkMeta(id);
  const frames = await store.readChunkFrames(id);
  expect(meta?.restartOffsetS).toBeLessThan(-1_000_000_000);
  expect(meta?.clockOffsetS).toBe(0);
  const last = encodeBiometric({ recordIndex: 31, unixS: 61, heartRate: 60 + (31 % 7), rrMs: [900], stepCounter: 31, bandState: 'STILL' });
  expect(frames.map(toHex)).toContain(toHex(last));
});

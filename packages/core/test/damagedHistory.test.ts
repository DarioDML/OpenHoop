import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GATT, decodeFrame, encodeBiometric, encodeCompactOptical, encodeImu, toHex } from '@openhoop/protocol';
import { Session, openStore, sampleFromPacket, signalsFromPacket, syncDiagnostics, syncHistory } from '../src/index';
import type { Packet } from '@openhoop/protocol';
import type { Store, SyncResult } from '../src/index';
import { openNodeDriver } from '../src/node/index';
import { FakeTransport, VirtualClock, biometricChunk, historyComplete, scriptBand } from './fakeTransport';

const NOW_S = 1_800_000_000;
const T0 = NOW_S - 86_400;
const LONG_AXIS = new Array<number>(100).fill(1);

let store: Store;
let deviceId: number;
let clock: VirtualClock;

beforeEach(async () => {
  clock = new VirtualClock(NOW_S * 1000);
  store = await openStore(openNodeDriver(':memory:'));
  const device = await store.upsertDevice({ bleId: 'AA:BB', name: null, model: '5.0', firmware: '50.38.1.0', serial: null, ownerSince: T0 - 1_000, configSnapshot: null });
  deviceId = device.id;
});

afterEach(async () => {
  await store.driver.close();
});

/** A band that remembers what was acknowledged from one connection to the next. */
class Band {
  acknowledged: string[] = [];
  loseAcks = false;

  constructor(private chunks: Uint8Array[][]) {}

  async sync(): Promise<SyncResult> {
    const transport = new FakeTransport();
    const serve = (emit: (characteristic: string, frame: Uint8Array) => void): void => {
      for (const frame of this.chunks[0] ?? [historyComplete(NOW_S)]) emit(GATT.dataFromStrap, frame);
    };
    scriptBand(transport, {
      clock,
      onCommand: (out, emit) => {
        if (out.command === 22) {
          serve(emit);
          return true;
        }
        if (out.command !== 23) return false;
        if (this.loseAcks) {
          transport.dropLink();
          return true;
        }
        this.acknowledged.push(toHex(out.args.slice(1, 9)));
        this.chunks = this.chunks.slice(1);
        serve(emit);
        return true;
      },
    });
    const session = new Session(transport, { clock });
    await session.open();
    return syncHistory(session, store, { deviceId });
  }
}

describe('a frame whose end never came', () => {
  it('asks for the chunk again instead of waiting in silence', async () => {
    const whole = biometricChunk(0, { firstT: T0, count: 5 });
    const motion = encodeImu({ recordIndex: 5, unixS: T0 + 5, accel: [LONG_AXIS, LONG_AXIS, LONG_AXIS], gyro: [LONG_AXIS, LONG_AXIS, LONG_AXIS] });
    const cut = [...whole.slice(0, -1), motion.slice(0, 900), ...whole.slice(-1)];
    let requests = 0;
    const transport = new FakeTransport();
    scriptBand(transport, {
      clock,
      onCommand: (out, emit) => {
        if (out.command === 23) {
          emit(GATT.dataFromStrap, historyComplete(NOW_S));
          return true;
        }
        if (out.command !== 22) return false;
        requests += 1;
        for (const frame of requests === 1 ? cut : whole) emit(GATT.dataFromStrap, frame);
        return true;
      },
    });
    const session = new Session(transport, { clock });
    await session.open();
    expect(await syncHistory(session, store, { deviceId })).toMatchObject({ stoppedBy: 'complete', chunks: 1, samples: 5 });
    expect(requests).toBe(2);
  });
});

describe('records that never arrive', () => {
  const sync = async (frames: Uint8Array[]): Promise<number | null> => {
    expect(await new Band([frames]).sync()).toMatchObject({ stoppedBy: 'complete', chunks: 1 });
    return (await syncDiagnostics(store, deviceId)).missingRecords;
  };

  it('are counted and never block the chunk', async () => {
    const chunk = biometricChunk(0, { firstT: T0, count: 100 });
    expect(await sync(chunk.filter((_, i) => i < 20 || i > 24))).toBe(5);
    expect(await sync(biometricChunk(1, { firstT: T0 + 500, count: 10 }))).toBe(0);
  });

  it('are not made up when each kind of record has a numbering of its own', async () => {
    const heart = biometricChunk(0, { firstT: T0, count: 6 });
    const mixed = heart.flatMap((frame, i) => (i > 0 && i < 7 ? [frame, encodeImu({ recordIndex: 40 + i, unixS: T0 + i, accel: [[1], [1], [1]], gyro: [[1], [1], [1]] })] : [frame]));
    expect(await sync(mixed)).toBe(0);
  });
});

describe('numbers a working sensor does not send', () => {
  const record = (frame: Uint8Array, change: (packet: Extract<Packet, { kind: 'record' }>) => void): Packet => {
    const packet = decodeFrame(frame);
    if (packet.kind !== 'record') throw new Error('not a record');
    change(packet);
    return packet;
  };

  it('leaves motion empty when it is not a number', () => {
    for (const value of [Number.POSITIVE_INFINITY, Number.NaN]) {
      const packet = record(encodeBiometric({ recordIndex: 1, unixS: T0, heartRate: 60 }), ({ record: body }) => {
        if (body.type === 'biometric') body.dynamicAccelG = value;
      });
      expect(sampleFromPacket(1, packet)?.motionG).toBeNull();
    }
  });

  it('stores no optical burst that would read back as other numbers', () => {
    const burst = (first: number): Packet => decodeFrame(encodeCompactOptical({ recordIndex: 1, unixS: T0, samples: Array.from({ length: 25 }, (_, i) => first + i) }));
    expect(signalsFromPacket(1, burst(2 ** 31)).optical).toHaveLength(0);
    expect(signalsFromPacket(1, burst(1_000)).optical).toHaveLength(1);
  });
});

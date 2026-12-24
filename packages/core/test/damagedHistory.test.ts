import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GATT, encodeImu } from '@openhoop/protocol';
import { Session, openStore, syncHistory } from '../src/index';
import type { Store } from '../src/index';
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

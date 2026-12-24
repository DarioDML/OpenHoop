import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GATT, decodeFrame, encodeBiometric, encodeCompactOptical, encodeEvent, encodeImu, encodeMetadata, toHex } from '@openhoop/protocol';
import { Session, imuBetween, loadSkippedHistory, noteSkippedHistory, openStore, probeLock, sampleFromPacket, signalsFromPacket, syncDiagnostics, syncHistory, takeSkippedNews } from '../src/index';
import type { Packet } from '@openhoop/protocol';
import type { Store, SyncResult } from '../src/index';
import { openNodeDriver } from '../src/node/index';
import { noteDamagedPart } from '../src/damagedHistory';
import { bindStore } from '../src/store/store';
import { FakeTransport, VirtualClock, biometricChunk, historyComplete, scriptBand, token } from './fakeTransport';

const NOW_S = 1_800_000_000;
const T0 = NOW_S - 86_400;
const DAY_MS = 86_400_000;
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

function damaged(frame: Uint8Array): Uint8Array {
  const out = frame.slice();
  out[out.length - 1] = (out[out.length - 1] ?? 0) ^ 0xff;
  return out;
}

/** Ten records of which the fourth is broken, the same way every time. */
function brokenChunk(n: number, firstT: number): Uint8Array[] {
  return biometricChunk(n, { firstT, count: 10 }).map((frame, i) => (i === 4 ? damaged(frame) : frame));
}

/** A band that remembers what was acknowledged from one connection to the next. */
class Band {
  acknowledged: string[] = [];
  loseAcks = false;
  private served = false;
  private serving = false;

  /** With `oncePerLink` it sends a chunk whole once per connection. Later requests bring only its end, and the next chunk then needs a request of its own, as on an MG. */
  constructor(
    private chunks: Uint8Array[][],
    private readonly oncePerLink = false,
  ) {}

  async sync(): Promise<SyncResult> {
    const transport = new FakeTransport();
    this.served = false;
    const serve = (emit: (characteristic: string, frame: Uint8Array) => void): void => {
      const all = this.chunks[0];
      const again = this.oncePerLink && this.served;
      this.served = true;
      for (const frame of again && all !== undefined ? all.slice(-1) : this.chunks[0] ?? [historyComplete(NOW_S)]) emit(GATT.dataFromStrap, frame);
    };
    scriptBand(transport, {
      clock,
      onCommand: (out, emit) => {
        if (out.command === 22) {
          this.serving = !this.oncePerLink || !this.served;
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
        this.served = false;
        if (this.serving) serve(emit);
        return true;
      },
    });
    const session = new Session(transport, { clock });
    await session.open();
    return syncHistory(session, store, { deviceId });
  }
}

const hoursOn = (hours: number): void => clock.advance((hours * DAY_MS) / 24);
const times = async (): Promise<number[]> => (await store.samplesBetween(deviceId, 0, NOW_S * 2)).map((row) => row.t);

describe('a part of the history that stays damaged', () => {
  it('blocks newer history only until it failed in four syncs on three days, and is then passed over with its good records kept', async () => {
    const band = new Band([brokenChunk(0, T0), biometricChunk(1, { firstT: T0 + 100, count: 10 })]);
    for (const wait of [0, 1, 24]) {
      hoursOn(wait);
      expect(await band.sync()).toMatchObject({ stoppedBy: 'corrupt', chunks: 0 });
      expect(band.acknowledged).toEqual([]);
      expect(await times()).toEqual([]);
    }
    hoursOn(24);
    expect(await band.sync()).toMatchObject({ stoppedBy: 'complete', chunks: 2, samples: 19 });
    expect(band.acknowledged).toEqual([toHex(token(0)), toHex(token(1))]);
    expect(await times()).not.toContain(T0 + 3);
    expect(await loadSkippedHistory(store, deviceId)).toMatchObject({ parts: 1 });
    expect((await syncDiagnostics(store, deviceId)).skippedParts).toBe(1);
    expect(await takeSkippedNews(store, deviceId)).toBe(true);
    expect(await takeSkippedNews(store, deviceId)).toBe(false);
  });

  it('does not pass it over on the first or second day, however often the wearer tries', async () => {
    const band = new Band([brokenChunk(0, T0)]);
    for (let i = 0; i < 8; i++) {
      if (i === 5) hoursOn(24);
      expect(await band.sync()).toMatchObject({ stoppedBy: 'corrupt' });
    }
    expect(band.acknowledged).toEqual([]);
    expect(await loadSkippedHistory(store, deviceId)).toBeNull();
  });

  it('does not pass it over after three failing syncs, even on three days', async () => {
    const band = new Band([brokenChunk(0, T0)]);
    for (let day = 0; day < 3; day++) {
      expect(await band.sync()).toMatchObject({ stoppedBy: 'corrupt' });
      hoursOn(24);
    }
    expect(band.acknowledged).toEqual([]);
  });

  it('starts counting again for another part, and after the part came through', async () => {
    const good = biometricChunk(0, { firstT: T0, count: 10 });
    for (let day = 0; day < 3; day++) {
      await new Band([brokenChunk(0, T0)]).sync();
      hoursOn(24);
    }
    expect(await new Band([good]).sync()).toMatchObject({ stoppedBy: 'complete', chunks: 1 });
    expect(await new Band([brokenChunk(5, T0 + 500)]).sync()).toMatchObject({ stoppedBy: 'corrupt' });
    expect(await new Band([brokenChunk(6, T0 + 600)]).sync()).toMatchObject({ stoppedBy: 'corrupt' });
  });

  it('forgets the earlier failures of a part once it came through', async () => {
    const nextDay = (day: number): number => T0 + day * 86_400;
    for (let day = 0; day < 3; day++) expect(await noteDamagedPart(store, deviceId, token(0), nextDay(day))).toBe(false);
    expect(await new Band([biometricChunk(0, { firstT: T0, count: 10 })]).sync()).toMatchObject({ stoppedBy: 'complete', chunks: 1 });
    expect(await noteDamagedPart(store, deviceId, token(0), nextDay(3))).toBe(false);
  });

  it('does not count the failures of one part for another', async () => {
    for (let day = 0; day < 3; day++) await noteDamagedPart(store, deviceId, token(0), T0 + day * 86_400);
    expect(await noteDamagedPart(store, deviceId, token(1), T0 + 3 * 86_400)).toBe(false);
  });

  it('counts the gap once when the acknowledgement got lost', async () => {
    const band = new Band([brokenChunk(0, T0), biometricChunk(1, { firstT: T0 + 100, count: 10 })]);
    for (let i = 0; i < 3; i++) {
      await band.sync();
      hoursOn(24);
    }
    band.loseAcks = true;
    await band.sync();
    expect(await times()).toHaveLength(9);
    band.loseAcks = false;
    expect(await band.sync()).toMatchObject({ stoppedBy: 'complete' });
    expect(await loadSkippedHistory(store, deviceId)).toMatchObject({ parts: 1 });
    expect(await times()).toHaveLength(19);
  });

  it('is passed over in the same way by a band that sends each chunk only once per connection', async () => {
    const band = new Band([brokenChunk(0, T0), biometricChunk(1, { firstT: T0 + 100, count: 10 })], true);
    for (const wait of [0, 1, 24]) {
      hoursOn(wait);
      expect(await band.sync()).toMatchObject({ stoppedBy: 'corrupt', chunks: 0 });
      expect(band.acknowledged).toEqual([]);
    }
    hoursOn(24);
    expect(await band.sync()).toMatchObject({ stoppedBy: 'complete', chunks: 2, samples: 19 });
    expect(band.acknowledged).toEqual([toHex(token(0)), toHex(token(1))]);
    expect(await loadSkippedHistory(store, deviceId)).toMatchObject({ parts: 1 });
  });

  it('does not wait for days again when nothing in it could be read and the acknowledgement got lost', async () => {
    const unreadable = biometricChunk(0, { firstT: T0, count: 10 }).map((frame, i, all) => (i === 0 || i === all.length - 1 ? frame : damaged(frame)));
    const band = new Band([unreadable, biometricChunk(1, { firstT: T0 + 100, count: 10 })]);
    for (let i = 0; i < 3; i++) {
      await band.sync();
      hoursOn(24);
    }
    band.loseAcks = true;
    await band.sync();
    band.loseAcks = false;
    expect(await band.sync()).toMatchObject({ stoppedBy: 'complete', samples: 10 });
    expect(await loadSkippedHistory(store, deviceId)).toMatchObject({ parts: 1 });
  });

  it('is told again when another part is passed over while the first is being told', async () => {
    await noteSkippedHistory(store, deviceId, NOW_S);
    const [news] = await Promise.all([takeSkippedNews(store, deviceId), store.driver.transaction((tx) => noteSkippedHistory(bindStore(tx), deviceId, NOW_S + 1))]);
    expect(news).toBe(true);
    expect(await loadSkippedHistory(store, deviceId)).toEqual({ parts: 2, lastAt: NOW_S + 1, told: false });
  });

  it('stores nothing from before the owner date and calls that no gap', async () => {
    const before = T0 - 5_000;
    const band = new Band([brokenChunk(0, before)]);
    for (let day = 0; day < 4; day++) {
      await band.sync();
      hoursOn(24);
    }
    expect(band.acknowledged).toEqual([toHex(token(0))]);
    expect(await times()).toEqual([]);
    expect(await store.driver.all('SELECT id FROM raw_chunks')).toEqual([]);
    expect(await loadSkippedHistory(store, deviceId)).toBeNull();
  });
});

describe('copies that arrive more than once', () => {
  const connect = async (answer: (command: number, args: Uint8Array) => Uint8Array[]): Promise<SyncResult> => {
    const transport = new FakeTransport();
    scriptBand(transport, {
      clock,
      onCommand: (out, emit) => {
        if (out.command !== 22 && out.command !== 23) return false;
        for (const frame of answer(out.command, out.args.slice(1, 9))) emit(GATT.dataFromStrap, frame);
        return true;
      },
    });
    const session = new Session(transport, { clock });
    await session.open();
    return syncHistory(session, store, { deviceId });
  };

  it('does not lose the damage in a chunk to a late copy of the end of the chunk before it', async () => {
    const first = biometricChunk(0, { firstT: T0, count: 10 });
    const second = biometricChunk(1, { firstT: T0 + 100, count: 10 });
    const spoiled = second.flatMap((frame, i) => (i === 3 ? [damaged(frame), ...first.slice(-1)] : [frame]));
    const storedAtAck: number[] = [];
    let requests = 0;
    let acknowledgedFirst = false;
    const result = await connect((command, acknowledged) => {
      if (command === 22) return (requests += 1) === 1 ? first : second;
      if (toHex(acknowledged) === toHex(token(0))) {
        if (acknowledgedFirst) return [];
        acknowledgedFirst = true;
        return spoiled;
      }
      storedAtAck.push(requests);
      return [historyComplete(NOW_S)];
    });
    expect(result.stoppedBy).toBe('complete');
    expect(await times()).toHaveLength(20);
    expect(storedAtAck).toEqual([2]);
  });

  it('keeps every record that arrived intact in any copy when the part is passed over', async () => {
    const chunk = biometricChunk(0, { firstT: T0, count: 10 });
    let copies = 0;
    const answer = (command: number): Uint8Array[] => {
      if (command === 23) return [historyComplete(NOW_S)];
      copies += 1;
      const bad = 4 + (copies % 3);
      return chunk.map((frame, i) => (i === bad ? damaged(frame) : frame));
    };
    for (let day = 0; day < 3; day++) {
      expect(await connect(answer)).toMatchObject({ stoppedBy: 'corrupt' });
      hoursOn(24);
    }
    expect(await connect(answer)).toMatchObject({ stoppedBy: 'complete' });
    expect(await times()).toHaveLength(10);
  });

  it('tells records apart that share a number but not a kind', async () => {
    const heart = biometricChunk(0, { firstT: T0, count: 4 });
    const motion = (i: number): Uint8Array => encodeImu({ recordIndex: i, unixS: T0 + i, accel: [LONG_AXIS, LONG_AXIS, LONG_AXIS], gyro: [LONG_AXIS, LONG_AXIS, LONG_AXIS] });
    const chunk = heart.flatMap((frame, i) => (i >= 1 && i <= 4 ? [frame, motion(i - 1)] : [frame]));
    let copies = 0;
    const answer = (command: number): Uint8Array[] => {
      if (command === 23) return [historyComplete(NOW_S)];
      copies += 1;
      const bad = 2 + (copies % 3) * 2;
      return chunk.map((frame, i) => (i === bad ? damaged(frame) : frame));
    };
    for (let day = 0; day < 4; day++) {
      await connect(answer);
      hoursOn(24);
    }
    expect(await times()).toHaveLength(4);
    expect(await imuBetween(store.driver, deviceId, T0, T0 + 10)).toHaveLength(4);
  });

  it('keeps an event of the band itself from a damaged copy of a chunk that is stored already', async () => {
    const chunk = biometricChunk(0, { firstT: T0, count: 10 });
    await expect(connect((command) => (command === 22 ? chunk : [historyComplete(NOW_S)]))).resolves.toMatchObject({ chunks: 1 });
    const event = encodeEvent({ event: 14, unixS: T0 + 500 });
    const again = chunk.flatMap((frame, i) => (i === 3 ? [damaged(frame), event] : [frame]));
    expect(await connect((command) => (command === 22 ? again : [historyComplete(NOW_S)]))).toMatchObject({ stoppedBy: 'complete' });
    expect((await store.eventsOf(deviceId, [14])).map((e) => e.t)).toEqual([T0 + 500]);
  });
});

/** Answers every history command with the frames it is given, whatever order they are in. */
async function connected(answer: (command: number, endToken: string) => Uint8Array[], lockCheckFirst = false): Promise<{ result: SyncResult; acknowledged: string[] }> {
  const transport = new FakeTransport();
  const acknowledged: string[] = [];
  scriptBand(transport, {
    clock,
    onCommand: (out, emit) => {
      if (out.command !== 22 && out.command !== 23) return false;
      const endToken = toHex(out.args.slice(1, 9));
      if (out.command === 23) acknowledged.push(endToken);
      for (const frame of answer(out.command, endToken)) emit(GATT.dataFromStrap, frame);
      return true;
    },
  });
  const session = new Session(transport, { clock });
  await session.open();
  const probe = lockCheckFirst ? await probeLock(session) : null;
  return { result: await syncHistory(session, store, { deviceId, heldChunk: probe?.heldChunk ?? null, released: probe?.sawHistory ?? false }), acknowledged };
}

describe('a chunk whose start was missed', () => {
  const first = biometricChunk(0, { firstT: T0, count: 10 });
  const second = biometricChunk(1, { firstT: T0 + 100, count: 10 });
  const [start, ...rest] = second;
  const end = second.slice(-1);
  const endOfFirst = first.slice(-1);
  const startAlone = start === undefined ? [] : [start];

  it('keeps the records from before a late start when the part is passed over', async () => {
    const lateStart = [...rest.slice(0, 3), ...startAlone, ...rest.slice(3)];
    for (let day = 0; day < 3; day++) {
      const { result, acknowledged } = await connected((command) => (command === 22 ? lateStart : [historyComplete(NOW_S)]));
      expect(result.stoppedBy).toBe('corrupt');
      expect(acknowledged).toEqual([]);
      hoursOn(24);
    }
    const { result } = await connected((command) => (command === 22 ? lateStart : [historyComplete(NOW_S)]));
    expect(result).toMatchObject({ stoppedBy: 'complete', samples: 10 });
    expect(await times()).toEqual(Array.from({ length: 10 }, (_, i) => T0 + 100 + i));
    const [chunkId] = await store.listChunkIds(deviceId);
    expect((await store.readChunkFrames(chunkId ?? 0)).map(toHex)).toEqual(lateStart.map(toHex));
  });

  it('adds what a copy without any start had more', async () => {
    const broken = second.map((frame, i) => (i === 4 ? damaged(frame) : frame));
    for (let day = 0; day < 4; day++) {
      let requests = 0;
      await connected((command) => (command === 23 ? [historyComplete(NOW_S)] : (requests += 1) === 1 ? rest : broken));
      hoursOn(24);
    }
    expect(await times()).toHaveLength(10);
  });

  it('is not taken for whole when its start comes again after the end of the chunk before', async () => {
    const spoiled = second.flatMap((frame, i) => (i === 4 ? [damaged(frame), ...endOfFirst, ...startAlone] : [frame]));
    let requests = 0;
    let sent = false;
    const storedAtAck: number[] = [];
    await connected((command, endToken) => {
      if (command === 22) return (requests += 1) === 1 ? first : second;
      if (endToken === toHex(token(1))) {
        storedAtAck.push(requests);
        return [historyComplete(NOW_S)];
      }
      if (sent) return [];
      sent = true;
      return spoiled;
    });
    expect(storedAtAck).toEqual([2]);
    expect(await times()).toHaveLength(20);
  });

  it('is not taken for whole when both come again after its start was missed', async () => {
    const broken = second.map((frame, i) => (i === 4 ? damaged(frame) : frame));
    const spoiled = second.flatMap((frame, i) => (i === 0 ? [damaged(frame)] : i === 4 ? [frame, ...endOfFirst, ...startAlone] : [frame]));
    let requests = 0;
    let sent = false;
    const requestsAtAck: number[] = [];
    await connected((command, endToken) => {
      if (command === 22) return [first, spoiled, []][(requests += 1) - 1] ?? second;
      if (endToken === toHex(token(1))) {
        requestsAtAck.push(requests);
        return [historyComplete(NOW_S)];
      }
      if (sent) return [];
      sent = true;
      return broken;
    });
    expect(requestsAtAck).toEqual([4]);
    expect(await times()).toHaveLength(20);
  });

  const onlyDamageSoFar = second.flatMap((frame, i) => (i === 1 ? [damaged(frame), ...endOfFirst, ...startAlone] : [frame]));
  const startDamagedToo = [...startAlone.map(damaged), ...onlyDamageSoFar.slice(1)];
  it.each([
    { name: 'right after the chunk before', copy: onlyDamageSoFar, repeated: false },
    { name: 'right after the chunk before, start damaged', copy: startDamagedToo, repeated: false },
    { name: 'in a repeat', copy: onlyDamageSoFar, repeated: true },
    { name: 'in a repeat, start damaged', copy: startDamagedToo, repeated: true },
  ])('is not taken for whole when nothing before the late end and start was intact, $name', async ({ copy, repeated }) => {
    const broken = second.map((frame, i) => (i === 4 ? damaged(frame) : frame));
    // A lone end makes the sync ask again by itself, and that request brings nothing here.
    const answers = !repeated ? [first] : copy === startDamagedToo ? [first, copy, []] : [first, copy];
    let requests = 0;
    let sent = false;
    const requestsAtAck: number[] = [];
    await connected((command, endToken) => {
      if (command === 22) return answers[(requests += 1) - 1] ?? second;
      if (endToken === toHex(token(1))) {
        requestsAtAck.push(requests);
        return [historyComplete(NOW_S)];
      }
      if (sent) return [];
      sent = true;
      return repeated ? broken : copy;
    });
    expect(requestsAtAck[0]).toBeGreaterThan(repeated ? 2 : 1);
    expect(await times()).toHaveLength(20);
  });

  it('is taken at once when only an earlier copy was damaged', async () => {
    const broken = second.map((frame, i) => (i === 4 ? damaged(frame) : frame));
    const answers = [first, endOfFirst];
    let requests = 0;
    let sent = false;
    const requestsAtAck: number[] = [];
    await connected((command, endToken) => {
      if (command === 22) return answers[(requests += 1) - 1] ?? second;
      if (endToken === toHex(token(1))) {
        requestsAtAck.push(requests);
        return [historyComplete(NOW_S)];
      }
      if (sent) return [];
      sent = true;
      return broken;
    });
    expect(requestsAtAck).toEqual([3]);
    expect(await times()).toHaveLength(20);
  });

  it('keeps what earlier copies brought when a late end comes in between', async () => {
    const without = (n: number, late: readonly Uint8Array[] = []): Uint8Array[] => second.flatMap((frame, i) => (i === n ? [damaged(frame), ...late] : [frame]));
    await connected((command) => (command === 22 ? first : []));
    for (let day = 0; day < 3; day++) await noteDamagedPart(store, deviceId, token(1), T0 + day * 86_400);
    const copies = [endOfFirst, without(4), without(5, endOfFirst)];
    let requests = 0;
    const { result } = await connected((command, endToken) => {
      if (command === 22) return copies[(requests += 1) - 1] ?? without(5);
      return endToken === toHex(token(1)) ? [historyComplete(NOW_S)] : [];
    });
    expect(result.stoppedBy).toBe('complete');
    expect(await times()).toHaveLength(20);
  });

  it('is not taken for whole either when the chunk before was stored by an earlier sync', async () => {
    await connected((command) => (command === 22 ? first : [historyComplete(NOW_S)]));
    const spoiled = second.flatMap((frame, i) => (i === 4 ? [damaged(frame), ...endOfFirst, ...startAlone] : [frame]));
    let requests = 0;
    const requestsAtAck: number[] = [];
    await connected((command, endToken) => {
      if (command === 22) return [endOfFirst, spoiled][(requests += 1) - 1] ?? second;
      if (endToken !== toHex(token(1))) return [];
      requestsAtAck.push(requests);
      return [historyComplete(NOW_S)];
    });
    expect(requestsAtAck).toEqual([3]);
    expect(await times()).toHaveLength(20);
  });

  it.each([false, true])('is not taken for whole when the repeat ends early, lock check first: %s', async (lockCheckFirst) => {
    let requests = 0;
    const requestsAtAck: number[] = [];
    await connected((command) => {
      if (command === 23) {
        requestsAtAck.push(requests);
        return [historyComplete(NOW_S)];
      }
      requests += 1;
      if (requests === 1) return second.map((frame, i) => (i === 0 ? damaged(frame) : frame));
      return requests === 2 ? [...second.slice(0, 5), ...end, ...second.slice(5)] : second;
    }, lockCheckFirst);
    expect(requestsAtAck).toEqual([3]);
    expect(await times()).toHaveLength(10);
  });

  it('does not ask late records of the chunk before from every later copy', async () => {
    const broken = second.map((frame, i) => (i === 4 ? damaged(frame) : frame));
    let requests = 0;
    let sent = false;
    const { result } = await connected((command, endToken) => {
      if (command === 22) return [first, [...first.slice(8, 10), ...second]][(requests += 1) - 1] ?? second;
      if (endToken === toHex(token(1))) return [historyComplete(NOW_S)];
      if (sent) return [];
      sent = true;
      return broken;
    });
    expect(result).toMatchObject({ stoppedBy: 'complete', samples: 20 });
    expect(requests).toBe(3);
  });

  it('waits for a whole copy as long as no copy was damaged', async () => {
    for (let day = 0; day < 5; day++) {
      const { result, acknowledged } = await connected((command) => (command === 22 ? rest : []));
      expect(result.stoppedBy).toBe('pending');
      expect(acknowledged).toEqual([]);
      hoursOn(24);
    }
    expect(await times()).toEqual([]);
  });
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

  it('are also counted between two chunks, once, and not left standing after a sync without any', async () => {
    const at = (first: number): Uint8Array[] => [
      encodeMetadata({ meta: 'HISTORY_START', unixS: T0 + first }),
      ...Array.from({ length: 10 }, (_, i) => encodeBiometric({ recordIndex: first + i, unixS: T0 + first + i, heartRate: 60 })),
      encodeMetadata({ meta: 'HISTORY_END', unixS: T0 + first + 9, endToken: token(first) }),
    ];
    expect(await new Band([at(0), at(13), at(23)]).sync()).toMatchObject({ stoppedBy: 'complete', chunks: 3 });
    expect((await syncDiagnostics(store, deviceId)).missingRecords).toBe(3);
    expect(await new Band([]).sync()).toMatchObject({ stoppedBy: 'complete', chunks: 0 });
    expect((await syncDiagnostics(store, deviceId)).missingRecords).toBe(0);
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

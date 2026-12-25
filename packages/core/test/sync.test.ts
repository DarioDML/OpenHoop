import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deflateSync } from 'fflate';
import { sha256 } from '@noble/hashes/sha2.js';
import {
  GATT,
  encodeBiometric,
  encodeCompactOptical,
  encodeConsole,
  encodeEvent,
  encodeHelloBody,
  encodeImu,
  encodeMetadata,
  encodePackSocPayload,
  encodeUnknownRecord,
  parseFirmware,
  toHex,
} from '@openhoop/protocol';
import {
  MAX_CLOCK_OFFSET_S,
  MAX_DAMAGED_ATTEMPTS,
  MAX_LONE_HISTORY_ENDS,
  OwnerSinceRequiredError,
  Session,
  imuBetween,
  lockAfterSync,
  openStore,
  opticalBetween,
  probeLock,
  syncHistory,
} from '../src/index';
import type { DeviceRow, SampleRow, SqlDriver, SqlValue, Store, SyncResult, SyncStop } from '../src/index';
import { openNodeDriver } from '../src/node/index';
import type { BandScript, Emit, Outgoing } from './fakeTransport';
import { FakeTransport, VirtualClock, biometricChunk, historyComplete, reply, scriptBand, token } from './fakeTransport';

const T0 = 1_799_990_000;

const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB',
  name: 'WHOOP',
  model: '5.0',
  firmware: '50.38.1.0',
  serial: null,
  ownerSince: T0,
  configSnapshot: null,
};

function damagedChunk(): { stream: Uint8Array[]; corrupt: Uint8Array; headerBroken: Uint8Array } {
  const chunk = biometricChunk(0, { firstT: T0, count: 4 });
  const corrupt = encodeBiometric({ recordIndex: 999, unixS: T0 + 50, heartRate: 99 });
  corrupt[corrupt.length - 1] = (corrupt[corrupt.length - 1] ?? 0) ^ 0xff;
  const headerBroken = encodeBiometric({ recordIndex: 998, unixS: T0 + 51, heartRate: 98 });
  headerBroken[6] = (headerBroken[6] ?? 0) ^ 0xff;
  return { stream: [...chunk.slice(0, 2), corrupt, headerBroken, ...chunk.slice(2)], corrupt, headerBroken };
}

function recordingDriver(inner: SqlDriver, log: string[], hooks: { afterCommit?: () => void }): SqlDriver {
  return {
    exec: (sql) => inner.exec(sql),
    run: (sql, params) => inner.run(sql, params),
    all<T extends Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]> {
      return inner.all<T>(sql, params);
    },
    async transaction<T>(fn: (tx: SqlDriver) => Promise<T>): Promise<T> {
      const result = await inner.transaction(fn);
      log.push('commit');
      hooks.afterCommit?.();
      return result;
    },
    close: () => inner.close(),
  };
}

let log: string[];
let hooks: { afterCommit?: () => void };
let store: Store;
let deviceId: number;
let transports: FakeTransport[];

beforeEach(async () => {
  log = [];
  hooks = {};
  transports = [];
  store = await openStore(recordingDriver(openNodeDriver(':memory:'), log, hooks));
  const device = await store.upsertDevice(DEVICE);
  deviceId = device.id;
  log.length = 0;
});

afterEach(async () => {
  for (const transport of transports) {
    for (const cls of transport.classesSent()) expect(['read', 'session']).toContain(cls);
  }
  await store.driver.close();
});

async function band(script: Omit<BandScript, 'clock'>): Promise<{ transport: FakeTransport; session: Session; clock: VirtualClock }> {
  const clock = new VirtualClock(T0 * 1000 + 50_000_000);
  const transport = new FakeTransport();
  transports.push(transport);
  scriptBand(transport, { clock, ...script });
  transport.onWrite = (out) => {
    if (out.command === 23) log.push(`ack:${toHex(out.args.subarray(1, 9))}`);
    if (out.command === 20) log.push('abort');
  };
  const session = new Session(transport, { clock });
  await session.open();
  return { transport, session, clock };
}

async function sampleCount(): Promise<number> {
  return (await store.sampleRange(deviceId))?.count ?? 0;
}

// An MG band (50.43.2.0) keeps a served chunk pending until it is acknowledged: every later history request,
// aborted or not, gets only that chunk's HISTORY_END again, and acknowledging that lone HISTORY_END does not
// start the next chunk on its own.
function pendingAckBand(chunks: Uint8Array[][], complete: Uint8Array): (out: Outgoing, emit: Emit) => boolean {
  let next = 0;
  let pending: number | null = null;
  let serving = false;
  const serve = (emit: Emit): void => {
    const chunk = chunks[next];
    if (chunk === undefined) {
      emit(GATT.dataFromStrap, complete);
      return;
    }
    pending = next;
    for (const frame of chunk) emit(GATT.dataFromStrap, frame);
  };
  return (out, emit) => {
    if (out.command === 22) {
      emit(GATT.cmdFromStrap, reply(out));
      serving = pending === null;
      if (pending === null) serve(emit);
      else emit(GATT.dataFromStrap, encodeMetadata({ meta: 'HISTORY_END', unixS: T0 + 900, endToken: token(pending) }));
      return true;
    }
    if (out.command === 23) {
      if (pending !== null && toHex(out.args.subarray(1, 9)) === toHex(token(pending))) {
        pending = null;
        next += 1;
        if (serving) serve(emit);
      }
      return true;
    }
    if (out.command === 20) {
      serving = false;
      emit(GATT.cmdFromStrap, reply(out));
      return true;
    }
    return false;
  };
}

// The same band can also refuse the first request after the probe: its console then logs "hist transfer start
// response ack while transfer already active" and "Historical Dump Exit", no frame follows, and the request
// after that serves the unacknowledged chunk again from its start.
function busyAfterProbeBand(
  chunks: Uint8Array[][],
  complete: Uint8Array,
  recovers: boolean,
  stray: Uint8Array | null = null,
): (out: Outgoing, emit: Emit) => boolean {
  let next = 0;
  let pending: number | null = null;
  let stale = false;
  let serving = false;
  const serve = (emit: Emit): void => {
    const chunk = chunks[next];
    if (chunk === undefined) {
      emit(GATT.dataFromStrap, complete);
      return;
    }
    pending = next;
    for (const frame of chunk) emit(GATT.dataFromStrap, frame);
  };
  return (out, emit) => {
    if (out.command === 22) {
      emit(GATT.cmdFromStrap, reply(out));
      if (stale) {
        if (stray !== null) emit(GATT.dataFromStrap, stray);
        if (recovers) {
          stale = false;
          pending = null;
        }
        return true;
      }
      serving = true;
      serve(emit);
      return true;
    }
    if (out.command === 23) {
      if (pending !== null && toHex(out.args.subarray(1, 9)) === toHex(token(pending))) {
        pending = null;
        next += 1;
        if (serving) serve(emit);
      }
      return true;
    }
    if (out.command === 20) {
      if (pending !== null) stale = true;
      serving = false;
      emit(GATT.cmdFromStrap, reply(out));
      return true;
    }
    return false;
  };
}

describe('lockAfterSync', () => {
  const result = (stoppedBy: SyncStop, chunks: number): Pick<SyncResult, 'stoppedBy' | 'chunks'> => ({ stoppedBy, chunks });

  it('clears a locked label once a sync brings history', () => {
    expect(lockAfterSync('locked', result('complete', 8))).toBe('open');
    expect(lockAfterSync('no-data', result('disconnect', 1))).toBe('open');
  });

  it('keeps the label when a sync brings nothing', () => {
    expect(lockAfterSync('locked', result('idle', 0))).toBe('locked');
    expect(lockAfterSync('open', result('complete', 0))).toBe('open');
    expect(lockAfterSync('unknown', result('pending', 0))).toBe('unknown');
  });

  it('marks the band locked when the sync says so', () => {
    expect(lockAfterSync('open', result('locked', 0))).toBe('locked');
  });
});

describe('syncHistory after the lock probe', () => {
  const chunks = (): Uint8Array[][] => [0, 1, 2].map((n) => biometricChunk(n, { firstT: T0 + n * 100, count: 10 }));

  it('asks again when the band refuses the first request after the probe, and does not call it locked', async () => {
    const { session, clock } = await band({ firmware: '50.43.2.0', onCommand: busyAfterProbeBand(chunks(), historyComplete(T0 + 500), true) });
    const probe = await probeLock(session);
    expect(probe.state).toBe('open');
    const start = clock.now();

    const result = await syncHistory(session, store, { deviceId, heldChunk: probe.heldChunk });

    expect(result).toMatchObject({ chunks: 3, samples: 30, stoppedBy: 'complete' });
    expect(log.filter((l) => l.startsWith('ack'))).toEqual([0, 1, 2].map((n) => `ack:${toHex(token(n))}`));
    expect(await sampleCount()).toBe(30);
    expect(clock.now() - start).toBeLessThan(15_000);
  });

  it('asks again when only an event arrives after the refused request', async () => {
    const stray = encodeEvent({ event: 9, unixS: T0 + 2 });
    const { session } = await band({ firmware: '50.43.2.0', onCommand: busyAfterProbeBand(chunks(), historyComplete(T0 + 500), true, stray) });
    const probe = await probeLock(session);

    const result = await syncHistory(session, store, { deviceId, heldChunk: probe.heldChunk });

    expect(result).toMatchObject({ chunks: 3, samples: 30, stoppedBy: 'complete' });
    expect(await sampleCount()).toBe(30);
  });

  it('reports idle, not locked, when a band that just sent history stays silent', async () => {
    const { session } = await band({ firmware: '50.43.2.0', onCommand: busyAfterProbeBand(chunks(), historyComplete(T0 + 500), false) });
    const probe = await probeLock(session);

    const held = await syncHistory(session, store, { deviceId, heldChunk: probe.heldChunk });
    const released = await syncHistory(session, store, { deviceId, released: true });

    expect(held).toMatchObject({ chunks: 0, stoppedBy: 'idle' });
    expect(released).toMatchObject({ chunks: 0, stoppedBy: 'idle' });
    expect(log.filter((l) => l.startsWith('ack'))).toEqual([]);
  });

  it('commits the chunk the probe held when the band answers with only its HISTORY_END', async () => {
    const { session } = await band({ onCommand: pendingAckBand(chunks(), historyComplete(T0 + 500)) });
    const probe = await probeLock(session);
    expect(probe.state).toBe('open');
    expect(probe.heldChunk?.endToken).toEqual(token(0));

    const result = await syncHistory(session, store, { deviceId, heldChunk: probe.heldChunk });

    expect(result).toMatchObject({ chunks: 3, samples: 30, stoppedBy: 'complete' });
    expect(log.filter((l) => l.startsWith('ack'))).toEqual([0, 1, 2].map((n) => `ack:${toHex(token(n))}`));
    expect(await sampleCount()).toBe(30);
  });

  it('keeps the held chunk with the caller when the sync stops before it was stored', async () => {
    const { session } = await band({ onCommand: pendingAckBand(chunks(), historyComplete(T0 + 500)) });
    const probe = await probeLock(session);
    let stored = 0;
    const opts = {
      deviceId,
      heldChunk: probe.heldChunk,
      onHeldStored: (): void => {
        stored += 1;
      },
    };

    const stopped = await syncHistory(session, store, { ...opts, signal: AbortSignal.abort() });
    expect(stopped).toMatchObject({ chunks: 0, stoppedBy: 'abort' });
    expect(stored).toBe(0);

    const result = await syncHistory(session, store, opts);
    expect(result).toMatchObject({ chunks: 3, samples: 30, stoppedBy: 'complete' });
    expect(stored).toBe(1);
  });

  it('without the held chunk it cannot get past the pending chunk and acknowledges nothing', async () => {
    const { session } = await band({ onCommand: pendingAckBand(chunks(), historyComplete(T0 + 500)) });
    await probeLock(session);

    const result = await syncHistory(session, store, { deviceId });

    expect(result.chunks).toBe(0);
    expect(result.stoppedBy).not.toBe('complete');
    expect(log.filter((l) => l.startsWith('ack'))).toEqual([]);
  });

  it('acknowledges a lone HISTORY_END for the chunk it already committed and carries on', async () => {
    const { session } = await band({ onCommand: pendingAckBand(chunks(), historyComplete(T0 + 500)) });
    const probe = await probeLock(session);
    const held = probe.heldChunk;
    if (held === null) throw new Error('probe held nothing');
    const committed = await store.commitChunk(
      { deviceId, endToken: held.endToken, frames: held.frames.map((f) => f.raw), clockOffsetS: null, receivedAt: 1 },
      [],
      { events: [], console: [], unknownFrames: 0, syncState: { deviceId, lastEndToken: held.endToken, lastSyncAt: 1, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null } },
    );
    expect(committed).toBeGreaterThan(0);
    log.length = 0;

    const result = await syncHistory(session, store, { deviceId });

    expect(result).toMatchObject({ chunks: 2, stoppedBy: 'complete' });
    expect(log.filter((l) => l.startsWith('ack'))).toEqual([0, 1, 2].map((n) => `ack:${toHex(token(n))}`));
  });

  it('ignores a held chunk whose token does not match the HISTORY_END', async () => {
    const { session } = await band({ onCommand: pendingAckBand(chunks(), historyComplete(T0 + 500)) });
    const probe = await probeLock(session);
    const held = probe.heldChunk;
    if (held === null) throw new Error('probe held nothing');

    const result = await syncHistory(session, store, { deviceId, heldChunk: { ...held, endToken: token(7) } });

    expect(result.chunks).toBe(0);
    expect(log.filter((l) => l.startsWith('ack'))).toEqual([]);
  });
});

describe('syncHistory', () => {
  it('stops at once as disconnected when the session is closed under it', async () => {
    const { session, clock } = await band({ chunks: [], onCommand: (out) => out.command === 22 });
    const start = clock.now();
    const running = syncHistory(session, store, { deviceId });
    for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    await session.close();
    expect(await running).toMatchObject({ stoppedBy: 'disconnect' });
    expect(clock.now() - start).toBeLessThan(5_000);
  });

  it('stores three chunks with three acknowledgements, each after its commit', async () => {
    const chunks = [0, 1, 2].map((n) => biometricChunk(n, { firstT: T0 + n * 100, count: 10 }));
    const { session, transport } = await band({ chunks, complete: historyComplete(T0 + 500) });
    const progress: number[] = [];
    const result = await syncHistory(session, store, { deviceId, onProgress: (p) => progress.push(p.chunks) });
    expect(result).toEqual({
      chunks: 3,
      frames: 36,
      samples: 30,
      discardedBeforeOwner: 0,
      unknownFrames: 0,
      stoppedBy: 'complete',
      lockUninitialized: false,
      signalRange: null,
    });
    expect(log).toEqual([
      'commit',
      `ack:${toHex(token(0))}`,
      'commit',
      `ack:${toHex(token(1))}`,
      'commit',
      `ack:${toHex(token(2))}`,
    ]);
    expect(progress).toEqual([1, 2, 3]);
    expect(await store.listChunkIds(deviceId)).toHaveLength(3);
    expect(await sampleCount()).toBe(30);
    const state = await store.getSyncState(deviceId);
    expect(state?.lastEndToken).toEqual(token(2));
    expect(state?.newestSampleT).toBe(T0 + 209);
    expect(state?.writePage).toBe(1_040);
    expect(state?.trimPage).toBe(1_000);
    expect(transport.commandsSent()).not.toContain(20);
    const acks = transport.writes.filter((w) => w.command === 23);
    expect(acks.map((a) => a.args.subarray(0, 9))).toEqual([0, 1, 2].map((n) => Uint8Array.of(1, ...token(n))));
  });

  it('stores the same chunks and samples when a compressor encodes them', async () => {
    const chunks = [0, 1].map((n) => biometricChunk(n, { firstT: T0 + n * 100, count: 10 }));
    const { session } = await band({ chunks, complete: historyComplete(T0 + 500) });
    let calls = 0;
    const result = await syncHistory(session, store, {
      deviceId,
      compressChunk: async (raw) => {
        calls += 1;
        return { blob: deflateSync(raw, { level: 1 }), sha256: sha256(raw) };
      },
    });
    expect(result.stoppedBy).toBe('complete');
    expect(calls).toBe(2);
    const ids = await store.listChunkIds(deviceId);
    expect(ids).toHaveLength(2);
    for (const [i, id] of ids.entries()) expect(await store.readChunkFrames(id)).toEqual(chunks[i]);
    expect(await sampleCount()).toBe(20);
  });

  it('a drop after commit and before the acknowledgement re-serves the chunk without duplicating samples', async () => {
    const chunks = [0, 1].map((n) => biometricChunk(n, { firstT: T0 + n * 100, count: 10 }));
    const first = await band({ chunks, complete: historyComplete(T0 + 500) });
    hooks.afterCommit = () => first.transport.dropLink();
    const interrupted = await syncHistory(first.session, store, { deviceId });
    hooks.afterCommit = undefined;
    expect(interrupted.stoppedBy).toBe('disconnect');
    expect(interrupted.chunks).toBe(1);
    expect(interrupted.samples).toBe(10);
    expect(log.filter((l) => l.startsWith('ack'))).toEqual([]);
    expect(await sampleCount()).toBe(10);
    const stateAfterDrop = await store.getSyncState(deviceId);

    const second = await band({ chunks: [chunks[0] ?? []], complete: historyComplete(T0 + 500) });
    const again = await syncHistory(second.session, store, { deviceId });
    expect(again.stoppedBy).toBe('complete');
    expect(await sampleCount()).toBe(10);
    const state = await store.getSyncState(deviceId);
    expect(state?.lastEndToken).toEqual(token(0));
    expect(state?.newestSampleT).toBe(stateAfterDrop?.newestSampleT);
    expect(second.transport.writes.filter((w) => w.command === 23)).toHaveLength(1);
  });

  it('sends no acknowledgement when commitChunk throws', async () => {
    const chunks = [biometricChunk(0, { firstT: T0, count: 5 })];
    const { session, transport } = await band({ chunks });
    store.commitChunk = async () => {
      throw new Error('disk full');
    };
    await expect(syncHistory(session, store, { deviceId })).rejects.toThrow('disk full');
    expect(transport.commandsSent()).not.toContain(23);
    expect(transport.commandsSent()).toContain(20);
  });

  it('archives an unknown-layout record raw and produces no sample for it', async () => {
    const unknown = encodeUnknownRecord({ layout: 99, recordIndex: 7, unixS: T0 + 3, length: 64 });
    const chunk = [
      encodeMetadata({ meta: 'HISTORY_START', unixS: T0 }),
      encodeBiometric({ recordIndex: 1, unixS: T0 + 1, heartRate: 61 }),
      unknown,
      encodeMetadata({ meta: 'HISTORY_END', unixS: T0 + 4, endToken: token(0) }),
    ];
    const { session } = await band({ chunks: [chunk], complete: historyComplete(T0 + 5) });
    const result = await syncHistory(session, store, { deviceId });
    expect(result.unknownFrames).toBe(1);
    expect(result.samples).toBe(1);
    const [chunkId] = await store.listChunkIds(deviceId);
    expect(chunkId).toBeDefined();
    const frames = await store.readChunkFrames(chunkId ?? -1);
    expect(frames.map(toHex)).toContain(toHex(unknown));
    expect((await store.samplesBetween(deviceId, T0, T0 + 10)).map((s) => s.t)).toEqual([T0 + 1]);
  });

  it('stores R21 and R26 seconds with their chunk id', async () => {
    const still: [number[], number[], number[]] = [new Array<number>(100).fill(0), new Array<number>(100).fill(0), new Array<number>(100).fill(4096)];
    const samples = Array.from({ length: 25 }, (_, i) => 207_400 + i);
    const chunk = [
      encodeMetadata({ meta: 'HISTORY_START', unixS: T0 }),
      encodeImu({ recordIndex: 1, unixS: T0 + 1, accel: still, gyro: still }),
      encodeImu({ recordIndex: 2, unixS: T0 + 2, accel: still, gyro: still }),
      encodeCompactOptical({ recordIndex: 3, unixS: T0 + 3, samples }),
      encodeCompactOptical({ recordIndex: 4, unixS: T0 + 4, samples }),
      encodeCompactOptical({ recordIndex: 5, unixS: T0 + 5, samples }),
      encodeMetadata({ meta: 'HISTORY_END', unixS: T0 + 6, endToken: token(0) }),
    ];
    const { session } = await band({ chunks: [chunk], complete: historyComplete(T0 + 7) });
    const result = await syncHistory(session, store, { deviceId });
    expect(result.unknownFrames).toBe(0);
    expect(result.signalRange).toEqual({ from: T0 + 1, to: T0 + 5 });
    expect((await imuBetween(store.driver, deviceId, T0, T0 + 10)).map((s) => s.t)).toEqual([T0 + 1, T0 + 2]);
    expect((await opticalBetween(store.driver, deviceId, T0, T0 + 10)).map((s) => [s.t, s.layout])).toEqual([
      [T0 + 3, 26],
      [T0 + 4, 26],
      [T0 + 5, 26],
    ]);
    const [chunkId] = await store.listChunkIds(deviceId);
    const linked = await store.driver.all<{ n: number }>('SELECT COUNT(*) AS n FROM imu_blocks WHERE chunk_id = ?', [chunkId ?? -1]);
    expect(linked[0]?.n).toBe(2);
  });

  it('ignores live motion records that arrive during a sync', async () => {
    const still: [number[], number[], number[]] = [new Array<number>(100).fill(0), new Array<number>(100).fill(0), new Array<number>(100).fill(4096)];
    const chunk = [
      encodeMetadata({ meta: 'HISTORY_START', unixS: T0 }),
      encodeBiometric({ recordIndex: 1, unixS: T0 + 1, heartRate: 61 }),
      encodeImu({ recordIndex: 2, unixS: T0 + 2, packetType: 43, accel: still, gyro: still }),
      encodeMetadata({ meta: 'HISTORY_END', unixS: T0 + 4, endToken: token(0) }),
    ];
    const { session } = await band({ chunks: [chunk], complete: historyComplete(T0 + 5) });
    const result = await syncHistory(session, store, { deviceId });
    expect(result.signalRange).toBeNull();
    expect(result.frames).toBe(3);
    expect(await imuBetween(store.driver, deviceId, T0, T0 + 10)).toEqual([]);
  });

  it('reports no signal range when a sync brings no optical or motion records', async () => {
    const { session } = await band({ chunks: [biometricChunk(0, { firstT: T0, count: 3 })], complete: historyComplete(T0 + 10) });
    expect((await syncHistory(session, store, { deviceId })).signalRange).toBeNull();
  });

  it('discards records before ownerSince and still acknowledges', async () => {
    const mixed = biometricChunk(0, { firstT: T0 - 5, count: 10 });
    const { session, transport } = await band({ chunks: [mixed], complete: historyComplete(T0 + 50) });
    const result = await syncHistory(session, store, { deviceId });
    expect(result.discardedBeforeOwner).toBe(5);
    expect(result.samples).toBe(5);
    expect(transport.commandsSent()).toContain(23);
    const stored = await store.samplesBetween(deviceId, 0, T0 + 100);
    expect(stored.every((s) => s.t >= T0)).toBe(true);
    const frames = await store.readChunkFrames((await store.listChunkIds(deviceId))[0] ?? -1);
    expect(frames).toHaveLength(7);
  });

  it('acknowledges a chunk of only pre-owner records and stores nothing', async () => {
    const old = biometricChunk(0, { firstT: T0 - 100, count: 10 });
    const { session, transport } = await band({ chunks: [old], complete: historyComplete(T0 + 50) });
    const result = await syncHistory(session, store, { deviceId });
    expect(result).toMatchObject({ chunks: 1, samples: 0, discardedBeforeOwner: 10, stoppedBy: 'complete' });
    expect(transport.writes.filter((w) => w.command === 23)).toHaveLength(1);
    expect(await sampleCount()).toBe(0);
    expect(await store.listChunkIds(deviceId)).toEqual([]);
  });

  it('commits events and console frames buffered between chunks into the next chunk', async () => {
    const between = [encodeEvent({ event: 9, unixS: T0 + 2 }), encodeConsole({ consoleSequence: 4, unixS: T0 + 2, text: 'boot' })];
    const { session, transport } = await band({
      chunks: [[...between, ...biometricChunk(0, { firstT: T0 + 10, count: 2 })]],
      complete: historyComplete(T0 + 50),
    });
    const result = await syncHistory(session, store, { deviceId });
    expect(result.frames).toBe(6);
    expect(transport.commandsSent()).toContain(23);
  });

  it('neither stores nor acknowledges a chunk that stays damaged, and stops with corrupt', async () => {
    const { stream, corrupt, headerBroken } = damagedChunk();
    const { session, transport } = await band({ chunks: [stream], complete: historyComplete(T0 + 60) });
    const result = await syncHistory(session, store, { deviceId });
    expect(result).toMatchObject({ chunks: 0, samples: 0, stoppedBy: 'corrupt' });
    expect(transport.commandsSent().filter((c) => c === 22)).toHaveLength(MAX_DAMAGED_ATTEMPTS);
    expect(transport.commandsSent()).not.toContain(23);
    expect(transport.commandsSent().at(-1)).toBe(20);
    expect(await store.listChunkIds(deviceId)).toEqual([]);
    expect(await sampleCount()).toBe(0);
    expect(log).toEqual(['abort', 'abort', 'abort']);
    expect(transport.wire.some((w) => w.dir === 'in' && toHex(w.data) === toHex(corrupt))).toBe(true);
    expect(transport.wire.some((w) => w.dir === 'in' && toHex(w.data) === toHex(headerBroken))).toBe(true);
  });

  it('re-requests a chunk damaged once and acknowledges it only after an intact copy is stored', async () => {
    const { stream, corrupt } = damagedChunk();
    const clean = biometricChunk(0, { firstT: T0, count: 4 });
    let requests = 0;
    const { session, transport } = await band({
      chunks: [clean],
      complete: historyComplete(T0 + 60),
      onCommand: (out, emit) => {
        if (out.command !== 22) return false;
        requests += 1;
        if (requests > 1) return false;
        emit(GATT.cmdFromStrap, reply(out));
        for (const frame of stream) emit(GATT.dataFromStrap, frame);
        return true;
      },
    });
    const result = await syncHistory(session, store, { deviceId });
    expect(result).toMatchObject({ chunks: 1, samples: 4, stoppedBy: 'complete' });
    const commands = transport.commandsSent();
    expect(commands.filter((c) => c === 22)).toHaveLength(2);
    expect(commands.lastIndexOf(22)).toBeLessThan(commands.indexOf(23));
    expect(commands.indexOf(20)).toBeLessThan(commands.lastIndexOf(22));
    expect(log).toEqual(['abort', 'commit', `ack:${toHex(token(0))}`]);
    const frames = await store.readChunkFrames((await store.listChunkIds(deviceId))[0] ?? -1);
    expect(frames.map(toHex)).toEqual(clean.map(toHex));
    expect(frames.map(toHex)).not.toContain(toHex(corrupt));
    expect((await store.samplesBetween(deviceId, T0, T0 + 100)).map((s) => s.t)).toEqual([T0, T0 + 1, T0 + 2, T0 + 3]);
  });

  it('does not acknowledge a repeated chunk that ends before the records of its damaged copy', async () => {
    const clean = biometricChunk(0, { firstT: T0, count: 4 });
    const damaged = clean.map((frame, i) => (i === 2 ? frame.slice(0, -1) : frame));
    const lateEnd = [...clean.slice(0, 2), ...clean.slice(-1), ...clean.slice(2)];
    const answers = [damaged, lateEnd];
    const storedAtAck: number[] = [];
    const { session } = await band({
      chunks: [clean],
      complete: historyComplete(T0 + 60),
      onCommand: (out, emit) => {
        if (out.command !== 22) return false;
        const answer = answers.shift();
        if (answer === undefined) return false;
        for (const frame of answer) emit(GATT.dataFromStrap, frame);
        return true;
      },
    });
    const result = await syncHistory(session, store, { deviceId, onProgress: (p) => storedAtAck.push(p.samples) });
    expect(result).toMatchObject({ chunks: 1, samples: 4, stoppedBy: 'complete' });
    expect(storedAtAck[0]).toBe(4);
    expect(log).toEqual(['abort', 'abort', 'commit', `ack:${toHex(token(0))}`]);
  });

  it('still remembers the damaged copy in a second sync on the same connection', async () => {
    const clean = biometricChunk(0, { firstT: T0, count: 4 });
    const damaged = clean.map((frame, i) => (i === 2 ? frame.slice(0, -1) : frame));
    const lateEnd = [...clean.slice(0, 1), ...clean.slice(-1), ...clean.slice(1)];
    const answers = [damaged, damaged, lateEnd, lateEnd];
    const { session } = await band({
      chunks: [clean],
      complete: historyComplete(T0 + 60),
      onCommand: (out, emit) => {
        const answer = out.command === 22 ? answers.shift() : undefined;
        if (answer === undefined) return false;
        for (const frame of answer) emit(GATT.dataFromStrap, frame);
        return true;
      },
    });
    expect((await syncHistory(session, store, { deviceId })).stoppedBy).toBe('corrupt');
    expect(await syncHistory(session, store, { deviceId })).toMatchObject({ chunks: 1, samples: 4, stoppedBy: 'complete' });
    expect(log.filter((line) => line !== 'abort')).toEqual(['commit', `ack:${toHex(token(0))}`]);
  });

  it.each([
    { name: 'the sync', probed: false },
    { name: 'the lock probe', probed: true },
  ])('asks again for a chunk whose first records came before its start, in $name', async ({ probed }) => {
    const clean = biometricChunk(0, { firstT: T0, count: 4 });
    const answers = [[...clean.slice(1, 3), ...clean.slice(0, 1), ...clean.slice(3)]];
    const { session } = await band({
      chunks: [clean],
      complete: historyComplete(T0 + 60),
      onCommand: (out, emit) => {
        const answer = out.command === 22 ? answers.shift() : undefined;
        if (answer === undefined) return false;
        for (const frame of answer) emit(GATT.dataFromStrap, frame);
        return true;
      },
    });
    const heldChunk = probed ? (await probeLock(session)).heldChunk : null;
    expect(heldChunk).toBeNull();
    const result = await syncHistory(session, store, { deviceId, heldChunk, released: probed });
    expect(result).toMatchObject({ chunks: 1, samples: 4, stoppedBy: 'complete' });
    expect(log.filter((line) => line !== 'abort')).toEqual(['commit', `ack:${toHex(token(0))}`]);
  });

  it('accepts a repeated chunk while live records of the band come in between', async () => {
    const clean = biometricChunk(0, { firstT: T0, count: 4 });
    const live = (n: number): Uint8Array => encodeBiometric({ recordIndex: 9_000 + n, unixS: T0 + 50 + n, heartRate: 61, packetType: 43 });
    let requests = 0;
    const { session } = await band({
      chunks: [],
      onCommand: (out, emit) => {
        if (out.command === 23) emit(GATT.dataFromStrap, historyComplete(T0 + 60));
        if (out.command !== 22) return false;
        requests += 1;
        const [start, first, ...rest] = clean;
        if (start === undefined || first === undefined) return false;
        for (const frame of [live(requests * 2), start, requests === 1 ? first.slice(0, -1) : first, live(requests * 2 + 1), ...rest]) emit(GATT.dataFromStrap, frame);
        return true;
      },
    });
    const result = await syncHistory(session, store, { deviceId });
    expect(result).toMatchObject({ chunks: 1, stoppedBy: 'complete' });
    expect(requests).toBe(2);
  });

  it('remembers a chunk that arrived damaged during the lock probe', async () => {
    const clean = biometricChunk(0, { firstT: T0, count: 4 });
    const damaged = clean.map((frame, i) => (i === 2 ? frame.slice(0, -1) : frame));
    const answers = [damaged, [...clean.slice(0, 1), ...clean.slice(-1), ...clean.slice(1)]];
    const { session } = await band({
      chunks: [clean],
      complete: historyComplete(T0 + 60),
      onCommand: (out, emit) => {
        const answer = out.command === 22 ? answers.shift() : undefined;
        if (answer === undefined) return false;
        for (const frame of answer) emit(GATT.dataFromStrap, frame);
        return true;
      },
    });
    const probe = await probeLock(session);
    expect(probe).toMatchObject({ sawHistory: true, heldChunk: null });
    const result = await syncHistory(session, store, { deviceId, released: true });
    expect(result).toMatchObject({ chunks: 1, samples: 4, stoppedBy: 'complete' });
    expect(log.filter((line) => line !== 'abort')).toEqual(['commit', `ack:${toHex(token(0))}`]);
  });

  it('keeps a band event that arrives while the link settles before a re-request', async () => {
    const { stream } = damagedChunk();
    let requests = 0;
    const { session, clock } = await band({
      chunks: [biometricChunk(0, { firstT: T0, count: 4 })],
      complete: historyComplete(T0 + 60),
      onCommand: (out, emit) => {
        if (out.command === 20) clock.schedule(500, () => emit(GATT.eventsFromStrap, encodeEvent({ event: 9, unixS: T0 + 70 })));
        if (out.command !== 22) return false;
        requests += 1;
        if (requests > 1) return false;
        for (const frame of stream) emit(GATT.dataFromStrap, frame);
        return true;
      },
    });
    const result = await syncHistory(session, store, { deviceId });
    expect(result).toMatchObject({ chunks: 1, samples: 4, stoppedBy: 'complete' });
    expect((await store.eventsOf(deviceId, [9])).map((e) => e.t)).toEqual([T0 + 70]);
  });

  it('keeps a band event that arrives after the last chunk when noise follows it', async () => {
    const { session } = await band({
      chunks: [biometricChunk(0, { firstT: T0, count: 4 })],
      onCommand: (out, emit) => {
        if (out.command !== 23) return false;
        emit(GATT.eventsFromStrap, encodeEvent({ event: 9, unixS: T0 + 70 }));
        emit(GATT.dataFromStrap, new Uint8Array(20));
        emit(GATT.dataFromStrap, historyComplete(T0 + 80));
        return true;
      },
    });
    const result = await syncHistory(session, store, { deviceId });
    expect(result).toMatchObject({ chunks: 1, samples: 4, stoppedBy: 'complete' });
    expect((await store.eventsOf(deviceId, [9])).map((e) => e.t)).toEqual([T0 + 70]);
  });

  it.each([
    { name: 'before any history', head: [], chunks: 0, withinMs: 30_000 },
    { name: 'after a chunk', head: biometricChunk(0, { firstT: T0, count: 4 }), chunks: 1, withinMs: 30_000 },
    // A slow band can be sending only the events of a chunk, so there it takes longer.
    { name: 'inside a chunk that never ends', head: biometricChunk(0, { firstT: T0, count: 4 }).slice(0, 3), chunks: 0, withinMs: 150_000 },
  ])('gives up on silent history even while the band keeps sending events, $name', async ({ head, chunks, withinMs }) => {
    const { session, clock } = await band({
      chunks: [],
      onCommand: (out, emit) => {
        if (out.command === 23) return true;
        if (out.command !== 22) return false;
        emit(GATT.cmdFromStrap, reply(out));
        for (const frame of head) emit(GATT.dataFromStrap, frame);
        for (let k = 1; k <= 100; k++) clock.schedule(k * 5_000, () => emit(GATT.eventsFromStrap, encodeEvent({ event: 14, unixS: T0 + k })));
        return true;
      },
    });
    const started = clock.now();
    const result = await syncHistory(session, store, { deviceId });
    expect(result).toMatchObject({ chunks, stoppedBy: 'idle' });
    expect(clock.now() - started).toBeLessThan(withinMs);
  });

  it('ignores the tail of an earlier transfer, re-requests, and ends like a clean run', async () => {
    const chunks = [0, 1, 2].map((n) => biometricChunk(n, { firstT: T0 + n * 100, count: 10 }));
    const strayTail = (chunks[0] ?? []).slice(5);
    let requests = 0;
    const { session, transport } = await band({
      chunks,
      complete: historyComplete(T0 + 500),
      onCommand: (out, emit) => {
        if (out.command !== 22) return false;
        requests += 1;
        if (requests > 1) return false;
        emit(GATT.cmdFromStrap, reply(out));
        for (const frame of [...strayTail, ...(chunks[0] ?? [])]) emit(GATT.dataFromStrap, frame);
        return true;
      },
    });
    const result = await syncHistory(session, store, { deviceId });
    expect(result).toMatchObject({ chunks: 3, samples: 30, stoppedBy: 'complete' });

    const commands = transport.commandsSent();
    const secondRequest = commands.lastIndexOf(22);
    expect(commands.filter((c) => c === 22)).toHaveLength(2);
    expect(commands.indexOf(23)).toBeGreaterThan(secondRequest);
    const acks = transport.writes.filter((w) => w.command === 23).map((w) => toHex(w.args.subarray(1, 9)));
    expect(acks).toEqual([0, 1, 2].map((n) => toHex(token(n))));
    for (const chunkId of await store.listChunkIds(deviceId)) {
      const frames = (await store.readChunkFrames(chunkId)).map(toHex);
      const served = chunks.find((c) => toHex(c[c.length - 1] ?? new Uint8Array(0)) === frames[frames.length - 1]);
      expect(frames).toEqual(served?.map(toHex));
    }

    const cleanStore = await openStore(openNodeDriver(':memory:'));
    const cleanDevice = await cleanStore.upsertDevice({ ...DEVICE, ownerSince: T0 });
    const clean = await band({ chunks, complete: historyComplete(T0 + 500) });
    await syncHistory(clean.session, cleanStore, { deviceId: cleanDevice.id });
    const strip = (rows: SampleRow[]): SampleRow[] => rows.map((r) => ({ ...r, deviceId: 0, chunkId: null }));
    expect(strip(await store.samplesBetween(deviceId, 0, 2 ** 40))).toEqual(
      strip(await cleanStore.samplesBetween(cleanDevice.id, 0, 2 ** 40)),
    );
    await cleanStore.driver.close();
  });

  it('stops with pending after a few requests that each bring only a lone HISTORY_END', async () => {
    const headless = (biometricChunk(0, { firstT: T0, count: 5 })).slice(1);
    const { session, transport } = await band({ chunks: [headless] });
    const result = await syncHistory(session, store, { deviceId });
    expect(result.stoppedBy).toBe('pending');
    expect(transport.commandsSent().filter((c) => c === 22)).toHaveLength(MAX_LONE_HISTORY_ENDS);
    expect(transport.commandsSent()).not.toContain(23);
    expect(await store.listChunkIds(deviceId)).toEqual([]);
  });

  it('throws OwnerSinceRequiredError for a device without an owner date and writes nothing', async () => {
    const unowned = await store.upsertDevice({ ...DEVICE, bleId: 'CC:DD', ownerSince: null });
    const { session, transport } = await band({ chunks: [biometricChunk(0, { firstT: T0, count: 3 })] });
    const before = transport.writes.length;
    await expect(syncHistory(session, store, { deviceId: unowned.id })).rejects.toBeInstanceOf(OwnerSinceRequiredError);
    expect(transport.writes.length).toBe(before);
  });

  it('drops events and console lines dated before ownerSince', async () => {
    const old = [encodeEvent({ event: 9, unixS: T0 - 10 }), encodeConsole({ consoleSequence: 3, unixS: T0 - 10, text: 'old' })];
    const fresh = [encodeEvent({ event: 9, unixS: T0 + 2 }), encodeConsole({ consoleSequence: 4, unixS: T0 + 2, text: 'new' })];
    const { session } = await band({
      chunks: [[...old, ...fresh, ...biometricChunk(0, { firstT: T0 + 10, count: 2 })]],
      complete: historyComplete(T0 + 50),
    });
    const result = await syncHistory(session, store, { deviceId });
    expect(result.frames).toBe(6);
    const events = await store.driver.all<{ t: number }>('SELECT t FROM events');
    const lines = await store.driver.all<{ t: number }>('SELECT t FROM console_log');
    expect(events.map((e) => e.t)).toEqual([T0 + 2]);
    expect(lines.map((e) => e.t)).toEqual([T0 + 2]);
  });

  it('stores battery pack events apart from band events and does not count them as unknown', async () => {
    const payload = encodePackSocPayload(22.9);
    const chunk = [
      encodeMetadata({ meta: 'HISTORY_START', unixS: T0 }),
      encodeBiometric({ recordIndex: 1, unixS: T0 + 1, heartRate: 61 }),
      encodeEvent({ packetType: 54, event: 20, unixS: T0 + 2, payload }),
      encodeEvent({ event: 20, unixS: T0 + 2, payload }),
      encodeMetadata({ meta: 'HISTORY_END', unixS: T0 + 4, endToken: token(0) }),
    ];
    const { session } = await band({ chunks: [chunk], complete: historyComplete(T0 + 5) });
    const result = await syncHistory(session, store, { deviceId });
    expect(result).toMatchObject({ frames: 5, unknownFrames: 0, samples: 1 });
    expect(await store.listPackEvents(deviceId, 10)).toEqual([
      { deviceId, t: T0 + 2, event: 20, name: 'BPK_HW_INFORMATION', payloadHex: toHex(payload) },
    ]);
    const events = await store.driver.all<{ name: string }>('SELECT name FROM events');
    expect(events.map((e) => e.name)).toEqual(['SERIAL_HEAD_REMOVED']);
  });

  it('drops battery pack events dated before ownerSince', async () => {
    const payload = encodePackSocPayload(40);
    const pack = [
      encodeEvent({ packetType: 54, event: 2, unixS: T0 - 10, payload }),
      encodeEvent({ packetType: 54, event: 2, unixS: T0 + 3, payload }),
    ];
    const { session } = await band({
      chunks: [[...biometricChunk(0, { firstT: T0 + 1, count: 1 }).slice(0, 2), ...pack, ...biometricChunk(0, { firstT: T0 + 1, count: 1 }).slice(2)]],
      complete: historyComplete(T0 + 50),
    });
    await syncHistory(session, store, { deviceId });
    expect((await store.listPackEvents(deviceId, 10)).map((e) => e.t)).toEqual([T0 + 3]);
  });

  describe('band clock', () => {
    const NOW_S = T0 + 50_000;
    const cases = [
      { name: 'a sentinel clock', helloUnixS: 0, firstT: 1_000 },
      { name: 'a clock three hours ahead', helloUnixS: NOW_S + 10_800, firstT: T0 - 50 },
    ];

    for (const c of cases) {
      it(`refuses to request or acknowledge anything with ${c.name} in strict mode`, async () => {
        const { session, transport } = await band({
          helloUnixS: c.helloUnixS,
          chunks: [biometricChunk(0, { firstT: c.firstT, count: 10 })],
          complete: historyComplete(c.firstT + 50),
        });
        const result = await syncHistory(session, store, { deviceId });
        expect(result).toMatchObject({ chunks: 0, samples: 0, discardedBeforeOwner: 0, stoppedBy: 'clock' });
        expect(transport.commandsSent()).toEqual([145]);
        expect(await store.listChunkIds(deviceId)).toEqual([]);
      });

      it(`stores everything and discards nothing with ${c.name} in store-all mode`, async () => {
        const { session, transport } = await band({
          helloUnixS: c.helloUnixS,
          chunks: [biometricChunk(0, { firstT: c.firstT, count: 10 })],
          complete: historyComplete(c.firstT + 50),
        });
        const result = await syncHistory(session, store, { deviceId, clockPolicy: 'store-all' });
        expect(result).toMatchObject({ chunks: 1, samples: 10, discardedBeforeOwner: 0, stoppedBy: 'complete' });
        expect(transport.commandsSent()).toContain(23);
        const [chunkId] = await store.listChunkIds(deviceId);
        expect((await store.getChunkMeta(chunkId ?? -1))?.clockOffsetS).toBe(session.clockOffsetS());
      });
    }

    it(`accepts an offset of exactly ${MAX_CLOCK_OFFSET_S} s`, async () => {
      const { session } = await band({
        helloUnixS: NOW_S - MAX_CLOCK_OFFSET_S,
        chunks: [biometricChunk(0, { firstT: T0, count: 3 })],
        complete: historyComplete(T0 + 50),
      });
      expect((await syncHistory(session, store, { deviceId })).stoppedBy).toBe('complete');
    });
  });

  it('reassembles frames split across notifications', async () => {
    const chunk = biometricChunk(0, { firstT: T0, count: 3 });
    const { session } = await band({
      onCommand: (out, emit) => {
        if (out.command !== 22) return false;
        const bytes = chunk.flatMap((f) => [...f]);
        for (let i = 0; i < bytes.length; i += 7) emit(GATT.dataFromStrap, Uint8Array.from(bytes.slice(i, i + 7)));
        return true;
      },
    });
    const result = await syncHistory(session, store, { deviceId, idleTimeoutMs: 1_000 });
    expect(result).toMatchObject({ chunks: 1, samples: 3, stoppedBy: 'idle' });
  });

  it('stops on abort after the current chunk is committed and acknowledged', async () => {
    const chunks = [0, 1, 2].map((n) => biometricChunk(n, { firstT: T0 + n * 100, count: 10 }));
    const { session, transport } = await band({ chunks, complete: historyComplete(T0 + 500) });
    const controller = new AbortController();
    let commits = 0;
    hooks.afterCommit = () => {
      commits += 1;
      if (commits === 2) controller.abort();
    };
    const result = await syncHistory(session, store, { deviceId, signal: controller.signal });
    expect(result).toMatchObject({ chunks: 2, samples: 20, stoppedBy: 'abort' });
    expect(log).toEqual(['commit', `ack:${toHex(token(0))}`, 'commit', `ack:${toHex(token(1))}`, 'abort']);
    expect(await store.listChunkIds(deviceId)).toHaveLength(2);
    expect(await sampleCount()).toBe(20);
    expect((await store.getSyncState(deviceId))?.lastEndToken).toEqual(token(1));
    expect(transport.commandsSent().at(-1)).toBe(20);
  });

  it('reports locked when a 50.43 band sends nothing, idle on older firmware', async () => {
    const locked = await band({ firmware: '50.43.2.0' });
    const lockedResult = await syncHistory(locked.session, store, { deviceId });
    expect(lockedResult.stoppedBy).toBe('locked');
    expect(locked.transport.commandsSent()).toContain(20);
    expect(locked.transport.commandsSent()).not.toContain(23);

    const silent = await band({ firmware: '50.38.1.0' });
    const start = silent.clock.now();
    const silentResult = await syncHistory(silent.session, store, { deviceId, idleTimeoutMs: 15_000 });
    expect(silentResult.stoppedBy).toBe('idle');
    expect(silent.clock.now() - start).toBeGreaterThanOrEqual(15_000);

    const fw5042 = parseFirmware('50.42.1.0');
    if (fw5042 === null) throw new Error('bad fw');
    const locked5042 = await band({
      firmware: '50.42.1.0',
      onCommand: (out, emit) => {
        if (out.command !== 145 || out.args[0] !== 3) return false;
        emit(
          GATT.cmdFromStrap,
          reply(out, 1, encodeHelloBody({ revision: 3, batteryPercent: 100, unixS: 1_800_000_000, firmware: fw5042, locked: true, certRemainingS: 0 })),
        );
        return true;
      },
    });
    const locked5042Result = await syncHistory(locked5042.session, store, { deviceId });
    expect(locked5042Result.stoppedBy).toBe('locked');
  });

  it('skips the request when the band reports nothing behind', async () => {
    const { session, transport } = await band({ pagesBehind: 0 });
    const result = await syncHistory(session, store, { deviceId });
    expect(result.stoppedBy).toBe('complete');
    expect(transport.commandsSent()).toEqual([145, 34]);
  });

  it('resolves with disconnect when the link drops mid-chunk and keeps earlier chunks', async () => {
    const chunks = [0, 1].map((n) => biometricChunk(n, { firstT: T0 + n * 100, count: 10 }));
    const { session, transport } = await band({
      onCommand: (out, emit) => {
        if (out.command === 22) {
          for (const f of chunks[0] ?? []) emit(GATT.dataFromStrap, f);
          return true;
        }
        if (out.command === 23) {
          for (const f of (chunks[1] ?? []).slice(0, 4)) emit(GATT.dataFromStrap, f);
          queueMicrotask(() => transport.dropLink());
          return true;
        }
        return false;
      },
    });
    const result = await syncHistory(session, store, { deviceId });
    expect(result).toMatchObject({ chunks: 1, samples: 10, stoppedBy: 'disconnect' });
    expect(await sampleCount()).toBe(10);
  });
});

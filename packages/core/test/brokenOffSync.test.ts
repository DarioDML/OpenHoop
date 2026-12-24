import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GATT, encodeBiometric, encodeConsole, encodeEvent, toHex } from '@openhoop/protocol';
import { Session, loadMissingRecords, openStore, syncHistory } from '../src/index';
import type { SqlDriver, SqlValue, Store, SyncOptions, SyncResult } from '../src/index';
import { openNodeDriver } from '../src/node/index';
import { FakeTransport, VirtualClock, biometricChunk, historyComplete, reply, scriptBand, token } from './fakeTransport';
import type { Emit } from './fakeTransport';

const NOW_S = 1_800_000_000;
const T0 = NOW_S - 86_400;
const EVENT = 14;

let store: Store;
let deviceId: number;
let clock: VirtualClock;
let storeIsFull = false;

beforeEach(async () => {
  clock = new VirtualClock(NOW_S * 1000);
  storeIsFull = false;
  const inner = openNodeDriver(':memory:');
  const driver: SqlDriver = {
    exec: (sql) => inner.exec(sql),
    run: (sql, params) => inner.run(sql, params),
    all<T extends Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]> {
      return inner.all<T>(sql, params);
    },
    transaction: (work) => (storeIsFull ? Promise.reject(new Error('disk full')) : inner.transaction(work)),
    close: () => inner.close(),
  };
  store = await openStore(driver);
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

const event = (t: number): Uint8Array => encodeEvent({ event: EVENT, unixS: t });
const packEvent = (t: number): Uint8Array => encodeEvent({ event: 2, unixS: t, packetType: 54 });
const line = (t: number, consoleSequence: number): Uint8Array => encodeConsole({ consoleSequence, unixS: t, text: 'made up' });

const chunk = biometricChunk(0, { firstT: T0, count: 10 });
/** The chunk with an event, a battery pack event and a console line after its third record. */
const withEvent = chunk.flatMap((frame, i) => (i === 3 ? [frame, event(T0 + 3), packEvent(T0 + 3), line(T0 + 3, 7)] : [frame]));

interface Run {
  result: SyncResult;
  acknowledged: string[];
}

/** `script` answers a request for history. Once a chunk is acknowledged there is nothing left. */
async function sync(script: (emit: Emit, transport: FakeTransport) => void, opts: Partial<SyncOptions> = {}, onRange?: { script: (emit: Emit, transport: FakeTransport) => void; pagesBehind?: number }): Promise<Run> {
  const transport = new FakeTransport();
  const acknowledged: string[] = [];
  scriptBand(transport, {
    clock,
    pagesBehind: onRange?.pagesBehind ?? 40,
    onCommand: (out, emit) => {
      if (out.command === 34) onRange?.script(emit, transport);
      if (out.command !== 22 && out.command !== 23) return false;
      emit(GATT.cmdFromStrap, reply(out));
      if (out.command === 22) script(emit, transport);
      else {
        acknowledged.push(toHex(out.args.slice(1, 9)));
        send(emit, [historyComplete(NOW_S)]);
      }
      return true;
    },
  });
  const session = new Session(transport, { clock });
  await session.open();
  return { result: await syncHistory(session, store, { deviceId, ...opts }), acknowledged };
}

const send = (emit: Emit, frames: readonly Uint8Array[]): void => {
  for (const frame of frames) emit(GATT.dataFromStrap, frame);
};
const healthy = (emit: Emit): void => send(emit, withEvent);
const eventTimes = async (): Promise<number[]> => (await store.eventsOf(deviceId, [EVENT])).map((row) => row.t);
const count = async (table: 'events' | 'battery_pack_events' | 'console_log' | 'samples_1hz' | 'raw_chunks'): Promise<number> => (await store.driver.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0]?.n ?? 0;

describe('a sync that breaks off in the middle of a chunk', () => {
  const abort = new AbortController();
  it.each([
    { stop: 'disconnect', script: (emit: Emit, transport: FakeTransport): void => { send(emit, withEvent.slice(0, 8)); transport.dropLink(); } },
    { stop: 'disconnect', script: (emit: Emit, transport: FakeTransport): void => { send(emit, withEvent.slice(0, 8)); clock.schedule(2_000, () => transport.dropLink()); } },
    { stop: 'abort', script: (emit: Emit): void => { send(emit, withEvent.slice(0, 8)); abort.abort(); }, signal: abort.signal },
    { stop: 'idle', script: (emit: Emit): void => send(emit, withEvent.slice(0, 8)) },
    { stop: 'corrupt', script: (emit: Emit): void => send(emit, withEvent.map((frame, i) => (i === 1 ? damaged(frame) : frame))) },
    { stop: 'pending', script: (emit: Emit): void => send(emit, withEvent.slice(1)) },
  ])('keeps the band events that arrived intact and acknowledges nothing: $stop', async ({ stop, script, signal }) => {
    const { result, acknowledged } = await sync(script, signal === undefined ? {} : { signal });
    expect(result.stoppedBy).toBe(stop);
    expect(acknowledged).toEqual([]);
    expect(await eventTimes()).toEqual([T0 + 3]);
    expect(await count('console_log')).toBe(1);
    expect(await count('battery_pack_events')).toBe(1);
    expect(await count('samples_1hz')).toBe(0);
    expect((await store.getSyncState(deviceId))?.lastEndToken ?? null).toBeNull();

    const whole = await sync(healthy);
    expect(whole).toMatchObject({ result: { stoppedBy: 'complete', samples: 10 }, acknowledged: [toHex(token(0))] });
    expect(await eventTimes()).toEqual([T0 + 3]);
    expect(await count('console_log')).toBe(1);
    expect(await count('battery_pack_events')).toBe(1);
  });

  const frames = async (): Promise<number> => (await store.driver.all<{ n: number }>('SELECT COALESCE(SUM(frame_count), 0) AS n FROM raw_chunks'))[0]?.n ?? 0;

  it('does not store the same events again each time it breaks off', async () => {
    const cut = (emit: Emit): void => send(emit, withEvent.slice(0, 8));
    await sync(cut);
    expect(await frames()).toBe(3);
    await sync((emit) => send(emit, [event(T0 + 50), ...withEvent.slice(0, 8)]));
    expect(await eventTimes()).toEqual([T0 + 3, T0 + 50]);
    await sync(cut);
    expect(await frames()).toBe(4);
  });

  it('does not pass for a sync that brought history', async () => {
    await sync((emit) => send(emit, chunk));
    const before = await store.getSyncState(deviceId);
    const missing = await loadMissingRecords(store, deviceId);
    clock.advance(3_600_000);
    await sync((emit) => send(emit, [...biometricChunk(1, { firstT: T0 + 100, count: 10 }).slice(0, 4), event(T0 + 102)]));
    expect(await eventTimes()).toEqual([T0 + 102]);
    expect(await store.getSyncState(deviceId)).toEqual(before);
    expect(await loadMissingRecords(store, deviceId)).toBe(missing);
  });

  const fails = new AbortController();
  it.each([
    { stop: 'disconnect', end: (transport: FakeTransport): void => transport.dropLink() },
    { stop: 'abort', end: (): void => fails.abort(), signal: fails.signal },
    { stop: 'idle', end: (): void => undefined },
  ])('still says why it broke off when the events cannot be stored, and that they were not: $stop', async ({ stop, end, signal }) => {
    const { result } = await sync((emit, transport) => {
      send(emit, withEvent.slice(0, 8));
      storeIsFull = true;
      end(transport);
    }, signal === undefined ? {} : { signal });
    expect(result.stoppedBy).toBe(stop);
    expect(result.storeError?.message).toBe('disk full');
  });

  it('keeps no event from before the owner date', async () => {
    await sync((emit) => send(emit, [...chunk.slice(0, 3), event(T0 - 5_000)]));
    expect(await count('events')).toBe(0);
    expect(await count('raw_chunks')).toBe(0);
  });
});

describe('an event that arrives while the band is asked how much history it has', () => {
  const early = (emit: Emit): void => emit(GATT.eventsFromStrap, event(T0 + 60));

  it('is kept when history follows', async () => {
    const { result } = await sync(healthy, {}, { script: early });
    expect(result).toMatchObject({ stoppedBy: 'complete', samples: 10 });
    expect(await eventTimes()).toEqual([T0 + 3, T0 + 60]);
  });

  it('is kept when there is no history', async () => {
    const { result } = await sync(healthy, {}, { script: early, pagesBehind: 0 });
    expect(result).toMatchObject({ stoppedBy: 'complete', chunks: 0 });
    expect(await eventTimes()).toEqual([T0 + 60]);
  });

  it('is kept when the link drops', async () => {
    const { result } = await sync(healthy, {}, {
      script: (emit, transport) => {
        early(emit);
        transport.dropLink();
      },
    });
    expect(result.stoppedBy).toBe('disconnect');
    expect(await eventTimes()).toEqual([T0 + 60]);
  });

  it('still says that the link dropped when it cannot be stored', async () => {
    const { result } = await sync(healthy, {}, {
      script: (emit, transport) => {
        early(emit);
        storeIsFull = true;
        transport.dropLink();
      },
    });
    expect(result).toMatchObject({ stoppedBy: 'disconnect', storeError: new Error('disk full') });
  });

  it('takes no history from before its own request', async () => {
    const { result, acknowledged } = await sync(healthy, {}, { script: (emit) => send(emit, biometricChunk(5, { firstT: T0 + 500, count: 3 })) });
    expect(result).toMatchObject({ stoppedBy: 'complete', samples: 10 });
    expect(acknowledged).toEqual([toHex(token(0))]);
  });
});

describe('a chunk that holds only events for a while', () => {
  const [start, ...records] = chunk;
  const slowly = (emit: Emit, frames: readonly Uint8Array[], everyMs: number): void => {
    frames.forEach((frame, i) => clock.schedule(i * everyMs, () => emit(GATT.dataFromStrap, frame)));
  };

  it('is waited for when a slow band is still sending it', async () => {
    const events = Array.from({ length: 40 }, (_, i) => event(T0 - 100 + i));
    const { result, acknowledged } = await sync((emit) => slowly(emit, [...(start === undefined ? [] : [start]), ...events, ...records], 900));
    expect(result).toMatchObject({ stoppedBy: 'complete', chunks: 1, samples: 10 });
    expect(acknowledged).toEqual([toHex(token(0))]);
    expect(await count('events')).toBe(40);
  });

  const live = (n: number): Uint8Array => encodeBiometric({ packetType: 43, recordIndex: 9_000 + n, unixS: T0 + 500 + n, heartRate: 61 });
  it.each([
    { what: 'events', make: (n: number): Uint8Array => event(T0 + 20 + n) },
    { what: 'live records', make: live },
  ])('is given up in the end when only $what keep coming', async ({ make }) => {
    const started = clock.now();
    const { result } = await sync((emit) => slowly(emit, [...chunk.slice(0, 5), ...Array.from({ length: 400 }, (_, i) => make(i))], 2_000));
    expect(result.stoppedBy).toBe('idle');
    expect(clock.now() - started).toBeLessThan(180_000);
  });
});

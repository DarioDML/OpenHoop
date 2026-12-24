import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GATT, decodeFrame, encodeBiometric, encodeImu } from '@openhoop/protocol';
import { itemAt } from '@openhoop/protocol/guards';
import { Session, openStore, probeLock, syncHistory } from '../src/index';
import type { SqlDriver, SqlValue, Store, SyncResult } from '../src/index';
import { openNodeDriver } from '../src/node/index';
import { historyEmptied, noteHistoryEmptied, rememberClockRestart } from '../src/clockRestart';
import { loadSkippedHistory, noteDamagedPart } from '../src/damagedHistory';
import { RECORDS_PER_WRITE } from '../src/sync';
import { loadMissingRecords } from '../src/recordGaps';
import { HistoryLedger, MAX_UNSTORED_RECORDS, recordKey } from '../src/historyLedger';
import type { HistoryRecord } from '../src/historyLedger';
import { FakeTransport, VirtualClock, biometricChunk, historyComplete, scriptBand, token } from './fakeTransport';

const NOW_S = 1_800_000_000;
const T0 = NOW_S - 86_400;
const DAY_S = 86_400;
const ALL = [0, 1, 2, 3];
const NOTHING_LEFT = [historyComplete(NOW_S)];

/** Its start, its four records and its end. */
function chunkOfFour(n: number, opts: { firstT: number; firstIndex?: number }): [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array] {
  const frames = biometricChunk(n, { ...opts, count: 4 });
  return [itemAt(frames, 0), itemAt(frames, 1), itemAt(frames, 2), itemAt(frames, 3), itemAt(frames, 4), itemAt(frames, 5)];
}

const [S, r0, r1, r2, r3, E] = chunkOfFour(0, { firstT: T0 });
const whole = [S, r0, r1, r2, r3, E];
const [nextS, q0, q1, q2, q3, nextE] = chunkOfFour(1, { firstT: T0 + 100, firstIndex: 4 });
const BOTH = [...ALL, 100, 101, 102, 103];

function bad(frame: Uint8Array): Uint8Array {
  const out = frame.slice();
  out[out.length - 1] = (out[out.length - 1] ?? 0) ^ 0xff;
  return out;
}

let store: Store;
let deviceId: number;
let clock: VirtualClock;
/** Runs once, right after the first write of a chunk is committed and before the sync hears of it. */
let afterCommit: (() => void) | null;

beforeEach(async () => {
  clock = new VirtualClock(NOW_S * 1000);
  afterCommit = null;
  const inner = openNodeDriver(':memory:');
  const driver: SqlDriver = {
    exec: (sql) => inner.exec(sql),
    run: (sql, params) => inner.run(sql, params),
    all<T extends Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]> {
      return inner.all<T>(sql, params);
    },
    transaction: async (work) => {
      const result = await inner.transaction(work);
      const act = afterCommit;
      afterCommit = null;
      act?.();
      return result;
    },
    close: () => inner.close(),
  };
  store = await openStore(driver);
  deviceId = (await store.upsertDevice({ bleId: 'AA:BB', name: null, model: '5.0', firmware: '50.38.1.0', serial: null, ownerSince: T0 - 1_000, configSnapshot: null })).id;
});

afterEach(async () => {
  await store.driver.close();
});

const seconds = async (): Promise<number[]> => (await store.samplesBetween(deviceId, T0, T0 + 1_000)).map((sample) => sample.t - T0);

interface Link {
  results: SyncResult[];
  /** What the store held each time the band was told that it may erase the chunk. */
  storedAtAck: number[][];
  requests: number;
}

interface LinkOptions {
  probe?: boolean;
  syncs?: number;
  onRequest?: (transport: FakeTransport, request: number) => void;
  dropAtAck?: boolean;
  /** What the band sends after an acknowledgement. */
  next?: readonly Uint8Array[];
  onAck?: (transport: FakeTransport, acknowledgement: number) => readonly Uint8Array[];
}

/** One connection, on which each request gets the next answer. After an acknowledgement nothing is left. */
async function connect(answers: readonly (readonly Uint8Array[])[], opts: LinkOptions = {}): Promise<Link> {
  const transport = new FakeTransport();
  const storedAtAck: number[][] = [];
  let requests = 0;
  let acknowledgements = 0;
  scriptBand(transport, {
    clock,
    onCommand: (out, emit) => {
      if (out.command === 22) {
        for (const frame of answers[requests] ?? NOTHING_LEFT) emit(GATT.dataFromStrap, frame);
        requests += 1;
        opts.onRequest?.(transport, requests);
        return true;
      }
      if (out.command !== 23) return false;
      if (opts.dropAtAck === true) transport.dropLink();
      acknowledgements += 1;
      const number = acknowledgements;
      void seconds().then((stored) => {
        storedAtAck.push(stored);
        for (const frame of opts.onAck?.(transport, number) ?? opts.next ?? NOTHING_LEFT) emit(GATT.dataFromStrap, frame);
      });
      return true;
    },
  });
  const session = new Session(transport, { clock });
  await session.open();
  const probe = opts.probe === true ? await probeLock(session) : null;
  const results: SyncResult[] = [];
  for (let i = 0; i < (opts.syncs ?? 1); i++) results.push(await syncHistory(session, store, { deviceId, heldChunk: probe?.heldChunk ?? null, released: probe?.sawHistory ?? false }));
  return { results, storedAtAck, requests };
}

describe('a chunk is acknowledged only when every record that arrived is stored', () => {
  it.each<{ name: string; answers: Uint8Array[][]; opts?: LinkOptions }>([
    { name: 'when its start came again during the lock check', answers: [[S, r0, r1, S, r2, r3, E], [E]], opts: { probe: true } },
    { name: 'when the lock check held all of it and the sync gets only its start and end', answers: [whole, [S, E]], opts: { probe: true } },
    { name: 'when a damaged record came before a late start', answers: [[bad(r0), S, r1, r2, r3, E], whole] },
    { name: 'when the start was damaged too and came again', answers: [[bad(S), bad(r0), S, r1, r2, r3, E], whole] },
    { name: 'when the end came before a damaged record', answers: [[S, r0, r1, r2, E, bad(r3)], whole] },
    { name: 'when a second sync on the connection gets only the rest of it', answers: [[S, r0, r1], [S, r2, r3, E], whole], opts: { syncs: 2 } },
    { name: 'when a repeat ends before the records that were damaged', answers: [[S, r0, bad(r1), bad(r2), bad(r3), E], [S, r0, E, r1, r2, r3, E], whole] },
  ])('$name', async ({ answers, opts }) => {
    expect((await connect(answers, opts)).storedAtAck).toEqual([ALL]);
  });

  it('does not acknowledge what the lock check missed before a late start', async () => {
    const { results, storedAtAck } = await connect([[bad(r0), S, r1, r2, r3, E], [E], [E], [E]], { probe: true });
    expect(results[0]?.stoppedBy).toBe('pending');
    expect(storedAtAck).toEqual([]);
  });

  it('does not give up on a record that the lock check held', async () => {
    for (let day = 3; day > 0; day--) await noteDamagedPart(store, deviceId, token(0), T0 - day * DAY_S);
    const spoiled = [S, r0, bad(r1), r2, r3, E];
    expect((await connect([whole, spoiled, spoiled, spoiled], { probe: true })).storedAtAck).toEqual([ALL]);
  });

  it('waits for the rest when the end of a repeat comes long before it', async () => {
    const rest = (transport: FakeTransport, request: number): void => {
      if (request === 2) clock.schedule(1_500, () => [r1, r2, r3, E].forEach((frame) => transport.notify(GATT.dataFromStrap, frame)));
    };
    const link = await connect([[S, r0, bad(r1), bad(r2), bad(r3), E], [S, r0, E]], { onRequest: rest });
    expect(link).toMatchObject({ storedAtAck: [ALL], requests: 2 });
  });

  it('waits for the rest as well when nothing of the first copy was intact', async () => {
    const rest = (transport: FakeTransport, request: number): void => {
      if (request === 2) clock.schedule(1_500, () => [r1, r2, r3, E].forEach((frame) => transport.notify(GATT.dataFromStrap, frame)));
    };
    expect((await connect([whole.map(bad), [S, r0, E]], { syncs: 2, onRequest: rest })).storedAtAck).toEqual([ALL]);
  });

  it('takes the whole copy when the one that the lock check held turns out to lack a record', async () => {
    expect((await connect([[S, r0, r1, r2, E], whole], { probe: true })).storedAtAck).toEqual([ALL]);
  });

  it('does not use the copy that the lock check held when a damaged one brings a record it lacks', async () => {
    const { storedAtAck, requests } = await connect([[S, r0, r1, r2, E], [S, r0, bad(r1), r2, r3, E], whole], { probe: true });
    expect({ storedAtAck, requests }).toEqual({ storedAtAck: [ALL], requests: 3 });
  });

  it('does not ask again for a chunk because the end of the one before comes in the middle of it', async () => {
    const second = biometricChunk(1, { firstT: T0 + 100, count: 4 });
    const transport = new FakeTransport();
    scriptBand(transport, { clock, chunks: [whole, [...second.slice(0, 3), E, ...second.slice(3)]], complete: historyComplete(NOW_S) });
    const session = new Session(transport, { clock });
    await session.open();
    expect(await syncHistory(session, store, { deviceId })).toMatchObject({ samples: 8 });
    expect(transport.commandsSent().filter((command) => command === 22)).toHaveLength(1);
  });

  it('stops asking when the band keeps sending the end of a chunk it was told to erase', async () => {
    await connect([whole], { dropAtAck: true });
    const link = await connect(Array.from({ length: 40 }, () => [E]), { next: [] });
    expect(link.results[0]?.stoppedBy).toBe('pending');
    expect(link.requests).toBeLessThan(10);
  });

  it.each([
    { name: 'nothing', after: [], emptied: true },
    { name: 'a record without an end', after: [r0], emptied: false },
    { name: 'a damaged record', after: [bad(r0)], emptied: false },
  ])('knows whether the band is empty when it says so after $name', async ({ after, emptied }) => {
    const first = biometricChunk(1, { firstT: T0 + 100, count: 4 });
    expect((await connect([first], { next: [S, ...after, ...NOTHING_LEFT] })).results[0]).toMatchObject({ stoppedBy: 'complete', chunks: 1 });
    expect(await historyEmptied(store, deviceId, T0 - 1_000)).toBe(emptied);
  });

  it('waits for the rest when a record comes while the chunk is being stored', async () => {
    const onRequest = (transport: FakeTransport): void => {
      afterCommit = () => transport.notify(GATT.dataFromStrap, r3);
    };
    const link = await connect([[S, r0, r1, r2, E]], { onRequest });
    expect(link).toMatchObject({ storedAtAck: [ALL], requests: 1, results: [{ stoppedBy: 'complete', chunks: 1, samples: 4 }] });
  });

  it('forgets that it stored a chunk of which a damaged record came right after, also when the link drops then', async () => {
    const onRequest = (transport: FakeTransport): void => {
      afterCommit = () => {
        transport.notify(GATT.dataFromStrap, bad(r3));
        clock.schedule(500, () => transport.dropLink());
      };
    };
    const link = await connect([[S, r0, r1, r2, E]], { onRequest });
    expect(link).toMatchObject({ storedAtAck: [], results: [{ stoppedBy: 'disconnect', chunks: 0, samples: 0 }] });
    expect((await store.getSyncState(deviceId))?.lastEndToken).toBeNull();
    expect((await connect([[S, r0, r1, r2, bad(r3), E], whole])).storedAtAck).toEqual([ALL]);
  });

  it('keeps a record that the copy stored by an earlier sync lacked', async () => {
    expect((await connect([[S, r0, r1, r2, E]], { dropAtAck: true })).results[0]?.stoppedBy).toBe('disconnect');
    expect((await connect([[S, r0, bad(r1), r2, r3, E]])).storedAtAck).toEqual([ALL]);
  });

  it('stores a record that a later copy brings before it acknowledges that chunk again', async () => {
    const onAck = (_: FakeTransport, acknowledgement: number): readonly Uint8Array[] => (acknowledgement === 1 ? [] : NOTHING_LEFT);
    const link = await connect([[S, r0, r1, r2, E], whole], { syncs: 2, onAck });
    expect(link.storedAtAck).toEqual([[0, 1, 2], ALL]);
  });

  it('stores a late record before it acknowledges again, also when the link drops then', async () => {
    const onAck = (transport: FakeTransport, acknowledgement: number): readonly Uint8Array[] => {
      if (acknowledgement === 1) return [r3, E];
      transport.dropLink();
      return [];
    };
    const link = await connect([[S, r0, r1, r2, E]], { onAck });
    expect(link).toMatchObject({ storedAtAck: [[0, 1, 2], ALL], results: [{ stoppedBy: 'disconnect' }] });
  });

  it.each([8_192, 5 * 8_192])('tells a record from one with the same number %i s earlier', async (later) => {
    const again = biometricChunk(1, { firstT: T0 + later, count: 4, firstIndex: 0 });
    const onAck = (_: FakeTransport, acknowledgement: number): readonly Uint8Array[] => {
      if (acknowledgement === 1) return [...again.slice(0, 3), E, ...again.slice(3)];
      return acknowledgement === 2 ? [] : NOTHING_LEFT;
    };
    expect((await connect([whole], { onAck })).results[0]).toMatchObject({ stoppedBy: 'complete', chunks: 2 });
    expect((await store.samplesBetween(deviceId, T0 + later, T0 + later + 10)).map((sample) => sample.t - T0 - later)).toEqual(ALL);
  });

  it('is not held up by a record that came after its chunk was erased', async () => {
    const clean = [nextS, q0, q1, q2, q3, nextE];
    const onAck = (_: FakeTransport, acknowledgement: number): readonly Uint8Array[] => (acknowledgement === 1 ? [r3, nextS, q0, bad(q1), q2, q3, nextE] : NOTHING_LEFT);
    const link = await connect([[S, r0, r1, r2, E], clean, clean], { onAck });
    expect(link).toMatchObject({ storedAtAck: [[0, 1, 2], BOTH], results: [{ stoppedBy: 'complete', chunks: 2 }], requests: 3 });
  });

  it('is not held up by late records of an erased chunk that come out of order', async () => {
    const clean = [nextS, q0, q1, q2, q3, nextE];
    const onAck = (_: FakeTransport, acknowledgement: number): readonly Uint8Array[] => (acknowledgement === 1 ? [nextS, q0, r2, bad(q1), r1, q2, q3, nextE] : NOTHING_LEFT);
    const link = await connect([[S, r0, r3, E], clean, clean], { onAck });
    expect(link).toMatchObject({ storedAtAck: [[0, 3], BOTH], results: [{ stoppedBy: 'complete', chunks: 2 }], requests: 3 });
  });

  it.each([
    { name: 'a record that every copy lacks, with a gap before it', first: [nextS, q0, bad(q1), q2, q3, nextE], again: [nextS, q3, nextE] },
    { name: 'the last records', first: [nextS, q0, bad(q1), q2, q3, nextE], again: [nextS, q0, nextE] },
    { name: 'one after it, and one before it never came', first: [nextS, bad(q0), q1, bad(q2), q3, nextE], again: [nextS, q1, nextE] },
  ])('does not take a short copy for whole when an earlier one brought $name', async ({ first, again }) => {
    const onAck = (_: FakeTransport, acknowledgement: number): readonly Uint8Array[] => (acknowledgement === 1 ? first : NOTHING_LEFT);
    const link = await connect([whole, again, again, again], { onAck });
    expect(link).toMatchObject({ storedAtAck: [ALL], results: [{ stoppedBy: 'corrupt' }] });
  });

  it('is not held up by a late record of an erased chunk when the band skipped a number after that', async () => {
    const [later, ...records] = chunkOfFour(1, { firstT: T0 + 100, firstIndex: 6 });
    const onAck = (_: FakeTransport, acknowledgement: number): readonly Uint8Array[] => (acknowledgement === 1 ? [r1, later, bad(q0), ...records] : NOTHING_LEFT);
    const link = await connect([[S, r0, r2, r3, E], [later, ...records], [later, ...records]], { onAck });
    expect(link).toMatchObject({ storedAtAck: [[0, 2, 3], BOTH], results: [{ stoppedBy: 'complete', chunks: 2 }] });
  });

  it('does not take the records of this chunk for older ones when the band started counting again', async () => {
    const [later, n0, n1, ...others] = chunkOfFour(1, { firstT: T0 + 100, firstIndex: 0 });
    const onAck = (_: FakeTransport, acknowledgement: number): readonly Uint8Array[] => (acknowledgement === 1 ? [later, n0, bad(n1), ...others] : NOTHING_LEFT);
    const short = [later, n0, nextE];
    expect(await connect([whole, short, short, short], { onAck })).toMatchObject({ storedAtAck: [ALL], results: [{ stoppedBy: 'corrupt' }] });
  });

  it('gives the band its full time to answer again after an early end', async () => {
    const onRequest = (transport: FakeTransport, request: number): void => {
      if (request === 2) clock.schedule(1_000, () => [bad(r1), E].forEach((frame) => transport.notify(GATT.dataFromStrap, frame)));
      if (request === 3) clock.schedule(13_000, () => whole.forEach((frame) => transport.notify(GATT.dataFromStrap, frame)));
    };
    expect(await connect([[S, r0, ...[r1, r2, r3, E].map(bad), E], [S, r0, E], []], { onRequest })).toMatchObject({ storedAtAck: [ALL], requests: 3 });
  });

  it('does not take copies that all end early for the whole chunk when they would leave a gap', async () => {
    const link = await connect([[S, r0, bad(r1), r2, r3, E], [S, r0, E], [S, r0, E], [S, r0, E]]);
    expect(link).toMatchObject({ storedAtAck: [], results: [{ stoppedBy: 'corrupt' }] });
  });

  it('does not use the copy that the lock check held when a record that it lacks comes damaged', async () => {
    const spoiled = [S, r0, r1, r2, bad(r3), E];
    const link = await connect([[S, r0, r1, r2, E], spoiled, spoiled, spoiled], { probe: true });
    expect(link).toMatchObject({ storedAtAck: [], results: [{ stoppedBy: 'corrupt' }] });
  });

  it('does not take a start and an end for the whole chunk after its records came damaged', async () => {
    expect((await connect([[S, bad(r0), bad(r1), bad(r2), bad(r3), E], [S, E], whole], { probe: true })).storedAtAck).toEqual([ALL]);
  });

  it('takes a chunk without records for whole when the damage was in the one before', async () => {
    const onAck = (_: FakeTransport, acknowledgement: number): readonly Uint8Array[] => (acknowledgement === 1 ? [nextS, nextE] : NOTHING_LEFT);
    expect(await connect([[S, bad(r0), r1, r2, r3, E], whole], { onAck })).toMatchObject({ storedAtAck: [ALL, ALL], results: [{ stoppedBy: 'complete' }], requests: 2 });
  });

  it('takes a chunk without records for whole when nothing was damaged', async () => {
    expect(await connect([[S, E], [S, E]], { probe: true })).toMatchObject({ storedAtAck: [[]], results: [{ stoppedBy: 'complete' }] });
  });

  it.each([
    { name: 'live records', make: (k: number): Uint8Array => encodeBiometric({ recordIndex: 900 + k, unixS: NOW_S + k, heartRate: 61, packetType: 43 }) },
    { name: 'copies of a record', make: (): Uint8Array => r0 },
    { name: 'copies of the end', make: (): Uint8Array => E },
  ])('does not wait for ever for the rest: $name', async ({ make }) => {
    let from = 0;
    let acknowledgedAt: number | null = null;
    const onRequest = (transport: FakeTransport, request: number): void => {
      if (request !== 2) return;
      from = clock.now();
      for (let k = 1; k <= 120; k++) {
        clock.schedule(k * 1_000, () => {
          if (acknowledgedAt === null) transport.notify(GATT.dataFromStrap, make(k));
        });
      }
    };
    const onAck = (): readonly Uint8Array[] => {
      acknowledgedAt ??= clock.now();
      return NOTHING_LEFT;
    };
    expect((await connect([[S, r0, bad(r1), r2, r3, E], whole], { onRequest, onAck })).storedAtAck).toEqual([ALL]);
    expect((acknowledgedAt ?? Number.POSITIVE_INFINITY) - from).toBeLessThanOrEqual(12_000);
  });

  it('keeps waiting while the rest comes slowly', async () => {
    const onRequest = (transport: FakeTransport, request: number): void => {
      if (request !== 2) return;
      [r1, r2, r3, E].forEach((frame, i) => clock.schedule((i + 1) * 3_500, () => transport.notify(GATT.dataFromStrap, frame)));
      for (let k = 1; k <= 20; k++) clock.schedule(k * 700, () => transport.notify(GATT.dataFromStrap, r0));
    };
    expect(await connect([[S, r0, bad(r1), bad(r2), bad(r3), E], [S, r0, E]], { onRequest })).toMatchObject({ storedAtAck: [ALL], requests: 2 });
  });

  it('dates the history from after a clock restart when a live record comes in the middle of it', async () => {
    await noteHistoryEmptied(store, deviceId, T0 - 1_000);
    const offset = 50_000 - NOW_S;
    await rememberClockRestart(store, deviceId, offset, NOW_S);
    const undated = [0, 1, 2].map((k) => encodeBiometric({ recordIndex: 10 + k, unixS: 20_000 + k, heartRate: 70 }));
    const live = encodeBiometric({ recordIndex: 900, unixS: NOW_S, heartRate: 61, packetType: 43 });
    expect((await connect([[S, r0, live, ...undated, E]])).storedAtAck).toHaveLength(1);
    const from = 20_000 - offset;
    expect((await store.samplesBetween(deviceId, from, from + 10)).map((sample) => sample.t - from)).toEqual([0, 1, 2]);
  });

  it('does not wait when nothing went wrong, with or without a lock check', async () => {
    for (const probe of [false, true]) {
      const chunks = Array.from({ length: 30 }, (_, n) => biometricChunk(n, { firstT: T0 + n * 10, count: 4 }));
      const transport = new FakeTransport();
      const manual = new VirtualClock(NOW_S * 1000);
      scriptBand(transport, { clock: manual, chunks, complete: historyComplete(NOW_S) });
      const session = new Session(transport, { clock: manual });
      await session.open();
      const heldChunk = probe ? (await probeLock(session)).heldChunk : null;
      expect(heldChunk !== null).toBe(probe);
      const before = manual.now();
      expect(await syncHistory(session, store, { deviceId, heldChunk, released: probe })).toMatchObject({ stoppedBy: 'complete', chunks: 30, samples: 120 });
      expect(manual.now() - before).toBe(0);
    }
  });
});

describe('a chunk that is stored in parts because it is long', () => {
  const long = biometricChunk(0, { firstT: T0, count: RECORDS_PER_WRITE + 5 });
  const start = itemAt(long, 0);
  const rest = long.slice(1);
  const stored = async (): Promise<number> => (await store.driver.all<{ n: number }>('SELECT COUNT(*) AS n FROM samples_1hz'))[0]?.n ?? 0;
  const counts = async (link: Link): Promise<Record<string, unknown>> => ({ stops: link.results.map((result) => result.stoppedBy), acknowledged: link.storedAtAck.length, requests: link.requests, stored: await stored(), missing: await loadMissingRecords(store, deviceId) });
  const complete = { stops: ['complete'], acknowledged: 1, stored: RECORDS_PER_WRITE + 5, missing: 0 };

  it('stores all of it and acknowledges it once', async () => {
    const link = await connect([long]);
    expect(await counts(link)).toEqual({ ...complete, requests: 1 });
    expect(link.results[0]).toMatchObject({ chunks: 1, samples: RECORDS_PER_WRITE + 5 });
    expect(await store.getSyncState(deviceId)).toMatchObject({ lastEndToken: token(0), newestSampleT: T0 + RECORDS_PER_WRITE + 4 });
  });

  it('remembers the end and the newest reading when nothing comes after the last part', async () => {
    const link = await connect([biometricChunk(0, { firstT: T0, count: RECORDS_PER_WRITE })]);
    expect(link.results[0]).toMatchObject({ stoppedBy: 'complete', chunks: 1 });
    expect(await store.getSyncState(deviceId)).toMatchObject({ lastEndToken: token(0), newestSampleT: T0 + RECORDS_PER_WRITE - 1 });
  });

  it('acknowledges it when the lock check held it', async () => {
    expect(await counts(await connect([long, long.slice(-1)], { probe: true }))).toEqual({ ...complete, requests: 3 });
  });

  it('asks again when a record was damaged', async () => {
    expect(await counts(await connect([long.map((frame, i) => (i === 7 ? bad(frame) : frame)), long]))).toEqual({ ...complete, requests: 2 });
  });

  it('counts a record that the band skipped once, also when it lies in the first part', async () => {
    const skipped = long.filter((_, i) => i !== 7);
    expect(await counts(await connect([skipped]))).toEqual({ ...complete, requests: 1, stored: RECORDS_PER_WRITE + 4, missing: 1 });
  });

  it('does not take a short copy for the whole chunk after the stored records were forgotten', async () => {
    const damaged = [start, bad(r0), ...rest.slice(1, RECORDS_PER_WRITE + 1), E];
    const short = [S, r1, r2, r3, E];
    expect(await counts(await connect([damaged, short, short, short], { syncs: 2 }))).toMatchObject({ stops: ['corrupt', 'complete'], acknowledged: 0 });
  });

  it('counts what a previous owner recorded in the first part', async () => {
    const earlier = biometricChunk(0, { firstT: T0 - 1_003, count: RECORDS_PER_WRITE + 5 });
    expect((await connect([earlier])).results[0]).toMatchObject({ stoppedBy: 'complete', discardedBeforeOwner: 3, samples: RECORDS_PER_WRITE + 2 });
  });

  it('reports the raw signals of the first part', async () => {
    const still: [number[], number[], number[]] = [[0], [0], [0]];
    const motion = encodeImu({ recordIndex: 0, unixS: T0, accel: still, gyro: still });
    expect((await connect([[start, motion, ...rest.slice(1)]])).results[0]?.signalRange).toEqual({ from: T0, to: T0 });
  });

  it('dates what comes in a later part after a clock restart', async () => {
    await noteHistoryEmptied(store, deviceId, T0 - 1_000);
    const offset = 50_000 - NOW_S;
    await rememberClockRestart(store, deviceId, offset, NOW_S);
    const undated = encodeBiometric({ recordIndex: 1, unixS: 40_000, heartRate: 70 });
    await connect([[...long.slice(0, RECORDS_PER_WRITE + 1), undated, E]]);
    expect(await store.samplesBetween(deviceId, 40_000 - offset, 40_001 - offset)).toHaveLength(1);
  });

  it('passes a damaged record over in the end, also when that is all that comes after the first part', async () => {
    for (let day = 3; day > 0; day--) await noteDamagedPart(store, deviceId, token(0), T0 - day * DAY_S);
    const damaged = [...long.slice(0, RECORDS_PER_WRITE + 1), bad(r0), E];
    expect(await counts(await connect([damaged, damaged, damaged]))).toEqual({ ...complete, requests: 3, stored: RECORDS_PER_WRITE });
    expect(await store.getSyncState(deviceId)).toMatchObject({ lastEndToken: token(0), newestSampleT: T0 + RECORDS_PER_WRITE - 1 });
    expect(await loadSkippedHistory(store, deviceId)).toMatchObject({ parts: 1 });
  });

  it('completes the last part from several damaged copies and still counts what the first part lacked', async () => {
    for (let day = 3; day > 0; day--) await noteDamagedPart(store, deviceId, token(0), T0 - day * DAY_S);
    const without = (index: number): Uint8Array[] => long.flatMap((frame, i) => (i === 7 ? [] : [i === index ? bad(frame) : frame]));
    const answers = [without(RECORDS_PER_WRITE + 3), without(RECORDS_PER_WRITE + 4), without(RECORDS_PER_WRITE + 4)];
    expect(await counts(await connect(answers))).toEqual({ ...complete, requests: 3, stored: RECORDS_PER_WRITE + 4, missing: 1 });
  });

  it('acknowledges the next chunk after a long one that was damaged', async () => {
    const next = biometricChunk(1, { firstT: T0 + 20_000, count: 4, firstIndex: RECORDS_PER_WRITE + 5 });
    const onAck = (_: FakeTransport, acknowledgement: number): readonly Uint8Array[] => (acknowledgement === 1 ? next : NOTHING_LEFT);
    const link = await connect([long.map((frame, i) => (i === 7 ? bad(frame) : frame)), long], { onAck });
    expect(link).toMatchObject({ requests: 2, results: [{ stoppedBy: 'complete', chunks: 2 }] });
    expect(link.storedAtAck).toHaveLength(2);
  });

  it('does not take the first part for the whole chunk after two parts were stored', async () => {
    const two = biometricChunk(0, { firstT: T0, count: 2 * RECORDS_PER_WRITE });
    const damaged = [...two.slice(0, -1), bad(r0), E];
    const short = [...two.slice(0, RECORDS_PER_WRITE + 1), E];
    expect(await counts(await connect([damaged, short, short]))).toMatchObject({ stops: ['corrupt'], acknowledged: 0 });
  });

  it('takes a whole copy after a record that came twice, once in each of two parts', async () => {
    const two = biometricChunk(0, { firstT: T0, count: 2 * RECORDS_PER_WRITE - 1 });
    const repeated = [...two.slice(0, RECORDS_PER_WRITE + 1), ...two.slice(RECORDS_PER_WRITE, -1), bad(r0), E];
    expect(await counts(await connect([repeated, two]))).toMatchObject({ stops: ['complete'], acknowledged: 1, requests: 2, stored: 2 * RECORDS_PER_WRITE - 1 });
  });

  it('does not take twice the first part for more than that', async () => {
    const twice = [start, ...rest.slice(0, RECORDS_PER_WRITE - 1), r0, bad(r0), E];
    const once = [start, ...rest.slice(0, RECORDS_PER_WRITE - 1), E];
    expect(await counts(await connect([twice, once]))).toMatchObject({ stops: ['complete'], acknowledged: 1, requests: 2 });
  });

  it('acknowledges nothing when the end does not come', async () => {
    expect(await counts(await connect([long.slice(0, -1), [S, r0, E], [S, r0, E], [S, r0, E]], { syncs: 2 }))).toMatchObject({ stops: ['idle', 'corrupt'], acknowledged: 0 });
  });

  it('does not believe that the band is empty when it says so in the middle of it', async () => {
    const first = biometricChunk(1, { firstT: T0 - 100, count: 4 });
    const link = await connect([first], { next: [...long.slice(0, RECORDS_PER_WRITE + 1), ...NOTHING_LEFT] });
    expect(link.results[0]?.stoppedBy).toBe('complete');
    expect(await historyEmptied(store, deviceId, T0 - 1_000)).toBe(false);
  });

  it('waits for the rest when a record comes while the last part is being stored', async () => {
    const onRequest = (transport: FakeTransport): void => {
      afterCommit = () => {
        afterCommit = () => transport.notify(GATT.dataFromStrap, itemAt(long, long.length - 2));
      };
    };
    const link = await connect([[...long.slice(0, -2), ...long.slice(-1)]], { onRequest });
    expect(await counts(link)).toEqual({ ...complete, requests: 1 });
    expect(link.results[0]).toMatchObject({ chunks: 1, samples: RECORDS_PER_WRITE + 5 });
  });
});

describe('the list of records that are not stored yet', () => {
  const record = (recordIndex: number, unixS = T0 + recordIndex): { packet: HistoryRecord; raw: Uint8Array } => {
    const raw = encodeBiometric({ recordIndex, unixS, heartRate: 60 });
    const packet = decodeFrame(raw);
    if (packet.kind !== 'record') throw new Error('not a record');
    return { packet, raw };
  };
  const bring = (ledger: HistoryLedger, indexes: readonly number[]): void => {
    ledger.noteRequest(0);
    for (const index of indexes) ledger.note(record(index).packet, record(index).raw);
  };

  it('puts records of several damaged copies in the order of the band', () => {
    const ledger = new HistoryLedger();
    bring(ledger, [1, 3, 4]);
    bring(ledger, [1, 2, 1, 4, 5]);
    bring(ledger, [0, 1]);
    expect(ledger.frames.map(({ packet }) => packet.recordIndex)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('does not take a record for a stored one when the band started counting again', () => {
    expect(recordKey(record(7, T0).packet)).not.toBe(recordKey(record(7, T0 + 600).packet));
  });

  it('starts empty on every connection', async () => {
    const transport = new FakeTransport();
    scriptBand(transport, { clock, chunks: [[S, r0, r1]] });
    const session = new Session(transport, { clock });
    await session.open();
    expect(await syncHistory(session, store, { deviceId })).toMatchObject({ stoppedBy: 'idle' });
    expect(session.history.frames).toHaveLength(2);
    transport.dropLink();
    await session.close();
    await transport.connect('fake');
    await session.open();
    expect(session.history.isEmpty).toBe(true);
  });

  it('breaks off without an acknowledgement when a band never ends its chunk', async () => {
    const endless = Array.from({ length: MAX_UNSTORED_RECORDS + 1 }, (_, i) => encodeBiometric({ recordIndex: i, unixS: T0 + i, heartRate: 60 }));
    const link = await connect([[S, ...endless, E], [S, r0, E], [S, r0, E], [S, r0, E]], { syncs: 2 });
    expect(link.results.map((result) => result.stoppedBy)).toEqual(['corrupt', 'corrupt']);
    expect(link.storedAtAck).toEqual([]);
  });

  it('breaks off as well when that happened during the lock check and an earlier sync had stored the chunk', async () => {
    await connect([whole], { dropAtAck: true });
    const endless = Array.from({ length: MAX_UNSTORED_RECORDS + 1 }, (_, i) => encodeBiometric({ recordIndex: i, unixS: T0 + i, heartRate: 60 }));
    const link = await connect([[S, ...endless, E], [E]], { probe: true });
    expect(link.results[0]?.stoppedBy).toBe('corrupt');
    expect(link.storedAtAck).toEqual([]);
  }, 10_000);
});
